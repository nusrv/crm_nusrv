import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('Phase 4A invoice foundation contracts', () => {
  const webComponent = (name: string) =>
    readFileSync(join(process.cwd(), '..', 'web', 'components', name), 'utf8');
  const migration = readFileSync(
    join(
      process.cwd(),
      'prisma',
      'migrations',
      '20261117000000_phase4a_manual_invoice_foundation',
      'migration.sql',
    ),
    'utf8',
  );
  const service = readFileSync(
    join(process.cwd(), 'src', 'modules', 'invoices', 'invoices.service.ts'),
    'utf8',
  );
  const boundary = readFileSync(
    join(process.cwd(), 'src', 'modules', 'invoices', 'fawtara-boundary.ts'),
    'utf8',
  );

  it('retains explicit FK restrictions and permits audited ADMIN invoice deletion', () => {
    expect(migration).toMatch(/invoices_customer_fkey[\s\S]*ON DELETE RESTRICT/);
    expect(migration).toMatch(/invoices_source_subscription_fkey[\s\S]*ON DELETE RESTRICT/);
    expect(migration).toMatch(/invoice_lines_source_subscription_fkey[\s\S]*ON DELETE RESTRICT/);
    const controller = readFileSync(
      join(process.cwd(), 'src', 'modules', 'invoices', 'invoices.controller.ts'),
      'utf8',
    );
    expect(controller).toMatch(/@Delete\(':id'\)\s+@Roles\('ADMIN'\)/);
    expect(service).toContain("eventKey: 'invoice.deleted'");
  });

  it('contains database duplicate guards without making sourceSubscriptionId globally unique', () => {
    expect(migration).toContain('invoices_active_draft_key_key');
    expect(migration).toContain('invoices_subscription_period_idx');
    expect(migration).not.toMatch(/UNIQUE INDEX[^\n]*\(`source_subscription_id`\)/);
    expect(migration).toContain('invoices_entity_fawtara_number_key');
    expect(migration).toContain('invoices_fawtara_uuid_key');
  });

  it('has an adapter boundary but no JoFotara network request in this phase', () => {
    expect(boundary).toContain('interface FawtaraInvoiceMapper');
    expect(boundary).toContain('interface FawtaraGateway');
    expect(boundary).toContain('interface FawtaraSubmissionResult');
    expect(`${service}\n${boundary}`).not.toMatch(/fetch\(|axios|backend\.jofotara\.gov\.jo/);
  });

  it('uses the same print template with official identity and QR only when recorded', () => {
    const renderer = webComponent('invoice-renderer.tsx');
    expect(renderer).not.toContain('DRAFT / NOT OFFICIAL');
    expect(renderer).not.toContain('invoice.internalReference');
    expect(renderer).not.toContain('Not issued');
    expect(renderer).toContain('invoice.fawtaraInvoiceNumber');
    expect(renderer).toContain('invoice.fawtaraInvoiceUuid');
    expect(renderer).toContain('src={invoice.fawtaraQrImageDataUrl}');
    expect(renderer).toContain('invoice.effectiveGrandTotal');
    expect(renderer).not.toMatch(/QRCode|generateQr|toDataURL/);
  });

  it('exposes the complete operator flow from ACTIVE subscription through manual result recording', () => {
    const subscriptionModal = webComponent('subscription-modal.tsx');
    const detail = webComponent('invoice-detail.tsx');
    expect(subscriptionModal).toContain("editing?.status === 'ACTIVE'");
    expect(subscriptionModal).toContain('Create Invoice');
    // QA2 removes the standalone UI preflight, while keeping the manual readiness action.
    expect(detail).not.toContain('Check invoice');
    expect(detail).not.toContain('PreflightPanel');
    expect(detail).toContain('onClick={() => void markReady()}');
    // R5.1: readiness is for manual recording, not live JoFotara submission.
    expect(detail).toContain('Ready to Record Official Invoice');
    expect(detail).toContain('/mark-ready');
    expect(detail).not.toContain('Official invoice profile');
    expect(detail).not.toContain('Mark Ready for JoFotara');
    // P1 owner policy requires an explicit, separately labeled officialization
    // action — recording draft data or marking READY must not be mistaken for it.
    expect(detail).toContain('Officialize Invoice');
    expect(detail).toContain('/officialize');
    expect(detail).toContain('Print / Save PDF');
  });
});
