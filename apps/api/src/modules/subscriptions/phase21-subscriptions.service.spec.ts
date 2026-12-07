import { jest } from '@jest/globals';
import {
  BillingFrequency,
  CustomerStatus,
  PackageKind,
  SubscriptionIdentifierType,
  SubscriptionStatus,
} from '../../generated/prisma/enums';
import { SubscriptionsService } from './subscriptions.service';

describe('Phase 2.1 subscription package snapshots', () => {
  it('copies catalog identity/specification but preserves the actual selling price and term', async () => {
    const rateToJod = { mul: jest.fn(() => ({ toDecimalPlaces: () => '499.125' })) };
    const created = {
      id: 'subscription-id',
      sellingPrice: { toString: () => '499.125' },
      currencyDefinition: { rateToJod, effectiveDate: new Date('2026-01-01') },
    };
    type CreateArgs = { data: Record<string, unknown> };
    const create = jest.fn<(input: CreateArgs) => Promise<typeof created>>(() =>
      Promise.resolve(created),
    );
    const tx = { subscription: { create } };
    const prisma = {
      customer: { findUnique: jest.fn(() => Promise.resolve({ status: CustomerStatus.ACTIVE })) },
      serviceType: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      currency: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            code: 'JOD',
            active: true,
            rateToJod,
            effectiveDate: new Date('2026-01-01'),
          }),
        ),
      },
      servicePackage: {
        findUnique: jest.fn(() =>
          Promise.resolve({
            id: 'package-id',
            code: 'HOSTING_PREMIUM',
            name: 'PREMIUM PLAN',
            kind: PackageKind.STANDARD,
            specifications: { webSpaceGb: 30, mailSpaceGb: 8 },
            serviceTypeId: 'type-id',
            active: true,
          }),
        ),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };
    Object.assign(tx, { $queryRaw: jest.fn(() => Promise.resolve([{ id: 'locked' }])), customer: prisma.customer, serviceType: prisma.serviceType, servicePackage: prisma.servicePackage, currency: prisma.currency });
    const audit = { record: jest.fn(() => Promise.resolve(undefined)) };
    const subscriptionCode = { next: jest.fn(() => Promise.resolve('SUB-P21')) };
    const service = new SubscriptionsService(
      prisma as never,
      audit as never,
      subscriptionCode,
    );

    await service.create(
      {
        customerId: 'customer-id',
        serviceTypeId: 'type-id',
        servicePackageId: 'package-id',
        name: 'Negotiated Premium',
        startDate: '2026-01-01',
        billingFrequency: BillingFrequency.CUSTOM,
        renewalIntervalMonths: 36,
        contractTermMonths: 36,
        sellingPrice: '499.125',
        currency: 'JOD',
        providerAutoRenews: true,
        graceHours: 24,
        status: SubscriptionStatus.ACTIVE,
        priceOverrideReason: 'Historical negotiated price',
        identifiers: [{ type: SubscriptionIdentifierType.DOMAIN, value: 'example.test' }],
      },
      { actorId: 'actor-id' },
    );

    const data = create.mock.calls[0]?.[0].data;
    expect(data).toMatchObject({
      servicePackageId: 'package-id',
      packageNameSnapshot: 'PREMIUM PLAN',
      packageSpecificationsSnapshot: { webSpaceGb: 30, mailSpaceGb: 8 },
      sellingPrice: '499.125',
      renewalIntervalMonths: 36,
      priceOverrideReason: 'Historical negotiated price',
      identifiers: { create: [{ type: SubscriptionIdentifierType.DOMAIN, value: 'example.test' }] },
    });
    // Renewal Date is derived from Start Date (2026-01-01) + Renewal Interval (36 months), never
    // accepted from the caller. Phase 2.2 transitional mapping: currentTermEndDate is kept in
    // lockstep with the renewal engine's operational renewalDate field rather than left unpopulated.
    expect(data?.renewalDate).toEqual(new Date('2029-01-01T00:00:00.000Z'));
    expect(data?.currentTermEndDate).toEqual(new Date('2029-01-01T00:00:00.000Z'));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'subscription.created' }),
      tx,
    );
  });
});
