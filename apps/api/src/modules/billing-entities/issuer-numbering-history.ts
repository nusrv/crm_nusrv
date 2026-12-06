import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

/** Preserve high-water marks across explicit deletion/re-creation. Do not infer from surviving invoices/customers. */
export async function readArchivedIssuerNumbering(tx: Pick<Prisma.TransactionClient, 'auditEvent'>, code: string, prefix: string) {
  const events = await tx.auditEvent.findMany({ where: { eventKey: 'billing_entity.numbering_retired', OR: [
    { subjectType: 'CustomerCodePrefix', subjectId: prefix.trim().toUpperCase() },
    { subjectType: 'BillingEntityCode', subjectId: code.trim().toUpperCase() },
  ] }, select: { subjectType: true, metadata: true } });
  let customerCounter = 0;
  let invoiceCounter = 0n;
  const years = new Map<number, number>();
  const invalid = () => new ConflictException('Archived issuer numbering could not be verified.');
  const integer = (value: unknown) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 2147483647) throw invalid();
    return value;
  };
  for (const event of events) {
    const data = event.metadata;
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid();
    if (event.subjectType === 'CustomerCodePrefix') {
      customerCounter = Math.max(customerCounter, integer(data.lastValue));
    } else {
      if (typeof data.invoiceCounter !== 'string' || !/^\d{1,19}$/.test(data.invoiceCounter) || !Array.isArray(data.years)) throw invalid();
      const counter = BigInt(data.invoiceCounter);
      if (counter > 9223372036854775807n) throw invalid();
      if (counter > invoiceCounter) invoiceCounter = counter;
      for (const entry of data.years) {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw invalid();
        const year = integer(entry.year), lastValue = integer(entry.lastValue);
        years.set(year, Math.max(years.get(year) ?? 0, lastValue));
      }
    }
  }
  return { customerCounter, invoiceCounter, years: [...years].map(([year, lastValue]) => ({ year, lastValue })) };
}
