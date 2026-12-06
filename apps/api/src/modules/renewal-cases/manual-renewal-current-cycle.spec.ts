import { jest } from '@jest/globals';
import { ManualRenewalService } from './manual-renewal.service';

describe('manual renewal historical cycle protection', () => {
  it('preserves historical case but refuses preparing a new reminder for an outdated due date', async () => {
    const prisma = { renewalCase: { findUnique: jest.fn(() => Promise.resolve({
      id: 'case-1', status: 'UPCOMING', clarificationPending: false,
      dueDate: new Date('2026-12-01'), subscription: { renewalDate: new Date('2027-12-01') },
    })) } };
    const service = new ManualRenewalService(prisma as never, {} as never, {} as never);
    await expect(service.prepare('case-1')).rejects.toThrow(/historical renewal cycle/i);
  });
});
