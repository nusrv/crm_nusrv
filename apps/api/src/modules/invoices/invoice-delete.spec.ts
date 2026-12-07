import { jest } from '@jest/globals';
import { NotFoundException } from '@nestjs/common';
import { InvoicesService } from './invoices.service';

describe('ADMIN local invoice deletion', () => {
  function harness(status: string | null) {
    const calls: string[] = [];
    const del = (name: string) => jest.fn(() => {
      calls.push(name);
      return Promise.resolve({ count: 1 });
    });
    const tx = {
      $queryRaw: jest.fn(() => { calls.push('lock'); return Promise.resolve([{ id: 'invoice-1' }]); }),
      invoice: {
        findUnique: jest.fn(() => Promise.resolve(status === null ? null : { id: 'invoice-1', internalReference: 'CRM-1', status, fawtaraInvoiceNumber: null, sourceRenewalCaseId: 'case-1' })),
        delete: del('invoice'),
      },
      paymentReceiptRevision: { deleteMany: del('receipt revisions') },
      paymentReceipt: { deleteMany: del('receipts') },
      payment: { deleteMany: del('payments') },
      invoiceQrCorrection: { deleteMany: del('QR corrections') },
      fawtaraSubmission: { deleteMany: del('submissions') },
    };
    const audit = { record: jest.fn<(_event: unknown, _client: unknown) => Promise<{ id: string }>>(() => {
      calls.push('audit');
      return Promise.resolve({ id: 'audit-1' });
    }) };
    const service = new InvoicesService(
      { $transaction: (callback: (client: typeof tx) => unknown) => callback(tx) } as never,
      audit as never, {} as never, {} as never, {} as never,
    );
    return { service, calls, tx, audit };
  }

  it.each(['DRAFT', 'READY_FOR_FAWTARA', 'FAWTARA_ACCEPTED', 'FAWTARA_REJECTED', 'CANCELLED'])(
    'deletes %s without a reason or state gate', async (status) => {
      const h = harness(status);
      await expect(h.service.remove('invoice-1', { actorId: 'admin-1' })).resolves.toEqual({ id: 'invoice-1', deleted: true });
      expect(h.calls).toEqual(['lock', 'receipt revisions', 'receipts', 'payments', 'QR corrections', 'submissions', 'invoice', 'audit']);
      expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({
        eventKey: 'invoice.deleted', actorId: 'admin-1', subjectId: 'invoice-1',
        oldState: expect.objectContaining({ status }) as unknown,
      }), h.tx);
    },
  );
  it('does not delete dependencies when the invoice is missing', async () => {
    const h = harness(null);
    await expect(h.service.remove('invoice-1', { actorId: 'admin-1' })).rejects.toBeInstanceOf(NotFoundException);
    expect(h.calls).toEqual(['lock']);
  });
});
