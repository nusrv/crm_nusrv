import { ROLE_CODES } from '@cp/shared';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  billingEntitySeeds,
  notificationRuleSeeds,
  reminderRuleSeeds,
  renewalTemplateSeeds,
  roleSeeds,
  serviceTypeSeeds,
} from './seed-data';

describe('Phase 0 seed data', () => {
  it('defines exactly the required initial reference records', () => {
    expect(billingEntitySeeds).toHaveLength(2);
    expect(billingEntitySeeds.map(({ paymentScope }) => paymentScope).sort()).toEqual([
      'INTERNATIONAL',
      'LOCAL',
    ]);
    expect(serviceTypeSeeds.map(({ code }) => code)).toEqual([
      'DOMAIN',
      'SSL',
      'HOSTING',
      'DEDICATED_SERVER',
      'SUPPORT',
      'ANTIVIRUS',
      'DNS_HOSTING',
      'APP_SUBSCRIPTION',
    ]);
    expect(roleSeeds.map(({ code }) => code)).toEqual(ROLE_CODES);
    expect(reminderRuleSeeds.map(({ daysBeforeDue }) => daysBeforeDue)).toEqual([
      30, 21, 14, 7, 2, 0,
    ]);
    expect(renewalTemplateSeeds).toHaveLength(6);
    expect(notificationRuleSeeds.map(({ daysBeforeDue }) => daysBeforeDue)).toEqual([2, 0]);
    expect(notificationRuleSeeds[0].recipientRoles).toEqual(['IT']);
    expect(notificationRuleSeeds[1].recipientRoles).toEqual(['IT', 'MANAGEMENT']);
    expect(renewalTemplateSeeds.at(-1)?.bodyTemplate).toContain('suspension after 24 hours');
  });
});

describe('QA2 bootstrap source contracts', () => {
  const source = () => readFileSync(join(process.cwd(), 'prisma', 'seed.ts'), 'utf8');

  it('does not restore existing staff membership through an upsert', () => {
    const seed = source();
    const bootstrap = seed.slice(seed.indexOf('if (!existing) {'), seed.indexOf('} else if (email || password)'));
    expect(bootstrap).toContain('tx.user.create(');
    expect(bootstrap).toContain('tx.userRole.create(');
    expect(seed).not.toContain('tx.userRole.upsert(');
    expect(seed).toContain('if (!existing && wasDeleted)');
  });

  it('does not repopulate existing packages or create new prices before locking their currency', () => {
    const seed = source();
    const skip = seed.indexOf('if (await tx.servicePackage.findUnique(');
    const lock = seed.indexOf('SELECT code FROM currencies WHERE code =');
    const create = seed.indexOf('tx.servicePackage.create(');
    expect(skip).toBeGreaterThanOrEqual(0);
    expect(lock).toBeGreaterThan(skip);
    expect(create).toBeGreaterThan(lock);
    expect(seed).not.toContain('tx.servicePackageTerm.upsert(');
    expect(seed).toContain('if (!availableCurrencies.has(term.currency)) continue;');
  });
});
