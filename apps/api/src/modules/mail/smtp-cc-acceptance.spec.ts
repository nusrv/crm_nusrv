import { smtpAcceptance, smtpFailure, SmtpPartialAcceptanceError } from './smtp-attempt-policy';
import { summarizeSmtpEvidence } from './smtp-evidence-summary';
describe('multi-recipient SMTP evidence', () => {
  const to = 'to@example.test', cc = 'cc@example.test';
  it('records success only if all requested recipients are accepted', () => {
    expect(smtpAcceptance({ response: '250 queued', accepted: [to, cc] }, to, [cc])).toMatchObject({ source: 'smtp', responseCode: 250, acceptedRecipients: [to, cc] });
    try { smtpAcceptance({ response: '250 queued', accepted: [to], rejected: [cc] }, to, [cc]); throw new Error('expected partial'); }
    catch (error) { expect(error).toBeInstanceOf(SmtpPartialAcceptanceError); expect(smtpFailure(error)).toMatchObject({ outcome: 'uncertain', partialAcceptance: { acceptedRecipients: [to], rejectedRecipients: [cc] } }); }
  });
  it('does not count a partial or incomplete multi-recipient audit as successful', () => {
    const started = { actorType: 'SYSTEM', eventKey: 'mail.send.attempt_started', metadata: { attemptId: 'attempt', mailConfigurationId: 'mail', messageId: '<m@example.test>', recipient: to, ccAddresses: [cc] } };
    const success = (acceptedRecipients: string[]) => ({ actorType: 'SYSTEM', eventKey: 'mail.send.succeeded', metadata: { attemptId: 'attempt', acceptance: { source: 'smtp', responseCode: 250, acceptedRecipients } } });
    expect(summarizeSmtpEvidence('CommunicationOutbox', [started, success([to])]).state).toBe('REVIEW_REQUIRED');
    expect(summarizeSmtpEvidence('CommunicationOutbox', [started, success([to, cc])]).state).toBe('SMTP_ACCEPTED');
    expect(summarizeSmtpEvidence('CommunicationOutbox', [started, { actorType: 'SYSTEM', eventKey: 'mail.send.partial_acceptance', metadata: {} }]).state).toBe('REVIEW_REQUIRED');
  });
});
