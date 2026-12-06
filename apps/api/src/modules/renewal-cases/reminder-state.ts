import { parseMessageIdTokens, parsePrimaryMessageId } from '../mail/mail-message-correlation.util';

export type ReminderState = 'NOT_SENT' | 'QUEUED' | 'SENDING' | 'SENT' | 'REPLIED' | 'BLOCKED' | 'RETRY_PENDING' | 'FAILED' | 'UNCERTAIN' | 'CANCELLED';

interface ReminderRow {
  id: string;
  status: string;
  smtpUncertain: boolean;
  smtpRetrySafe: boolean;
  attempts: number;
  lastError: string | null;
  emailMessage: { threadId: string; externalMessageId: string | null } | null;
}
interface ReplyRow { occurredAt: Date; threadId: string; classificationStatus: string | null; inReplyTo: string | null; references: string | null }

export function projectReminderState(
  latest: ReminderRow | undefined,
  acceptedAt: Date | null,
  replies: ReplyRow[],
  maintenancePaused: boolean,
  workerState?: string,
): { state: ReminderState; explanation: string } {
  const result = (state: ReminderState, explanation: string) => ({ state, explanation });
  if (!latest) return result('NOT_SENT', 'No manual reminder recorded.');
  if (latest.smtpUncertain) return result('UNCERTAIN', 'SMTP outcome uncertain. Review evidence before any resend.');
  switch (latest.status) {
    case 'QUEUED':
      if (workerState === 'PAUSED') return result('BLOCKED', 'Mail worker reported deployment maintenance paused.');
      if (maintenancePaused) return result('BLOCKED', 'API reports deployment maintenance paused; inspect worker observation for agreement.');
      if (latest.lastError?.startsWith('mail_configuration_unusable:')) return result('BLOCKED', 'Mailbox configuration prevents dispatch. Open communication history for details.');
      if (latest.lastError === 'queued_before_mailbox_activation_review_required') return result('BLOCKED', 'Queued before mailbox activation. Review required.');
      if (latest.smtpRetrySafe && latest.attempts > 0) return result('RETRY_PENDING', 'Waiting for a safe retry.');
      if (latest.lastError) return result('BLOCKED', 'Dispatch deferred. Open communication history for details.');
      if (workerState === 'FAILED') return result('BLOCKED', 'The most recently observed mail worker cycle failed. Inspect Integration Health.');
      if (workerState === 'NO_RECENT_REPORT') return result('QUEUED', 'Waiting for queue processing; no recent worker cycle reported.');
      return result('QUEUED', 'Waiting for queue processing. Inspect Integration Health for worker observations.');
    case 'PROCESSING': return result('SENDING', 'Processing claimed. SMTP acceptance is not yet confirmed.');
    case 'FAILED': return result('FAILED', 'Dispatch failed. Review communication history.');
    case 'CANCELLED': return result('CANCELLED', 'Dispatch cancelled. Review communication history.');
    case 'DELIVERED': {
      if (!acceptedAt) return result('UNCERTAIN', 'Dispatch recorded, but verified SMTP acceptance for this reminder is unavailable.');
      const messageId = parsePrimaryMessageId(latest.emailMessage?.externalMessageId);
      if (messageId && replies.some(reply => reply.threadId === latest.emailMessage?.threadId &&
        reply.classificationStatus === 'PENDING' && reply.occurredAt >= acceptedAt &&
        (parsePrimaryMessageId(reply.inReplyTo) === messageId || parseMessageIdTokens(reply.references).includes(messageId)))) {
        return result('REPLIED', 'A reply referencing this reminder was received after SMTP acceptance. Not a commercial decision.');
      }
      return result('SENT', 'SMTP accepted this reminder; recipient delivery is not independently verified.');
    }
    default: return result('UNCERTAIN', 'Unrecognized dispatch status. Review evidence.');
  }
}
