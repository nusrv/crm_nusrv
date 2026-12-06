import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('QA2 operational UI contracts', () => {
  const component = (file: string) => readFileSync(join(process.cwd(), '..', 'web', 'components', file), 'utf8');
  it('does not show development phases or generic descriptions in shared headings', () => {
    const heading = component('page-heading.tsx');
    expect(heading).not.toMatch(/Phase [0-9]/i);
    expect(heading).not.toContain('{eyebrow}');
    expect(heading).not.toContain('{description}');
  });
  it('keeps manual renewal operations and removes hold creation controls from list and detail', () => {
    for (const name of ['renewal-cases-manager.tsx', 'renewal-case-detail.tsx']) {
      expect(component(name)).not.toMatch(/Create workflow hold|Put on hold|Save hold|Release hold|Hold reason/i);
    }
    expect(component('renewal-cases-manager.tsx')).toContain('Prepare Reminder');
    expect(component('renewal-case-detail.tsx')).toContain('Mark Renewal Fulfilled');
  });
  it('exposes delete actions for invoices and payment receipts without cancellation reason prompts', () => {
    expect(component('invoices-manager.tsx')).toContain("method: 'DELETE'");
    expect(component('invoice-detail.tsx')).not.toContain('Mandatory cancellation reason');
    expect(component('invoice-payments-panel.tsx')).toContain('Delete payment / receipt');
    expect(component('invoice-detail.tsx')).not.toContain('Official invoice profile');
  });
  it('exposes ADMIN deletion for the expanded record-management surfaces', () => {
    for (const name of [
      'technical-connections-manager.tsx', 'subscription-modal.tsx',
      'service-packages-manager.tsx', 'service-types-manager.tsx', 'currencies-manager.tsx',
      'customer-channels-manager.tsx', 'customer-detail.tsx', 'billing-entities-manager.tsx',
      'jofotara-connections.tsx', 'settings-manager.tsx',
    ]) {
      const source = component(name);
      expect(source).toContain("method: 'DELETE'");
      expect(source).toContain('Delete');
    }
  });
});
