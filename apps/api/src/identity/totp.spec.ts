import { totpStep, newTotpSecret, recoveryCodes, recoveryDigest } from './totp';

describe('TOTP and recovery', () => {
  it('matches the RFC 6238 SHA-1 vector reduced to six digits and refuses replay', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totpStep(secret, '287082', null, 59000)).toBe(1n);
    expect(totpStep(secret, '287082', 1n, 59000)).toBeNull();
    expect(totpStep(secret, 'invalid', null, 59000)).toBeNull();
  });
  it('generates 160-bit base32 secrets and independent 128-bit recovery codes', () => {
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const codes = recoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes.every(code => /^[a-f0-9]{32}$/.test(code))).toBe(true);
    expect(recoveryDigest(codes[0]!)).toMatch(/^[a-f0-9]{64}$/);
  });
});
