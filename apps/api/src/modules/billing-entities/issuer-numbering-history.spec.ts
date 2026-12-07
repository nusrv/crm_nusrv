import { jest } from '@jest/globals';
import { readArchivedIssuerNumbering } from './issuer-numbering-history';

describe('issuer numbering history', () => {
  it('restores the greatest recorded prefix, issuer and yearly counters across multiple deletions', async () => {
    const findMany = jest.fn(() => Promise.resolve([
      { subjectType: 'CustomerCodePrefix', metadata: { lastValue: 10 } },
      { subjectType: 'CustomerCodePrefix', metadata: { lastValue: 20 } },
      { subjectType: 'BillingEntityCode', metadata: { invoiceCounter: '22', years: [{ year: 2026, lastValue: 12 }] } },
      { subjectType: 'BillingEntityCode', metadata: { invoiceCounter: '30', years: [{ year: 2026, lastValue: 15 }, { year: 2027, lastValue: 2 }] } },
    ]));
    await expect(readArchivedIssuerNumbering({ auditEvent: { findMany } } as never, 'ns', 'ns')).resolves.toEqual({
      customerCounter: 20, invoiceCounter: 30n, years: [{ year: 2026, lastValue: 15 }, { year: 2027, lastValue: 2 }],
    });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ eventKey: 'billing_entity.numbering_retired' }) as unknown }));
  });
  it('fails closed if an archive is malformed', async () => {
    const findMany = jest.fn(() => Promise.resolve([{ subjectType: 'CustomerCodePrefix', metadata: { lastValue: -1 } }]));
    await expect(readArchivedIssuerNumbering({ auditEvent: { findMany } } as never, 'NS', 'NS')).rejects.toThrow('could not be verified');
  });
});
