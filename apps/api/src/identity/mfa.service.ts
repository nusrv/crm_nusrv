import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { SecretEncryptionService } from '../security/secret-encryption.service';
import { recoveryDigest, totpStep } from './totp';

@Injectable()
export class MfaService {
  constructor(private readonly encryption: SecretEncryptionService) {}

  // Caller holds the user's row lock inside the transaction.
  async consume(tx: Prisma.TransactionClient, userId: string, code?: string): Promise<boolean> {
    if (!code) return false;
    const method = await tx.userMfaMethod.findFirst({
      where: { userId, type: 'TOTP', verifiedAt: { not: null } },
    });
    if (!method?.secretCiphertext) return false;
    if (/^\d{6}$/.test(code)) {
      const secret = this.encryption.decrypt<string>(method.secretCiphertext);
      const step = totpStep(secret, code, method.lastUsedStep);
      if (step === null) return false;
      await tx.userMfaMethod.update({ where: { id: method.id }, data: { lastUsedStep: step } });
      return true;
    }
    if (!/^[a-f0-9]{32}$/.test(code)) return false;
    const data = method.credentialData;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
    const codes = data.recoveryHashes;
    if (!Array.isArray(codes)) return false;
    const digest = recoveryDigest(code);
    if (!codes.includes(digest)) return false;
    await tx.userMfaMethod.update({
      where: { id: method.id },
      data: { credentialData: { recoveryHashes: codes.filter(value => typeof value === 'string' && value !== digest) } },
    });
    return true;
  }
}
