import 'dotenv/config';

import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { hash } from 'argon2';
import { toMariaDbDriverUrl } from '../src/database/mariadb-url';
import { PrismaClient } from '../src/generated/prisma/client';
import { packageCatalogSeeds } from './package-catalog.seed-data';
import {
  billingEntitySeeds,
  notificationRuleSeeds,
  reminderRuleSeeds,
  renewalTemplateSeeds,
  roleSeeds,
  serviceTypeSeeds,
} from './seed-data';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required to seed the database.');
}

const prisma = new PrismaClient({
  adapter: new PrismaMariaDb(toMariaDbDriverUrl(databaseUrl)),
});

async function main(): Promise<void> {
  await prisma.$transaction(async (tx) => {
    // Seed uses the same role-first administrative lock as live master-data and
    // staff retirement. On an empty database, bootstrap the role before locking.
    const adminSeed = roleSeeds.find(role => role.code === 'ADMIN');
    if (!adminSeed) throw new Error('ADMIN role seed is required.');
    await tx.role.upsert({ where: { code: 'ADMIN' }, update: {}, create: adminSeed });
    await tx.$queryRaw`SELECT id FROM roles WHERE code = 'ADMIN' FOR UPDATE`;
    for (const role of roleSeeds) {
      await tx.role.upsert({
        where: { code: role.code },
        update: { name: role.name, description: role.description },
        create: role,
      });
    }

    const deletedIssuers = await tx.auditEvent.findMany({ where: { eventKey: 'billing_entity.deleted', subjectType: 'BillingEntity' }, select: { oldState: true } });
    const deletedIssuerCodes = new Set(deletedIssuers.flatMap(event => {
      const value = event.oldState;
      return value && typeof value === 'object' && !Array.isArray(value) && typeof value.code === 'string' ? [value.code.toUpperCase()] : [];
    }));
    for (const entity of billingEntitySeeds) {
      if (deletedIssuerCodes.has(entity.code.toUpperCase())) continue;
      await tx.billingEntity.upsert({
        where: { code: entity.code },
        update: { ...entity, active: true },
        create: entity,
      });
    }

    const deletedCatalog = await tx.auditEvent.findMany({ where: { eventKey: { in: ['service_type.deleted', 'service_package.deleted', 'currency.deleted'] } }, select: { eventKey: true, oldState: true, subjectId: true } });
    const deletedCatalogCodes = new Set(deletedCatalog.flatMap(event => {
      const state = event.oldState;
      return state && typeof state === 'object' && !Array.isArray(state) && typeof state.code === 'string' ? [event.eventKey + ':' + state.code] : [];
    }));
    for (const serviceType of serviceTypeSeeds) {
      if (deletedCatalogCodes.has('service_type.deleted:' + serviceType.code)) continue;
      await tx.serviceType.upsert({
        where: { code: serviceType.code },
        update: { name: serviceType.name, active: true },
        create: serviceType,
      });
    }

    const serviceTypes = await tx.serviceType.findMany({ select: { id: true, code: true } });
    const serviceTypeIds = new Map(serviceTypes.map((type) => [type.code, type.id]));
    for (const packageSeed of packageCatalogSeeds) {
      if (deletedCatalogCodes.has('service_package.deleted:' + packageSeed.code) || deletedCatalogCodes.has('service_type.deleted:' + packageSeed.serviceTypeCode)) continue;
      const serviceTypeId = serviceTypeIds.get(packageSeed.serviceTypeCode);
      if (!serviceTypeId) throw new Error(`Missing service type ${packageSeed.serviceTypeCode}.`);
      const { terms } = packageSeed;
      const catalogData = {
        code: packageSeed.code,
        name: packageSeed.name,
        kind: packageSeed.kind,
        description: packageSeed.description,
        specifications: packageSeed.specifications,
        sourceReference: 'Packages.docx',
      };
      const servicePackage = await tx.servicePackage.upsert({
        where: { code: packageSeed.code },
        update: { ...catalogData, serviceTypeId, active: true },
        create: { ...catalogData, serviceTypeId },
      });
      for (const term of terms) {
        if (deletedCatalogCodes.has('currency.deleted:' + term.currency)) continue;
        await tx.servicePackageTerm.upsert({
          where: {
            servicePackageId_termMonths_currency: {
              servicePackageId: servicePackage.id,
              termMonths: term.termMonths,
              currency: term.currency,
            },
          },
          update: { standardSellingPrice: term.standardSellingPrice, active: true },
          create: { ...term, servicePackageId: servicePackage.id },
        });
      }
    }

    // An explicit seed rerun is not permission to recreate a deleted renewal setting.
    const deletedSettings = await tx.auditEvent.findMany({ where: { eventKey: { in: [
      'renewal.template.deleted', 'renewal.reminder_rule.deleted', 'renewal.notification_rule.deleted',
    ] } }, select: { eventKey: true, oldState: true } });
    const deletedCodes = new Set(deletedSettings.flatMap(event => {
      const state = event.oldState;
      return state && typeof state === 'object' && !Array.isArray(state) && typeof state.code === 'string'
        ? [event.eventKey + ':' + state.code] : [];
    }));
    const templateIds = new Map<string, string>();
    for (const template of renewalTemplateSeeds) {
      if (deletedCodes.has('renewal.template.deleted:' + template.code)) continue;
      const templateData = {
        code: template.code,
        name: template.name,
        subjectTemplate: template.subjectTemplate,
        bodyTemplate: template.bodyTemplate,
      };
      const record = await tx.renewalTemplate.upsert({
        where: { code: template.code },
        update: {},
        create: templateData,
      });
      templateIds.set(template.code, record.id);
    }

    for (const rule of reminderRuleSeeds) {
      if (deletedCodes.has('renewal.reminder_rule.deleted:' + rule.code)) continue;
      const templateId = templateIds.get(rule.templateCode);
      if (!templateId && deletedCodes.has('renewal.template.deleted:' + rule.templateCode)) continue;
      if (!templateId) throw new Error(`Missing renewal template ${rule.templateCode}.`);
      await tx.reminderRule.upsert({
        where: { code: rule.code },
        update: {},
        create: { code: rule.code, name: rule.name, daysBeforeDue: rule.daysBeforeDue, templateId },
      });
    }

    for (const rule of notificationRuleSeeds) {
      if (deletedCodes.has('renewal.notification_rule.deleted:' + rule.code)) continue;
      await tx.notificationRule.upsert({
        where: { code: rule.code },
        update: {},
        create: rule,
      });
    }

    const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (email && password) {
      if (password.length < 12) {
        throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters.');
      }
      const adminRole = await tx.role.findUniqueOrThrow({ where: { code: 'ADMIN' } });
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      const deletedStaff = await tx.auditEvent.findMany({ where: { eventKey: 'identity.staff_deleted', subjectType: 'User' }, select: { metadata: true } });
      const wasDeleted = deletedStaff.some(event => {
        const value = event.metadata;
        return value && typeof value === 'object' && !Array.isArray(value) && typeof value.email === 'string' && value.email.trim().toLowerCase() === email;
      });
      if (!existing && wasDeleted) throw new Error('The seed administrator was deleted. Use an existing administrator to manage accounts.');
      const user = await tx.user.upsert({
        where: { email },
        update: {},
        create: {
          email,
          displayName: 'Initial Administrator',
          passwordHash: await hash(password),
        },
      });
      await tx.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: adminRole.id } },
        update: {},
        create: { userId: user.id, roleId: adminRole.id },
      });
    } else if (email || password) {
      throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be supplied together.');
    }
  });
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Database seed failed.');
    await prisma.$disconnect();
    process.exitCode = 1;
  });
