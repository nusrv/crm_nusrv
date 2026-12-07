import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('structured legacy import review UI contract', () => {
  const source = readFileSync(
    join(process.cwd(), '..', 'web', 'components', 'legacy-import-manager.tsx'),
    'utf8',
  );

  it('does not expose raw JSON mapping editors', () => {
    expect(source).not.toContain('Mapped customer JSON');
    expect(source).not.toContain('Mapped subscriptions JSON');
    expect(source).not.toContain('name="mappedCustomer"');
    expect(source).not.toContain('name="mappedSubscriptions"');
  });

  it('requires explicit operational decisions and supports explicit splits', () => {
    expect(source).toContain('Package decision');
    expect(source).toContain('Source registration (preserved)');
    expect(source).toContain('Renewal date (confirmed)');
    expect(source).toContain('Add another subscription (explicit split)');
    // QA2: ADMIN may delete staged or previously approved batches without a status gate.
    expect(source).toContain('Delete batch');
    expect(source).toContain('onClick={() => void deleteBatch(selectedBatch)}');
    expect(source).toContain("`/legacy-import/batches/${batch.id}`, { method: 'DELETE' }");
    expect(source).toContain("if (!can('ADMIN') || deletionLock.current) return;");
    expect(source).toContain('Existing customers and subscriptions are unchanged.');
    expect(source).toContain('Duplicate suggestions — no automatic merge');
  });
});
