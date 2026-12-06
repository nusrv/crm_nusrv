import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export type MailWorkerChannel = 'REMINDER' | 'IMAP' | 'OPERATOR_REPLY';
type ObservationState = 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
export type WorkerObservation = { channel: MailWorkerChannel; state: ObservationState | 'NO_RECENT_REPORT' | 'UNKNOWN'; observedAt: Date | null };
const MAX_AGE: Record<MailWorkerChannel, number> = { REMINDER: 180000, IMAP: 900000, OPERATOR_REPLY: 90000 };

export function projectWorkerObservation(channel: MailWorkerChannel, row: { state: string; observedAt: Date } | null, now = Date.now()): WorkerObservation {
  if (!row) return { channel, state: 'UNKNOWN', observedAt: null };
  if (now - row.observedAt.getTime() > MAX_AGE[channel] || row.observedAt.getTime() > now + 10000) return { channel, state: 'NO_RECENT_REPORT', observedAt: row.observedAt };
  const state = ['RUNNING', 'PAUSED', 'COMPLETED', 'FAILED'].includes(row.state) ? row.state as ObservationState : 'UNKNOWN';
  return { channel, state, observedAt: row.observedAt };
}

@Injectable()
export class MailWorkerObservationService {
  private readonly logger = new Logger(MailWorkerObservationService.name);
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(channel: MailWorkerChannel, paused: boolean, work: () => Promise<T>): Promise<T> {
    const token = randomUUID();
    const state = paused ? 'PAUSED' : 'RUNNING';
    const observedAt = new Date();
    // Observation is not an authorization gate; telemetry failures must not cause mail replay.
    try {
      await this.prisma.mailWorkerObservation.upsert({
        where: { channel }, create: { channel, token, state, observedAt }, update: { token, state, observedAt },
      });
    } catch { this.logger.warn('Worker observation could not be recorded.'); }
    const finish = async (next: ObservationState) => {
      try { await this.prisma.mailWorkerObservation.updateMany({ where: { channel, token }, data: { state: next, observedAt: new Date() } }); }
      catch { this.logger.warn('Worker observation could not be updated.'); }
    };
    try {
      const value = await work();
      await finish(paused ? 'PAUSED' : 'COMPLETED');
      return value;
    } catch (error) {
      await finish('FAILED');
      throw error;
    }
  }
}

export async function readMailWorkerObservations(prisma: PrismaService): Promise<WorkerObservation[]> {
  const channels: MailWorkerChannel[] = ['REMINDER', 'IMAP', 'OPERATOR_REPLY'];
  try {
    const rows = await prisma.mailWorkerObservation.findMany();
    return channels.map(channel => projectWorkerObservation(channel, rows.find(row => row.channel === channel) ?? null));
  } catch { return channels.map(channel => projectWorkerObservation(channel, null)); }
}
