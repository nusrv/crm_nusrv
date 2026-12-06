import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client';
import type { CustomerEmailResolutionService } from '../customers/customer-email-resolution.service';

export interface RenewalRecipient {
  contactId: string | null;
  email: string;
  name: string | null;
  role: string;
}

const addressKey = (email: string) => email.trim().toLowerCase();

export function renewalRecipientName(recipient: RenewalRecipient | null | undefined): string {
  return recipient?.name?.trim() || (recipient?.role === 'BILLING' ? 'Accounts Team' : 'Customer');
}

export async function renewalRecipients(
  db: Prisma.TransactionClient,
  emails: CustomerEmailResolutionService,
  customerId: string,
) {
  const [contacts, channels] = await Promise.all([
    db.customerContact.findMany({
      where: { customerId, active: true },
      orderBy: [{ primary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, email: true, name: true, role: true },
    }),
    db.customerEmailAddress.findMany({
      where: { customerId },
      orderBy: [{ primary: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { email: true, holderName: true, role: true, primary: true, active: true, contactId: true,
        contact: { select: { customerId: true, active: true, name: true, role: true } } },
    }),
  ]);
  const options: RenewalRecipient[] = [];
  const seen = new Set<string>();
  const normalizedAddresses = new Set(channels.map(channel => addressKey(channel.email)));
  const add = (recipient: RenewalRecipient) => {
    const key = addressKey(recipient.email);
    if (!z.email().safeParse(recipient.email).success || seen.has(key)) return;
    seen.add(key);
    options.push(recipient);
  };
  for (const channel of channels) {
    if (!channel.active || (channel.contactId && (!channel.contact?.active || channel.contact.customerId !== customerId))) continue;
    add({ contactId: channel.contactId, email: channel.email,
      name: channel.holderName?.trim() || channel.contact?.name || null,
      role: channel.role === 'OTHER' ? channel.contact?.role ?? channel.role : channel.role });
  }
  for (const contact of contacts) {
    if (!contact.email || normalizedAddresses.has(addressKey(contact.email))) continue;
    add({ contactId: contact.id, email: contact.email, name: contact.name, role: contact.role });
  }
  const billing = options.find(({ role }) => role === 'BILLING');
  const primary = options.find(({ role }) => role === 'PRIMARY');
  let fallback = options.find(entry => channels.some(channel => channel.primary && channel.active && channel.email === entry.email && channel.contactId === entry.contactId));
  if (!channels.length) {
    const legacy = await emails.resolvePrimaryRecipient(customerId, db);
    if (legacy && z.email().safeParse(legacy.email).success) {
      fallback = options.find(entry => addressKey(entry.email) === addressKey(legacy.email));
      if (!fallback) {
        fallback = { contactId: null, email: legacy.email, name: null, role: 'CUSTOMER_EMAIL' };
        add(fallback);
      }
    }
  }
  if (fallback?.role === 'TECHNICAL' || fallback?.role === 'MANAGEMENT') fallback = undefined;
  return { options, defaultRecipient: billing ?? primary ?? fallback ?? null };
}
