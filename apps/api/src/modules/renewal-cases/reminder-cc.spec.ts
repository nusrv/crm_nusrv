import { canonicalCcAddresses, storedCcAddresses, ccAddressesRegistered } from './reminder-cc';
describe('reminder CC', () => {
  it('canonicalizes and deduplicates without repeating To', () => {
    expect(canonicalCcAddresses(['A@example.test', 'to@example.test', 'a@example.test'], 'TO@example.test')).toEqual(['a@example.test']);
  });
  it('rejects malformed persisted lists and unknown addresses', () => {
    expect(storedCcAddresses(null, 'to@example.test')).toEqual([]);
    expect(storedCcAddresses(['bad'], 'to@example.test')).toBeNull();
    expect(storedCcAddresses(['to@example.test'], 'to@example.test')).toBeNull();
    expect(ccAddressesRegistered(['cc@example.test'], [{ email: 'CC@example.test' }])).toBe(true);
    expect(ccAddressesRegistered(['cc@example.test'], [])).toBe(false);
  });
});
