import { jest } from '@jest/globals';
import { PackageKind } from '../../generated/prisma/enums';
import { ServicePackagesService } from './service-packages.service';

describe('ServicePackagesService', () => {
  it('creates catalog terms transactionally and audits the change', async () => {
    const created = {
      id: 'package-id',
      code: 'TEST_PACKAGE',
      name: 'Test Package',
      terms: [{ termMonths: 12, currency: 'JOD', standardSellingPrice: '10.000' }],
    };
    type CreateArgs = { data: { specifications?: unknown; terms?: { create: unknown[] } } };
    const create = jest.fn<(input: CreateArgs) => Promise<typeof created>>(() =>
      Promise.resolve(created),
    );
    const tx = { $queryRaw: jest.fn(() => Promise.resolve([{ id: 'type-id' }])), servicePackage: { create } };
    const prisma = {
      serviceType: { findUnique: jest.fn(() => Promise.resolve({ active: true })) },
      $transaction: jest.fn((callback: (value: typeof tx) => unknown) =>
        Promise.resolve(callback(tx)),
      ),
    };
    const audit = { record: jest.fn(() => Promise.resolve(undefined)) };
    const service = new ServicePackagesService(prisma as never, audit as never);
    await expect(
      service.create(
        {
          serviceTypeId: '00000000-0000-4000-8000-000000000001',
          code: 'TEST_PACKAGE',
          name: 'Test Package',
          kind: PackageKind.STANDARD,
          specifications: { storageGb: 10 },
          terms: [{ termMonths: 12, currency: 'JOD', standardSellingPrice: '10.000' }],
        },
        { actorId: 'actor' },
      ),
    ).resolves.toEqual(created);
    const createInput = create.mock.calls[0]?.[0];
    expect(createInput?.data.specifications).toEqual({ storageGb: 10 });
    expect(createInput?.data.terms).toEqual({
      create: [{ termMonths: 12, currency: 'JOD', standardSellingPrice: '10.000' }],
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'service_package.created', subjectId: 'package-id' }),
      tx,
    );
  });
  it('rejects activation if the service type was retired after the initial lookup', async () => {
    const oldState = { id: 'package-id', serviceTypeId: 'type-id', active: false };
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      servicePackage: { update: jest.fn() },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, {} as never);
    await expect(service.update('package-id', { active: true }, { actorId: 'actor' }))
      .rejects.toThrow('active Service Type');
    expect(tx.servicePackage.update).not.toHaveBeenCalled();
  });

  it('rejects activation when the package binding changed while acquiring locks', async () => {
    const oldState = { id: 'package-id', serviceTypeId: 'type-id', active: false };
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([{ id: 'type-id' }])),
      servicePackage: {
        findUnique: jest.fn(() => Promise.resolve({ serviceTypeId: null })),
        update: jest.fn(),
      },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, {} as never);
    await expect(service.update('package-id', { active: true }, { actorId: 'actor' }))
      .rejects.toThrow('service type changed');
    expect(tx.servicePackage.update).not.toHaveBeenCalled();
  });

  it('allows an unrelated edit of a detached package without activating it', async () => {
    const oldState = { id: 'package-id', serviceTypeId: null, active: false };
    const tx = {
      $queryRaw: jest.fn(),
      servicePackage: { update: jest.fn(() => Promise.resolve({ ...oldState, name: 'Renamed' })) },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, { record: jest.fn() } as never);
    await expect(service.update('package-id', { name: 'Renamed' }, { actorId: 'actor' }))
      .resolves.toMatchObject({ serviceTypeId: null, active: false });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it('retains a disabled term even after its currency is recreated, and permits explicit removal', async () => {
    const oldState = { id: 'package-id', serviceTypeId: 'type-id', active: true };
    const term = { termMonths: 12, currency: 'USD', standardSellingPrice: '10.000' };
    const tx = {
      $queryRaw: jest.fn<() => Promise<unknown[]>>()
        .mockResolvedValueOnce([{ code: 'USD' }])
        .mockResolvedValueOnce([{ id: 'package-id' }])
        .mockResolvedValueOnce([{ termMonths: 12, currency: 'USD', active: false }])
        .mockResolvedValueOnce([{ id: 'package-id' }])
        .mockResolvedValueOnce([{ termMonths: 12, currency: 'USD', active: false }]),
      servicePackageTerm: { deleteMany: jest.fn() },
      servicePackage: { update: jest.fn(() => Promise.resolve(oldState)) },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, { record: jest.fn() } as never);
    await service.update('package-id', { terms: [term] }, { actorId: 'actor' });
    expect(tx.servicePackage.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ terms: { create: [{ ...term, active: false }] } }) as unknown,
    }));
    await service.update('package-id', { terms: [] }, { actorId: 'actor' });
    expect(tx.servicePackage.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ terms: { create: [] } }) as unknown,
    }));
  });

  it('keeps the supplier cost when only the selling price of an existing term changes', async () => {
    const oldState = { id: 'package-id', serviceTypeId: 'type-id', active: true };
    const term = { termMonths: 12, currency: 'USD', standardSellingPrice: '15.000' };
    const tx = {
      $queryRaw: jest.fn<() => Promise<unknown[]>>()
        .mockResolvedValueOnce([{ code: 'USD' }])
        .mockResolvedValueOnce([{ id: 'package-id' }])
        .mockResolvedValueOnce([{ termMonths: 12, currency: 'USD', active: true, standardSupplierCost: '7.500' }]),
      servicePackageTerm: { deleteMany: jest.fn() },
      servicePackage: { update: jest.fn(() => Promise.resolve(oldState)) },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, { record: jest.fn() } as never);
    await service.update('package-id', { terms: [term] }, { actorId: 'actor' });
    expect(tx.servicePackage.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ terms: { create: [{ ...term, standardSupplierCost: '7.500' }] } }) as unknown,
    }));
  });

  it('rejects a new term in a removed currency before replacing existing terms', async () => {
    const oldState = { id: 'package-id', serviceTypeId: 'type-id', active: true };
    const tx = {
      $queryRaw: jest.fn(() => Promise.resolve([])),
      servicePackageTerm: { deleteMany: jest.fn() },
      servicePackage: { update: jest.fn() },
    };
    const prisma = {
      servicePackage: { findUnique: jest.fn(() => Promise.resolve(oldState)) },
      $transaction: (callback: (value: typeof tx) => unknown) => callback(tx),
    };
    const service = new ServicePackagesService(prisma as never, {} as never);
    await expect(service.update('package-id', {
      terms: [{ termMonths: 12, currency: 'USD', standardSellingPrice: '10.000' }],
    }, { actorId: 'actor' })).rejects.toThrow('active currency');
    expect(tx.servicePackageTerm.deleteMany).not.toHaveBeenCalled();
    expect(tx.servicePackage.update).not.toHaveBeenCalled();
  });

});
