import { projectWorkerObservation } from './mail-worker-observation.service';
describe('worker observation', () => {
  const now = Date.now();
  it('does not infer worker availability from absent or stale observations', () => {
    expect(projectWorkerObservation('REMINDER', null, now).state).toBe('UNKNOWN');
    expect(projectWorkerObservation('REMINDER', { state: 'COMPLETED', observedAt: new Date(now - 180001) }, now).state).toBe('NO_RECENT_REPORT');
    expect(projectWorkerObservation('IMAP', { state: 'PAUSED', observedAt: new Date(now - 300000) }, now).state).toBe('PAUSED');
  });
});
