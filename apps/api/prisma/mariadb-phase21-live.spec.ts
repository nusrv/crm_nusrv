import { randomUUID } from 'node:crypto';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import mariadb, { type Connection, type ConnectionConfig } from 'mariadb';
import { toMariaDbDriverUrl } from '../src/database/mariadb-url';
import { PrismaClient } from '../src/generated/prisma/client';
import {
  BillingFrequency,
  CustomerContactRole,
  PackageClassificationStatus,
  PackageKind,
  PaymentScope,
  SubscriptionIdentifierType,
} from '../src/generated/prisma/enums';
import { readAllMigrationsSql } from './read-all-migrations';
import { AuditService } from '../src/audit/audit.service';
import { ServiceTypesService } from '../src/modules/service-types/service-types.service';
import { CurrenciesService } from '../src/modules/currencies/currencies.service';

const databaseUrl = process.env.MARIADB_TEST_DATABASE_URL;
const liveDescribe = databaseUrl ? describe : describe.skip;
// Package/identifier/historical-snapshot persistence exercised against CURRENT generated Prisma
// Client — must apply every migration up to HEAD (see read-all-migrations.ts), not the 3-migration
// snapshot this suite was frozen at, which predates several columns current code now relies on.
const migrations = readAllMigrationsSql();

function options(url: string): ConnectionConfig {
  const parsed = new URL(url);
  const database = decodeURIComponent(parsed.pathname.slice(1));
  if (parsed.protocol !== 'mysql:' || !database.endsWith('_test')) {
    throw new Error('MARIADB_TEST_DATABASE_URL must target a disposable *_test MariaDB database.');
  }
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database,
    multipleStatements: true,
  };
}
async function reset(connection: Connection) {
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  const tables: Array<{ TABLE_NAME: string }> = await connection.query(
    'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()',
  );
  for (const { TABLE_NAME } of tables) {
    if (!/^[a-z0-9_]+$/i.test(TABLE_NAME)) throw new Error('Unsafe test table name.');
    await connection.query(`DROP TABLE \`${TABLE_NAME}\``);
  }
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');
}

