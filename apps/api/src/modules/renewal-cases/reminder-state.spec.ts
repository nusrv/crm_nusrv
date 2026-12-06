import { projectReminderState } from './reminder-state';

const queued = { id: 'r', status: 'QUEUED', smtpUncertain: false, smtpRetrySafe: false, attempts: 0, lastError: null, emailMessage: { threadId: 't', externalMessageId: '<new@example.test>' } };
const accepted = new Date('2026-12-03T09:00:00Z');
describe('compact reminder state', () => {
  it('shows queued, maintenance, and configuration blockers distinctly', () => {
    expect(projectReminderState(queued, null, [], false).state).toBe('QUEUED');
    expect(projectReminderState(queued, null, [], true).state).toBe('BLOCKED');
    expect(projectReminderState({ ...queued, lastError: 'mail_configuration_unusable:NO_CONFIGURATION' }, null, [], false).state).toBe('BLOCKED');
  });
  it('never upgrades a dispatch record without matching SMTP evidence', () => {
    expect(projectReminderState({ ...queued, status: 'DELIVERED' }, null, [], false).state).toBe('UNCERTAIN');
  });
  it('separates acceptance and a later correlated reply', () => {
    const sent = { ...queued, status: 'DELIVERED' };
    expect(projectReminderState(sent, accepted, [], false).state).toBe('SENT');
    expect(projectReminderState(sent, accepted, [{ threadId: 't', occurredAt: new Date('2026-12-02'), classificationStatus: 'PENDING', inReplyTo: '<new@example.test>', references: null }], false).state).toBe('SENT');
    expect(projectReminderState(sent, accepted, [{ threadId: 't', occurredAt: new Date('2026-12-04'), classificationStatus: 'PENDING', inReplyTo: '<new@example.test>', references: null }], false).state).toBe('REPLIED');
    expect(projectReminderState(sent, accepted, [{ threadId: 't', occurredAt: new Date('2026-12-04'), classificationStatus: 'PENDING', inReplyTo: '<old@example.test>', references: null }], false).state).toBe('SENT');
    expect(projectReminderState(sent, accepted, [{ threadId: 't', occurredAt: new Date('2026-12-04'), classificationStatus: 'PENDING', inReplyTo: null, references: '<old@example.test> <new@example.test>' }], false).state).toBe('REPLIED');
    expect(projectReminderState({ ...sent, smtpUncertain: true }, accepted, [], false).state).toBe('UNCERTAIN');
  });
});
