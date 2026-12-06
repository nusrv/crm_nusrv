import { randomUUID } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { AuditService } from '../../audit/audit.service';
import type { MutationContext } from '../../common/mutation-context';
import { ActorType } from '../../generated/prisma/enums';
import { BusinessTimeService } from '../../time/business-time.service';
import {
  DAILY_RENEWAL_SCHEDULER,
  RENEWAL_EVALUATION_JOB,
  RENEWAL_QUEUE,
  RENEWAL_RECONCILE_JOB,
  RENEWAL_RECONCILE_SCHEDULER,
} from './renewal-queue.constants';

export interface RenewalEvaluationJobData {
  trigger: 'scheduled' | 'manual';
  actorId?: string;
  ipAddress?: string;
  reason?: string;
}

@Injectable()
export class RenewalQueueService implements OnModuleInit {
  constructor(
    @InjectQueue(RENEWAL_QUEUE) private readonly queue: Queue<RenewalEvaluationJobData>,
    private readonly businessTime: BusinessTimeService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(
      DAILY_RENEWAL_SCHEDULER,
      { pattern: '0 5 0 * * *', tz: this.businessTime.timezone },
      { name: RENEWAL_EVALUATION_JOB, data: { trigger: 'scheduled' } },
    );
    await this.queue.upsertJobScheduler(
      RENEWAL_RECONCILE_SCHEDULER,
      { every: 120_000 },
      { name: RENEWAL_RECONCILE_JOB, data: { trigger: 'scheduled' },
        opts: { attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: { age: 86400, count: 1000 }, removeOnFail: { age: 86400, count: 1000 } } },
    );
  }

  async triggerReconciliation(context: MutationContext) {
    const requestId = randomUUID();
    await this.audit.record({
      actorType: ActorType.USER,
      actorId: context.actorId,
      eventKey: 'renewal.reconciliation.requested',
      subjectType: 'RenewalEngineExecution',
      subjectId: requestId,
      ipAddress: context.ipAddress,
    });
    const job = await this.queue.add(RENEWAL_RECONCILE_JOB,
      { trigger: 'manual', actorId: context.actorId, ipAddress: context.ipAddress },
      { jobId: `reconcile-${requestId}`, attempts: 3, backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { age: 86400, count: 1000 }, removeOnFail: { age: 86400, count: 1000 } });
    return { jobId: job.id, status: 'QUEUED' as const };
  }

  async reconciliationStatus(jobId: string, actorId: string) {
    const job = await this.queue.getJob(jobId);
    if (!job || job.name !== RENEWAL_RECONCILE_JOB || job.data.trigger !== 'manual' || job.data.actorId !== actorId) {
      return { status: 'NOT_FOUND' as const };
    }
    const state = await job.getState();
    if (state === 'completed') {
      const result = job.returnvalue as { casesCreated?: unknown; limitReached?: unknown } | null;
      if (typeof result?.casesCreated !== 'number' || typeof result.limitReached !== 'boolean') {
        return { status: 'FAILED' as const };
      }
      return { status: 'COMPLETED' as const, casesCreated: result.casesCreated, limitReached: result.limitReached };
    }
    if (state === 'failed') return { status: 'FAILED' as const };
    if (state === 'unknown') return { status: 'NOT_FOUND' as const };
    return { status: 'QUEUED' as const };
  }

  async triggerManual(reason: string | undefined, context: MutationContext) {
    const requestId = randomUUID();
    const auditEvent = await this.audit.record({
      actorType: ActorType.USER,
      actorId: context.actorId,
      eventKey: 'renewal.engine.manual_execution.requested',
      subjectType: 'RenewalEngineExecution',
      subjectId: requestId,
      metadata: { reason: reason?.trim() || null },
      ipAddress: context.ipAddress,
    });
    const job = await this.queue.add(
      RENEWAL_EVALUATION_JOB,
      {
        trigger: 'manual',
        actorId: context.actorId,
        ipAddress: context.ipAddress,
        reason: reason?.trim(),
      },
      { jobId: `manual-${requestId}` },
    );
    return { requestId, jobId: job.id, auditEventId: auditEvent.id, status: 'QUEUED' as const };
  }
}