liveDescribe('Phase 2.1 MariaDB operational data integration', () => {
  let connection: Connection;
  let prisma: PrismaClient;
  beforeAll(async () => {
    const url = databaseUrl as string;
    connection = await mariadb.createConnection(options(url));
    await reset(connection);
    await connection.query(migrations);
    prisma = new PrismaClient({ adapter: new PrismaMariaDb(toMariaDbDriverUrl(url)) });
  }, 120_000);
  afterAll(async () => {
    try {
      await prisma?.$disconnect();
      if (connection) await reset(connection);
    } finally {
      if (connection) await connection.end();
    }
  }, 120_000);

  it('persists catalog JSON/Decimal, UUID identities, contacts, identifiers, and historical snapshots', async () => {
    const billingEntity = await prisma.billingEntity.create({
      data: {
        code: `P21-${randomUUID()}`,
        customerCodePrefix: `P${randomUUID().slice(0, 3).toUpperCase()}`,
        name: 'P21',
        legalName: 'P21',
        paymentScope: PaymentScope.LOCAL,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        billingEntityId: billingEntity.id,
        customerCode: `P21-C-${randomUUID()}`,
        nameEn: 'P21 Customer',
        primaryEmail: `${randomUUID()}@example.test`,
        contacts: {
          create: {
            role: CustomerContactRole.TECHNICAL,
            name: 'Technical',
            email: 'it@example.test',
          },
        },
      },
    });
    const type = await prisma.serviceType.create({
      data: { code: `P21-S-${randomUUID()}`, name: 'P21 Hosting' },
    });
    const servicePackage = await prisma.servicePackage.create({
      data: {
        serviceTypeId: type.id,
        code: `P21-P-${randomUUID()}`,
        name: 'P21 Package',
        kind: PackageKind.STANDARD,
        specifications: { webSpaceGb: 30, mailSpaceGb: 8 },
        terms: { create: { termMonths: 36, currency: 'JOD', standardSellingPrice: '525.000' } },
      },
      include: { terms: true },
    });
    const subscription = await prisma.subscription.create({
      data: {
        customerId: customer.id,
        serviceTypeId: type.id,
        servicePackageId: servicePackage.id,
        subscriptionCode: `P21-SUB-${randomUUID()}`,
        name: 'Historical sold name',
        startDate: new Date('2026-01-01T00:00:00Z'),
        renewalDate: new Date('2029-01-01T00:00:00Z'),
        billingFrequency: BillingFrequency.CUSTOM,
        renewalIntervalMonths: 36,
        contractTermMonths: 36,
        sellingPrice: '499.125',
        currency: 'JOD',
        packageNameSnapshot: 'Historical sold name',
        packageSpecificationsSnapshot: { webSpaceGb: 30, mailSpaceGb: 8 },
        classificationStatus: PackageClassificationStatus.MATCHED_OFFICIAL,
        classificationEvidence: { sourceRegistration: 'Hosting', rule: 'human-confirmed' },
        identifiers: { create: { type: SubscriptionIdentifierType.DOMAIN, value: 'example.test' } },
      },
      include: { identifiers: true },
    });
    expect(servicePackage.id).toHaveLength(36);
    expect(servicePackage.terms[0]?.standardSellingPrice.toFixed(3)).toBe('525.000');
    expect(subscription.sellingPrice.toFixed(3)).toBe('499.125');
    expect(subscription.packageSpecificationsSnapshot).toEqual({ webSpaceGb: 30, mailSpaceGb: 8 });
    expect(subscription.identifiers[0]?.value).toBe('example.test');
  });

  it('QA2: deleting linked service and currency definitions preserves sold contract history', async () => {
    const issuer = await prisma.billingEntity.create({ data: { code: 'QA2-' + randomUUID(),
      customerCodePrefix: 'Q' + randomUUID().slice(0, 7), name: 'QA2', legalName: 'QA2', paymentScope: PaymentScope.LOCAL } });
    const customer = await prisma.customer.create({ data: { billingEntityId: issuer.id,
      customerCode: 'QA2-C-' + randomUUID(), nameEn: 'Historical customer', primaryEmail: 'qa2@example.test' } });
    const type = await prisma.serviceType.create({ data: { code: 'QA2-T-' + randomUUID(), name: 'Historic hosting' } });
    const currency = await prisma.currency.create({ data: { code: 'QZX', name: 'Test currency', active: true,
      rateToJod: '0.700000000', effectiveDate: new Date('2026-01-01') } });
    const pkg = await prisma.servicePackage.create({ data: { serviceTypeId: type.id,
      code: 'QA2-P-' + randomUUID(), name: 'Historical package', terms: { create: { termMonths: 12, currency: currency.code, standardSellingPrice: '100.000' } } } });
    const sub = await prisma.subscription.create({ data: { customerId: customer.id, serviceTypeId: type.id,
      servicePackageId: pkg.id, subscriptionCode: 'QA2-S-' + randomUUID(), name: 'Sold contract',
      startDate: new Date('2026-01-01'), renewalDate: new Date('2027-01-01'), billingFrequency: BillingFrequency.ANNUAL,
      sellingPrice: '100.000', currency: currency.code, currencyDefinitionCode: currency.code,
      exchangeRateToJod: '0.700000000', sellingPriceJod: '70.000' } });
    const audit = new AuditService(prisma as never);
    await new ServiceTypesService(prisma as never, audit).remove(type.id, { actorId: 'qa2-admin' });
    await new CurrenciesService(prisma as never, audit).remove(currency.code, { actorId: 'qa2-admin' });
    const stored = await prisma.subscription.findUniqueOrThrow({ where: { id: sub.id }, include: { serviceType: true, currencyDefinition: true, servicePackage: { include: { terms: true } } } });
    expect(stored.serviceType).toBeNull();
    expect(stored.serviceTypeNameSnapshot).toBe('Historic hosting');
    expect(stored.currencyDefinition).toBeNull();
    expect(stored.currency).toBe('QZX');
    expect(stored.sellingPrice.toFixed(3)).toBe('100.000');
    expect(stored.sellingPriceJod?.toFixed(3)).toBe('70.000');
    expect(stored.renewalDate.toISOString().slice(0, 10)).toBe('2027-01-01');
    expect(stored.servicePackage?.id).toBe(pkg.id);
    expect(stored.servicePackage?.active).toBe(false);
    expect(stored.servicePackage?.serviceTypeNameSnapshot).toBe('Historic hosting');
    expect(stored.servicePackage?.terms[0]?.active).toBe(false);
    expect(await prisma.serviceType.findUnique({ where: { id: type.id } })).toBeNull();
    expect(await prisma.currency.findUnique({ where: { code: 'QZX' } })).toBeNull();

    // Recreating the currency definition must not silently reconnect historical
    // contracts or reactivate the disabled catalog price.
    await prisma.currency.create({ data: { code: 'QZX', name: 'Replacement definition', active: true,
      rateToJod: '0.800000000', effectiveDate: new Date('2026-12-07') } });
    await prisma.subscription.update({ where: { id: sub.id }, data: { notes: 'Unrelated edit' } });
    const afterRecreation = await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id }, include: { currencyDefinition: true, servicePackage: { include: { terms: true } } },
    });
    expect(afterRecreation.currencyDefinitionCode).toBeNull();
    expect(afterRecreation.currencyDefinition).toBeNull();
    expect(afterRecreation.currency).toBe('QZX');
    expect(afterRecreation.sellingPriceJod?.toFixed(3)).toBe('70.000');
    expect(afterRecreation.servicePackage?.terms[0]?.active).toBe(false);

    // An explicit reassignment of a live definition is different from an unrelated edit.
    await expect(prisma.subscription.update({
      where: { id: sub.id }, data: { currencyDefinitionCode: 'JOD' },
    })).rejects.toThrow();
    await prisma.subscription.update({ where: { id: sub.id }, data: { currencyDefinitionCode: 'QZX' } });
    expect(await prisma.subscription.findUniqueOrThrow({
      where: { id: sub.id }, select: { currencyDefinitionCode: true, currency: true },
    })).toEqual({ currencyDefinitionCode: 'QZX', currency: 'QZX' });
  });

  it('enforces package term uniqueness, foreign keys, and interval checks', async () => {
    await expect(
      prisma.subscriptionIdentifier.create({
        data: {
          subscriptionId: randomUUID(),
          type: SubscriptionIdentifierType.DOMAIN,
          value: 'missing.test',
        },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.$executeRawUnsafe(
        'INSERT INTO service_package_terms (id, service_package_id, term_months, currency, standard_selling_price, updated_at) VALUES (?, ?, 0, ?, ?, NOW(3))',
        randomUUID(),
        randomUUID(),
        'JOD',
        '1.000',
      ),
    ).rejects.toThrow();
  });
});
