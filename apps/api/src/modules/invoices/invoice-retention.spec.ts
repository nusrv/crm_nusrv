import { jest } from '@jest/globals';
import { CustomersService } from '../customers/customers.service';

describe('customer deletion with independent financial documents', () => {
  it('deletes the customer and subscriptions without a status gate, preserving detached invoice snapshots', async () => {
    const updateMany = jest.fn(() => Promise.resolve({ count: 1 }));
    const deleteMany = jest.fn(() => Promise.resolve({ count: 1 }));
    const tx = {
      $queryRaw: jest.fn<() => Promise<Array<{ id: string }>>>()
        .mockResolvedValueOnce([{ id: 'customer-1' }])
        .mockResolvedValueOnce([{ id: 'sub-1' }])
        .mockResolvedValueOnce([{ id: 'case-1' }])
        .mockResolvedValueOnce([]),
      customer: { findUnique: jest.fn(() => Promise.resolve({ id: 'customer-1', customerCode: 'NS0001', nameEn: 'Customer', nameAr: null })), delete: deleteMany },
      subscription: { findMany: jest.fn(() => Promise.resolve([{ id: 'sub-1' }])), deleteMany },
      renewalCase: { findMany: jest.fn(() => Promise.resolve([{ id: 'case-1' }])), deleteMany },
      invoice: { updateMany }, invoiceLine: { updateMany },
      communicationOutbox: { deleteMany }, renewalEvaluationDecision: { deleteMany }, renewalHold: { deleteMany },
      legacyImportSubscriptionLink: { deleteMany }, subscriptionIdentifier: { deleteMany }, subscriptionConnection: { deleteMany },
      customerContact: { deleteMany }, customerEmailAddress: { deleteMany }, customerPhoneNumber: { deleteMany },
      legacyImportRow: { updateMany },
    };
    const audit = { record: jest.fn(() => Promise.resolve(undefined)) };
    const service = new CustomersService({ $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as never, audit as never, {} as never, {} as never);
    await expect(service.deleteCustomer('customer-1', { actorId: 'admin-1' })).resolves.toEqual({ id: 'customer-1', deleted: true, deletedSubscriptions: 1 });
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: { customerId: 'customer-1' }, data: { customerId: null, revision: { increment: 1 } },
    });
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: { sourceRenewalCaseId: { in: ['case-1'] } },
      data: { sourceRenewalCaseId: null, renewalOfficialKey: null, revision: { increment: 1 } },
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(4);
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: { sourceSubscriptionId: { in: ['sub-1'] } },
      data: { sourceSubscriptionId: null, activeDraftKey: null, revision: { increment: 1 } },
    });
    expect(tx.invoiceLine.updateMany).toHaveBeenCalledWith({
      where: { sourceSubscriptionId: { in: ['sub-1'] } }, data: { sourceSubscriptionId: null },
    });
    expect(tx.customer.delete).toHaveBeenCalledWith({ where: { id: 'customer-1' } });
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ eventKey: 'customer.deleted' }), tx);
  });
});
