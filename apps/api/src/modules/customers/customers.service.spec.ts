import { jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { CustomerStatus, SubscriptionStatus } from '../../generated/prisma/enums';
import { CustomersService } from './customers.service';

describe('CustomersService', () => {
  it('creates a customer with a server-generated code and audits inside the transaction', async () => {
    const customer = {
      id: 'customer-id',
      customerCode: 'TL0005',
      nameEn: 'Customer',
      nameAr: null,
      billingEntityId: 'entity-id',
      status: CustomerStatus.ACTIVE,
    };
    const create = jest.fn<(input: { data: Record<string, unknown> }) => Promise<typeof customer>>(
      () => Promise.resolve(customer),
    );
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'entity-id' }])),
      customer: {
        create,
        aggregate: jest.fn(() => Promise.resolve({ _max: { sourceSequence: 4 } })),
      },
    };
    const prisma = {
      billingEntity: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn(() => Promise.resolve('TL0005')) };
    const service = new CustomersService(prisma as never, audit as never, customerCode, {} as never);

    const result = await service.create(
      {
        nameEn: 'Customer',
        primaryEmail: 'billing@example.test',
        billingEntityId: 'entity-id',
        preferredLanguage: 'en',
        status: CustomerStatus.ACTIVE,
      },
      { actorId: 'actor-id' },
    );

    expect(result).toBe(customer);
    expect(customerCode.next).toHaveBeenCalledWith(tx, 'entity-id');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      sourceSequence: 5,
      customerCode: 'TL0005',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'customer.created', subjectId: 'customer-id' }),
      tx,
    );
  });

  it('rejects creation when both English and Arabic names are empty', async () => {
    const prisma = {
      billingEntity: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      $transaction: jest.fn(),
    };
    const service = new CustomersService(
      prisma as never,
      {} as never,
      { next: jest.fn() } as never,
      {} as never,
    );

    await expect(
      service.create(
        {
          primaryEmail: 'billing@example.test',
          billingEntityId: 'entity-id',
          preferredLanguage: 'en',
          status: CustomerStatus.ACTIVE,
        },
        { actorId: 'actor-id' },
      ),
    ).rejects.toThrow('Provide a Customer Name in English, Arabic, or both');
  });

  it('accepts creation with only an Arabic name', async () => {
    const customer = { id: 'customer-id', nameEn: null, nameAr: 'Arabic Name' };
    const create = jest.fn(() => Promise.resolve(customer));
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'entity-id' }])),
      customer: {
        create,
        aggregate: jest.fn(() => Promise.resolve({ _max: { sourceSequence: null } })),
      },
    };
    const prisma = {
      billingEntity: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const customerCode = { next: jest.fn(() => Promise.resolve('TL0001')) };
    const service = new CustomersService(prisma as never, audit as never, customerCode, {} as never);

    await expect(
      service.create(
        {
          nameAr: 'Arabic Name',
          primaryEmail: 'billing@example.test',
          billingEntityId: 'entity-id',
          preferredLanguage: 'en',
          status: CustomerStatus.ACTIVE,
        },
        { actorId: 'actor-id' },
      ),
    ).resolves.toBe(customer);
  });

  it('rejects issuer retirement or deactivation after the initial customer-create check', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      customer: { create: jest.fn(), aggregate: jest.fn() },
    };
    const prisma = {
      billingEntity: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const customerCode = { next: jest.fn() };
    const service = new CustomersService(prisma as never, {} as never, customerCode as never, {} as never);
    await expect(service.create({
      nameEn: 'Customer', primaryEmail: 'billing@example.test', billingEntityId: 'entity-id',
      preferredLanguage: 'en', status: CustomerStatus.ACTIVE,
    }, { actorId: 'actor-id' })).rejects.toThrow('active Billing Entity');
    expect(tx.customer.aggregate).not.toHaveBeenCalled();
    expect(customerCode.next).not.toHaveBeenCalled();
    expect(tx.customer.create).not.toHaveBeenCalled();
  });

  it('rechecks the requested issuer before reassignment and allows unrelated edits without a live issuer', async () => {
    const oldState = { id: 'customer-id', nameEn: 'Customer', nameAr: null, phone: null, billingEntityLiveId: null };
    const tx = {
      $queryRaw: jest.fn<() => Promise<Array<{ id: string }>>>(() => Promise.resolve([])),
      customer: { findUnique: jest.fn(() => Promise.resolve(oldState)), update: jest.fn(() => Promise.resolve(oldState)) },
    };
    const prisma = {
      billingEntity: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      customer: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const service = new CustomersService(prisma as never, { record: jest.fn() } as never, {} as never, {} as never);
    await expect(service.update('customer-id', { billingEntityId: 'entity-id' }, { actorId: 'actor-id' }))
      .rejects.toThrow('active Billing Entity');
    expect(tx.customer.update).not.toHaveBeenCalled();
    tx.$queryRaw.mockClear();
    tx.$queryRaw.mockResolvedValueOnce([{ id: 'customer-id' }]);
    await service.update('customer-id', { nameEn: 'Renamed' }, { actorId: 'actor-id' });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.customer.update).toHaveBeenCalledTimes(1);
  });

  it('lists customers in source-appearance order by default, not alphabetically', async () => {
    const findMany = jest.fn(() => Promise.resolve([]));
    const prisma = {
      customer: { findMany, count: jest.fn(() => Promise.resolve(0)) },
    };
    const service = new CustomersService(prisma as never, {} as never, {} as never, {} as never);

    await service.list({ page: 1, pageSize: 20 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ sourceSequence: 'asc' }, { createdAt: 'asc' }, { customerCode: 'asc' }],
      }),
    );
  });

  it('filters by Billing Entity and created-date range', async () => {
    const findMany = jest.fn<(input: { where: Record<string, unknown> }) => Promise<never[]>>(() =>
      Promise.resolve([]),
    );
    const prisma = {
      customer: { findMany, count: jest.fn(() => Promise.resolve(0)) },
    };
    const service = new CustomersService(prisma as never, {} as never, {} as never, {} as never);

    await service.list({
      page: 1,
      pageSize: 20,
      billingEntityId: 'entity-id',
      createdFrom: '2026-01-01',
      createdTo: '2026-01-31',
    });

    const where = findMany.mock.calls[0]?.[0].where;
    expect(where?.billingEntityId).toBe('entity-id');
    expect(where?.createdAt).toEqual({
      gte: new Date('2026-01-01'),
      lte: new Date('2026-01-31'),
    });
  });

  describe('update — no lifecycle-status side effects', () => {
    it('never touches subscriptions, since UpdateCustomerDto carries no status field', async () => {
      const oldState = {
        id: 'customer-id',
        status: CustomerStatus.ACTIVE,
        nameEn: 'Customer',
        nameAr: null,
        phone: null,
      };
      const updatedCustomer = { ...oldState, nameEn: 'Renamed' };
      const updateMany = jest.fn();
      const tx = {
        $queryRaw: jest.fn(() => Promise.resolve([{ id: 'customer-id' }])),
        customer: { findUnique: jest.fn(() => Promise.resolve(oldState)), update: jest.fn(() => Promise.resolve(updatedCustomer)) },
        subscription: { updateMany },
      };
      const prisma = {
        customer: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      };
      const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
      const service = new CustomersService(prisma as never, audit as never, {} as never, {} as never);

      await service.update('customer-id', { nameEn: 'Renamed' }, { actorId: 'actor-id' });

      expect(updateMany).not.toHaveBeenCalled();
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ eventKey: 'customer.updated' }),
        expect.anything(),
      );
    });
  });

  describe('deactivate / reactivate', () => {
    function buildStatusHarness(oldStatus: CustomerStatus) {
      const oldState = {
        id: 'customer-id',
        status: oldStatus,
        nameEn: 'Customer',
        nameAr: null,
        phone: null,
      };
      const updateMany = jest.fn(() => Promise.resolve({ count: 2 }));
      const tx = {
        customer: {
          update: jest.fn(({ data }: { data: { status: CustomerStatus } }) =>
            Promise.resolve({ ...oldState, status: data.status }),
          ),
        },
        subscription: { updateMany },
      };
      const prisma = {
        customer: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
        $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
      };
      const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
      const service = new CustomersService(prisma as never, audit as never, {} as never, {} as never);
      return { service, updateMany, audit };
    }

    it('deactivate() suspends every ACTIVE subscription and audits the count', async () => {
      const { service, updateMany, audit } = buildStatusHarness(CustomerStatus.ACTIVE);

      await service.deactivate('customer-id', { actorId: 'actor-id' });

      expect(updateMany).toHaveBeenCalledWith({
        where: { customerId: 'customer-id', status: SubscriptionStatus.ACTIVE },
        data: { status: SubscriptionStatus.SUSPENDED },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventKey: 'customer.status_changed',
          metadata: { subscriptionsSuspended: 2 },
        }),
        expect.anything(),
      );
    });

    it('reactivate() does not touch subscriptions', async () => {
      const { service, updateMany } = buildStatusHarness(CustomerStatus.INACTIVE);

      await service.reactivate('customer-id', { actorId: 'actor-id' });

      expect(updateMany).not.toHaveBeenCalled();
    });

    it('deactivate() rejects an already-inactive customer as a no-op', async () => {
      const { service, updateMany } = buildStatusHarness(CustomerStatus.INACTIVE);

      await expect(
        service.deactivate('customer-id', { actorId: 'actor-id' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('reactivate() rejects an already-active customer as a no-op', async () => {
      const { service, updateMany } = buildStatusHarness(CustomerStatus.ACTIVE);

      await expect(
        service.reactivate('customer-id', { actorId: 'actor-id' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findOne — effective primary email display correctness', () => {
    function harness(resolved: { email: string; source: string } | null) {
      const customer = { id: 'customer-id', primaryEmail: 'stale@example.test' };
      const prisma = { customer: { findUnique: jest.fn(() => Promise.resolve(customer)) } };
      const emailResolution = {
        resolvePrimaryRecipient: jest.fn<() => Promise<typeof resolved>>(() =>
          Promise.resolve(resolved),
        ),
      };
      const service = new CustomersService(
        prisma as never,
        {} as never,
        {} as never,
        emailResolution as never,
      );
      return { service, emailResolution };
    }

    it('includes the authoritative effectivePrimaryEmail alongside the legacy scalar when an active primary channel exists', async () => {
      const { service } = harness({ email: 'active@example.test', source: 'NORMALIZED_PRIMARY' });

      const result = await service.findOne('customer-id');

      expect(result.primaryEmail).toBe('stale@example.test');
      expect(result.effectivePrimaryEmail).toEqual({
        email: 'active@example.test',
        source: 'NORMALIZED_PRIMARY',
      });
    });

    it('never presents the stale scalar as the current usable primary recipient when no valid one exists', async () => {
      const { service } = harness(null);

      const result = await service.findOne('customer-id');

      // The scalar is still present for backward compatibility, but effectivePrimaryEmail — the
      // field callers/UI must use to know "is there a valid recipient right now" — is explicitly
      // null, not a fallback to the stale 'stale@example.test' value.
      expect(result.primaryEmail).toBe('stale@example.test');
      expect(result.effectivePrimaryEmail).toBeNull();
    });
  });
});

describe('QA2 contact write fence', () => {
  it('does not edit a contact after the customer has been deleted', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      customerContact: { findFirst: jest.fn(), update: jest.fn() },
    };
    const service = new CustomersService({ $transaction: (cb: (client: typeof tx) => unknown) => cb(tx) } as never, {} as never, {} as never, {} as never);
    await expect(service.updateContact('customer-id', 'contact-id', {}, { actorId: 'admin' })).rejects.toThrow('Customer not found');
    expect(tx.customerContact.findFirst).not.toHaveBeenCalled();
    expect(tx.customerContact.update).not.toHaveBeenCalled();
  });
});

describe('QA2 customer current validation', () => {
  it('rejects removing the remaining name based on the locked current customer', async () => {
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'customer-id' }])),
      customer: {
        findUnique: jest.fn(() => Promise.resolve({ id: 'customer-id', nameEn: 'Only name', nameAr: null, phone: null })),
        update: jest.fn(),
      },
    };
    const service = new CustomersService({ $transaction: (cb: (client: typeof tx) => unknown) => cb(tx) } as never, {} as never, {} as never, {} as never);
    await expect(service.update('customer-id', { nameEn: '' }, { actorId: 'admin' })).rejects.toThrow('Provide a Customer Name');
    expect(tx.customer.update).not.toHaveBeenCalled();
  });
});
