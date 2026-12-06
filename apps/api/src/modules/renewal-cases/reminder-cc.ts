import { z } from 'zod';

export const MAX_REMINDER_CC = 10;
export const reminderCcSchema = z.array(z.email().max(320)).max(MAX_REMINDER_CC);
export const addressKey = (email: string) => email.trim().toLowerCase();

export function canonicalCcAddresses(addresses: string[], recipient: string): string[] {
  return [...new Set(addresses.map(addressKey))].filter(address => address !== addressKey(recipient)).sort();
}

/** Legacy NULL means no CC. Malformed persisted lists fail closed. */
export function storedCcAddresses(value: unknown, recipient: string): string[] | null {
  if (value == null) return [];
  const parsed = reminderCcSchema.safeParse(value);
  if (!parsed.success) return null;
  const canonical = canonicalCcAddresses(parsed.data, recipient);
  return JSON.stringify(canonical) === JSON.stringify(parsed.data) ? canonical : null;
}

export function ccAddressesRegistered(cc: readonly string[], options: readonly { email: string }[]): boolean {
  const registered = new Set(options.map(option => addressKey(option.email)));
  return cc.every(address => registered.has(address));
}
