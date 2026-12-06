import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newTotpSecret(): string {
  let bits = 0, value = 0, result = '';
  for (const byte of randomBytes(20)) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { bits -= 5; result += alphabet[(value >>> bits) & 31]; }
  }
  return result;
}

function decode(secret: string): Buffer {
  if (!/^[A-Z2-7]{32}$/.test(secret)) throw new Error('Invalid authenticator secret.');
  let bits = 0, value = 0; const bytes: number[] = [];
  for (const ch of secret) {
    value = (value << 5) | alphabet.indexOf(ch); bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((value >>> bits) & 255); }
  }
  return Buffer.from(bytes);
}

export function totpStep(secret: string, code: string, last: bigint | null, now = Date.now()): bigint | null {
  if (!/^\d{6}$/.test(code)) return null;
  const key = decode(secret);
  const step = BigInt(Math.floor(now / 30000));
  for (const delta of [0n, -1n, 1n]) {
    const candidate = step + delta;
    if (candidate < 0n || (last !== null && candidate <= last)) continue;
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(candidate);
    const digest = createHmac('sha1', key).update(counter).digest();
    const offset = digest[digest.length - 1]! & 15;
    const expected = String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return candidate;
  }
  return null;
}

export function recoveryDigest(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

export function recoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => randomBytes(16).toString('hex'));
}
