import { jest } from '@jest/globals';
import { RenewalQueueService } from './renewal-queue.service';

describe('RenewalQueueService', () => {
  it('registers the daily scheduler and independent case-only scheduler', async () => {
    const queue = { upsertJobScheduler: jest.fn(() => Promise.resolve({})) };
    const service = new RenewalQueueService(
      queue as never,
      { timezone: 'Asia/Amman' } as never,
      { record: jest.fn() } as never,
    );
    await service.onModuleInit();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'daily-renewal-evaluation',
      { pattern: '0 5 0 * * *', tz: 'Asia/Amman' },
      { name: 'evaluate-renewals', data: { trigger: 'scheduled' } },
    );
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(
      'periodic-renewal-reconciliation', { every: 120_000 },
      expect.objectContaining({ name: 'reconcile-renewal-cases', data: { trigger: 'scheduled' } }),
    );
    expect(queue.upsertJobScheduler).toHaveBeenCalledTimes(2);
  });

  it('queues an audited manual run without executing in the HTTP lifecycle', async () => {
    const queue = {
      upsertJobScheduler: jest.fn(),
      add: jest.fn<
        (name: string, data: unknown, options: { jobId: string }) => Promise<{ id: string }>
      >(() => Promise.resolve({ id: 'bull-job-id' })),
    };
    const audit = { record: jest.fn(() => Promise.resolve({ id: 'audit-id' })) };
    const service = new RenewalQueueService(
      queue as never,
      { timezone: 'Asia/Amman' } as never,
      audit as never,
    );
    const result = await service.triggerManual('Operator verification', {
      actorId: 'actor-id',
      ipAddress: '2001:db8::2',
    });
    expect(result).toMatchObject({
      jobId: 'bull-job-id',
      auditEventId: 'audit-id',
      status: 'QUEUED',
    });
    expect(queue.add).toHaveBeenCalledWith(
      'evaluate-renewals',
      expect.objectContaining({ trigger: 'manual', actorId: 'actor-id' }),
      expect.objectContaining({}),
    );
    expect(queue.add.mock.calls[0]?.[2].jobId).toMatch(/^manual-/);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ eventKey: 'renewal.engine.manual_execution.requested' }),
    );
  });
});

describe('R6 reconciliation job visibility', () => {
  it('exposes only the requesting operator’s manual job and real completion count', async () => {
    const job = { name: 'reconcile-renewal-cases', data: { trigger: 'manual', actorId: 'owner' },
      returnvalue: { casesCreated: 2, limitReached: false }, getState: jest.fn(() => Promise.resolve('completed')) };
    const service = new RenewalQueueService({ getJob: jest.fn(() => Promise.resolve(job)) } as never, {} as never, {} as never);
    await expect(service.reconciliationStatus('job', 'other')).resolves.toEqual({ status: 'NOT_FOUND' });
    expect(job.getState).not.toHaveBeenCalled();
    await expect(service.reconciliationStatus('job', 'owner')).resolves.toEqual({ status: 'COMPLETED', casesCreated: 2, limitReached: false });
  });
});
