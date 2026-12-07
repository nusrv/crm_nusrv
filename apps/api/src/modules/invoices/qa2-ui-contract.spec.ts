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
  it('does not expose an obsolete development dashboard or hold metric', () => {
    expect(component('dashboard-shell.tsx')).not.toMatch(/Phase 0|Foundation ready|Intentionally not started/);
    expect(component('dashboard-summary.tsx')).not.toContain('Cases on hold');
    expect(component('app-shell.tsx')).not.toContain('Subscription lifecycle');
  });
  it('keeps manual renewal operations and removes hold creation controls from list and detail', () => {
    for (const name of ['renewal-cases-manager.tsx', 'renewal-case-detail.tsx']) {
      expect(component(name)).not.toMatch(/Create workflow hold|Put on hold|Save hold|Release hold|Hold reason/i);
    }
    expect(component('renewal-cases-manager.tsx')).toContain('Prepare Reminder');
    expect(component('renewal-case-detail.tsx')).toContain('Mark Renewal Fulfilled');
  });
  it('keeps manual invoice readiness free of the standalone preflight step', () => {
    const detail = component('invoice-detail.tsx');
    expect(detail).not.toContain('Check invoice');
    expect(detail).not.toContain('PreflightPanel');
    expect(detail).not.toContain('Review the missing invoice details below.');
    expect(detail).not.toContain('Official invoice profile');
  });
  it('permits unrelated edits to historical packages without forcing a service type change', () => {
    const source = component('service-packages-manager.tsx');
    expect(source).toContain('type.active || type.id === editing?.serviceTypeId');
    expect(source).toContain("value('serviceTypeId') !== (editing.serviceTypeId ?? '')");
    expect(source).toContain('required={!editing || Boolean(editing.serviceTypeId)}');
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
  it('reserves QR space in both invoice layouts without draft markers or an artificial QR', () => {
    const source = component('invoice-renderer.tsx');
    const styles = readFileSync(join(process.cwd(), '..', 'web', 'app', 'globals.css'), 'utf8');
    expect(source).toContain('<div className="personal-invoice-qr">');
    expect(styles).toMatch(/\.personal-invoice-qr\s*\{[^}]*min-height:\s*34mm/);
    expect(styles).toMatch(/\.nusrv-buyer\s*\{[^}]*padding-top:\s*40mm/);
    expect(styles).toMatch(/\.nusrv-qr\s*\{[^}]*position:\s*absolute/);
    expect(source).not.toContain('original CRM draft');
    expect(styles).not.toContain('.invoice-draft-banner');
  });
  it('does not imply individual invoice issuance is unavailable or expose ineffective print options', () => {
    const create = component('manual-invoice-draft-form.tsx');
    expect(create).not.toContain('Individual — draft only');
    expect(create).not.toContain('Individual issuer officialization remains unavailable');
    const editor = component('invoice-visibility-editor.tsx');
    expect(editor).toContain('Optional printed fields');
    expect(editor).toContain('INVOICE_VISIBILITY_KEYS.filter');
  });
  it('exposes deletion of individual import rows and renewal settings without development job identifiers', () => {
    expect(component('legacy-import-manager.tsx')).toContain('/legacy-import/rows/${row.id}');
    expect(component('renewal-settings-manager.tsx')).toContain("method: 'DELETE'");
    expect(component('renewal-settings-manager.tsx')).not.toContain('BullMQ job');
    expect(component('access-overview.tsx')).toContain("action === 'delete' ? 'DELETE' : 'POST'");
  });
  it('exposes renewal, message, thread and sending-record deletion controls', () => {
    expect(component('renewal-cases-manager.tsx')).toContain("method: 'DELETE'");
    expect(component('renewal-case-detail.tsx')).toContain('Delete sending record');
    expect(component('communication-thread-detail.tsx')).toContain('Delete message');
    expect(component('communication-thread-detail.tsx')).toContain('Delete thread');
    expect(component('communication-thread-detail.tsx')).toContain('Delete sending record');
  });
});
