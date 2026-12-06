'use client';

import { SMARTERMAIL_IMAP, SMARTERMAIL_SMTP, SMTP_STARTTLS, M365_IMAP, M365_SMTP, mailConnectionPresetValues, type MailConnectionPreset } from '../lib/mail-connection-presets';
import { SentObservationControls } from './sent-observation-controls';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { visibleSettingsGroups, canViewIntegrationSettings } from '../lib/workspace-navigation';
import { apiRequest } from '../lib/api';
import { useControlPanel } from './app-shell';
import { Modal } from './modal';
import { useModalSave } from '../lib/use-modal-save';
import { Notice } from './notice';
import { PageHeading } from './page-heading';

interface MailSettingsRow {
  id: string;
  scope: string;
  billingEntityId: string | null;
  label: string;
  environment: string;
  enabled: boolean;
  mailboxAddress: string;
  fromName: string;
  fromAddress: string;
  authMode: 'BASIC' | 'MICROSOFT_OAUTH2' | null;
  credentialsConfigured: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  inboundSyncEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  outboundSendEnabled: boolean;
  outboundSendCutoverAt: string | null;
  lastHealthStatus: string;
  lastHealthCheckedAt: string | null;
  lastSyncedAt: string | null;
}

interface AiSettingsView {
  enabled: boolean;
  provider: string;
  model: string | null;
  apiKeyConfigured: boolean;
  confidenceThreshold: number | null;
  autoRouteAccept: boolean;
  autoRouteAcceptCutoverAt: string | null;
  updatedAt: string | null;
}

interface HealthEntry {
  status: string;
  checkedAt: string;
  message: string;
}

/** Mirrors the API's MailChannelStatus — see integration-health.service.ts. `effective` is the
 * only field that answers "would a real send/sync actually happen right now"; the other three name
 * exactly which layer is blocking it when `effective` is not READY. */
interface MailChannelStatus {
  configured: boolean;
  operationallyEnabled: boolean;
  deploymentAdapter: 'REAL' | 'MOCK';
  effective: 'READY' | 'NOT_CONFIGURED' | 'DISABLED' | 'BLOCKED_BY_DEPLOYMENT' | 'PAUSED_FOR_MAINTENANCE';
}

interface HealthOverview {
  workerObservations?: Array<{ channel: string; state: string; observedAt: string | null }>;
  apiMaintenancePaused?: boolean;
  mail: Array<{
    mailConfigurationId: string;
    scope: string;
    label: string;
    smtp: HealthEntry | null;
    imap: HealthEntry | null;
    smtpStatus: MailChannelStatus;
    imapStatus: MailChannelStatus;
  }>;
  ai: { provider: string; model: string | null; health: HealthEntry | null };
}

/** Canonical provider IDs — must match SUPPORTED_AI_PROVIDERS in llm-provider-adapter.ts. Adding a
 * fourth provider means adding one entry here plus one in the API's registry — nothing else in this
 * component depends on which providers exist. */
const AI_PROVIDER_OPTIONS: Array<{ id: string; label: string; modelPlaceholder: string }> = [
  { id: 'OPENAI', label: 'OpenAI', modelPlaceholder: 'e.g. gpt-4.1' },
  { id: 'ANTHROPIC', label: 'Anthropic (Claude)', modelPlaceholder: 'e.g. claude-sonnet-4-5' },
  { id: 'GOOGLE_GEMINI', label: 'Google Gemini', modelPlaceholder: 'e.g. gemini-2.5-pro' },
];

function aiProviderLabel(id: string): string {
  return AI_PROVIDER_OPTIONS.find((option) => option.id === id)?.label ?? id;
}

const EFFECTIVE_STATUS_LABEL: Record<MailChannelStatus['effective'], string> = {
  READY: 'Configured / enabled (API view)',
  PAUSED_FOR_MAINTENANCE: 'Paused for deployment maintenance',
  NOT_CONFIGURED: 'Not configured',
  DISABLED: 'Disabled in Settings',
  BLOCKED_BY_DEPLOYMENT: 'BLOCKED — deployment has no real adapter',
};

function EffectiveStatusCell({ status }: { status: MailChannelStatus }) {
  return (
    <span>
      {EFFECTIVE_STATUS_LABEL[status.effective]}
      <br />
      <span className="muted">
        Configured: {status.configured ? 'Yes' : 'No'} · Enabled: {status.operationallyEnabled ? 'Yes' : 'No'} · Deployment
        adapter: {status.deploymentAdapter === 'REAL' ? 'Real' : 'Mock'}
      </span>
    </span>
  );
}

type TabKey = 'overview' | 'mail' | 'ai' | 'health';

export function SettingsManager() {
  const { can, user } = useControlPanel();
  const canManage = can('ADMIN');
  const canViewIntegrations = canViewIntegrationSettings(user.roles);
  const [tab, setTab] = useState<TabKey>('overview');
  const activeTab = canViewIntegrations ? tab : 'overview';
  const groups = visibleSettingsGroups(user.roles);

  return (
    <>
      <PageHeading
        title="Settings"
        description="Business configuration, renewal rules, communication settings and advanced administration. Daily operations remain in the main navigation."
      />
      {canViewIntegrations && <div className="mb-6 flex flex-wrap gap-2 border-b border-[var(--line)]">
        {([
          ['overview', 'Overview'],
          ['mail', 'Email & Mailboxes'],
          ['health', 'Integration Health'],
          ['ai', 'Advanced — AI (inactive)'],
        ] as const).map(([key, label]) => (
          <button
            className={`px-4 py-2 text-sm font-medium ${activeTab === key ? 'border-b-2 border-[var(--accent)] text-[var(--accent)]' : 'text-[var(--muted)]'}`}
            key={key}
            onClick={() => setTab(key)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>}
      {activeTab === 'overview' && <div className="space-y-5">
        {groups.map(group => <section key={group.title} className="panel">
          <h2 className="text-lg font-semibold">{group.title}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {group.links.map(link => <Link href={link.href} key={link.href} className="rounded-lg border border-[var(--line)] p-3 hover:bg-[var(--surface)]">
              <strong>{link.label}</strong><p className="muted mt-1 text-sm">{link.description}</p>
            </Link>)}
          </div>
        </section>)}
        {canViewIntegrations && <section className="panel">
          <h2 className="text-lg font-semibold">Communications / Integrations</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <button className="button-secondary" type="button" onClick={() => setTab('mail')}>Mail settings</button>
            <button className="button-secondary" type="button" onClick={() => setTab('health')}>Integration health</button>
            <button className="button-secondary" type="button" onClick={() => setTab('ai')}>Advanced: AI — inactive</button>
          </div>
        </section>}
        {!groups.length && !canViewIntegrations && <Notice message="No settings are available for your current role." />}
      </div>}
      {activeTab === 'mail' && canViewIntegrations && <MailSettingsSection canManage={canManage} />}
      {activeTab === 'ai' && canViewIntegrations && <AiSettingsSection canManage={canManage} />}
      {activeTab === 'health' && canViewIntegrations && <IntegrationHealthSection />}
    </>
  );
}

function MailSettingsSection({ canManage }: { canManage: boolean }) {
  const [items, setItems] = useState<MailSettingsRow[]>([]);
  const [billingEntities, setBillingEntities] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [editing, setEditing] = useState<MailSettingsRow | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const saveState = useModalSave();
  const [scopeType, setScopeType] = useState<'GLOBAL' | 'BILLING_ENTITY'>('GLOBAL');
  const [authMode, setAuthMode] = useState<'BASIC' | 'MICROSOFT_OAUTH2'>('BASIC');
  const [showLegacyAuth, setShowLegacyAuth] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [testResults, setTestResults] = useState<Record<string, { success: boolean; message: string; timestamp: string | null }>>({});
  const [dirty, setDirty] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const operationLock = useRef(false);
  const [deletingMail, setDeletingMail] = useState<string | null>(null);

  function clearTestResults(id: string) {
    setTestResults(prev => {
      const next = { ...prev };
      delete next[`${id}-imap`];
      delete next[`${id}-smtp`];
      return next;
    });
  }

  function connectionResult(id: string, kind: 'imap' | 'smtp') {
    const result = testResults[`${id}-${kind}`];
    if (testing === `${id}-${kind}`) return 'Testing connection…';
    if (!result) return 'Not tested this session';
    return (result.success ? 'Connected' : 'Failed: ' + result.message) +
      (result.timestamp ? ' · ' + new Date(result.timestamp).toLocaleString() : '');
  }

  function markDirty() {
    setDirty(true);
  }

  async function load() {
    setItems(await apiRequest<MailSettingsRow[]>('/settings/mail'));
    setBillingEntities(await apiRequest<Array<{ id: string; name: string; active: boolean }>>('/billing-entities'));
  }
  useEffect(() => {
    void load().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Load failed.'));
  }, []);

  const availableBillingEntities = billingEntities.filter(entity => entity.active && !items.some(item => item.billingEntityId === entity.id));
  const scopeLabel = (item: MailSettingsRow) => item.billingEntityId
    ? billingEntities.find(entity => entity.id === item.billingEntityId)?.name ?? 'Billing Entity (name unavailable)'
    : 'Global';

  async function deleteMailbox(id: string) {
    if (operationLock.current || deletingMail || testing !== null) return;
    operationLock.current = true;
    setDeletingMail(id);
    setError('');
    setMessage('');
    try {
      await apiRequest(`/settings/mail/${id}`, { method: 'DELETE' });
      clearTestResults(id);
      await load();
      setMessage('Mailbox configuration deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete mailbox configuration.');
    } finally {
      operationLock.current = false;
      setDeletingMail(null);
    }
  }

  function openCreate() {
    setEditing(null);
    setDirty(true);
    setScopeType('GLOBAL');
    setAuthMode('BASIC');
    setShowLegacyAuth(false);
    setMessage(''); setError(''); setFormOpen(true);
  }
  function openEdit(item: MailSettingsRow) {
    setEditing(item);
    setDirty(false);
    setScopeType(item.scope === 'GLOBAL' ? 'GLOBAL' : 'BILLING_ENTITY');
    setAuthMode(item.authMode ?? 'BASIC');
    setShowLegacyAuth(item.authMode === 'MICROSOFT_OAUTH2');
    setMessage(''); setError(''); setFormOpen(true);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    if (operationLock.current || !saveState.begin()) return;
    operationLock.current = true;
    if (editing) clearTestResults(editing.id);
    try {
      const scope = scopeType === 'GLOBAL' ? 'GLOBAL' : `BILLING_ENTITY:${value('billingEntityId')}`;
      const body: Record<string, unknown> = {
        ...(editing ? {} : { scope }),
        label: value('label'),
        environment: value('environment'),
        enabled: form.get('enabled') === 'on',
        mailboxAddress: value('mailboxAddress'),
        fromName: value('fromName'),
        fromAddress: value('fromAddress') || undefined,
        authMode,
        imapHost: value('imapHost'),
        imapPort: Number(value('imapPort')),
        imapSecure: form.get('imapSecure') === 'on',
        inboundSyncEnabled: form.get('inboundSyncEnabled') === 'on',
        smtpHost: value('smtpHost'),
        smtpPort: Number(value('smtpPort')),
        smtpSecure: form.get('smtpSecure') === 'on',
        outboundSendEnabled: form.get('outboundSendEnabled') === 'on',
      };
      if (authMode === 'BASIC') {
        if (value('password')) body.password = value('password');
      } else {
        if (value('tenantId')) body.tenantId = value('tenantId');
        if (value('clientId')) body.clientId = value('clientId');
        if (value('clientSecret')) body.clientSecret = value('clientSecret');
      }
      if (editing && form.get('clearCredentials') === 'on') body.clearCredentials = true;

      const saved = await apiRequest<MailSettingsRow>(`/settings/mail${editing ? `/${editing.id}` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      setEditing(saved);
      setDirty(false);
      setAuthMode(saved.authMode ?? 'BASIC');
      saveState.markSaved();
      setError('');
      setMessage('Mail configuration saved. Credentials (if provided) were encrypted and the change was audited.');
      await load().catch(() => setError('Settings saved, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed.');
    } finally {
      operationLock.current = false;
      saveState.finish();
    }
  }

  async function runTest(id: string, kind: 'imap' | 'smtp') {
    if (operationLock.current || (formOpen && (!editing || editing.id !== id || dirty))) return;
    operationLock.current = true;
    const key = `${id}-${kind}`;
    setTesting(key);
    try {
      const result = await apiRequest<{ success: boolean; message: string; timestamp: string }>(`/settings/mail/${id}/test-${kind}`, { method: 'POST' });
      setTestResults(prev => ({ ...prev, [key]: result }));
      await load().catch(() => setError('Connection tested, but the list could not be refreshed.'));
    } catch (cause) {
      setTestResults(prev => ({ ...prev, [key]: { success: false, message: cause instanceof Error ? cause.message : 'Test failed.', timestamp: null } }));
    } finally {
      operationLock.current = false;
      setTesting(null);
    }
  }

  function fillDefaults(
    formEl: HTMLFormElement | null,
    protocol: 'imap' | 'smtp',
    defaults: MailConnectionPreset,
  ) {
    if (!formEl) return;
    const host = formEl.elements.namedItem(`${protocol}Host`);
    const port = formEl.elements.namedItem(`${protocol}Port`);
    const secure = formEl.elements.namedItem(`${protocol}Secure`);
    if (!(host instanceof HTMLInputElement) || !(port instanceof HTMLInputElement) || !(secure instanceof HTMLSelectElement)) return;
    const values = mailConnectionPresetValues(host.value, defaults);
    host.value = values.host;
    port.value = values.port;
    secure.value = values.secure;
    markDirty();
  }

  return (
    <>
      {!formOpen && (
        <>
          <Notice message={error} />
          <Notice message={message} tone="success" />
        </>
      )}
      {canManage && (
        <div className="mb-4">
          <button className="button-primary" onClick={openCreate} type="button">
            + Create Mail Configuration
          </button>
        </div>
      )}
      {formOpen && (
        <Modal maxWidth="42rem" closeDisabled={saveState.busy || testing !== null} onClose={() => setFormOpen(false)} title={editing ? `Edit ${editing.label}` : 'Create Mail Configuration'}>
          <Notice message={error} />
          <Notice message={message} tone="success" />
          <form className="form-grid" id="mail-settings-form" key={`${editing?.id ?? 'new'}:${saveState.revision}`} onChange={markDirty} onSubmit={(e) => void save(e)}>
            <h4 className="field-wide mt-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">General</h4>
            {!editing && (
              <label className="field">
                <span>Scope</span>
                <select onChange={(e) => setScopeType(e.target.value as 'GLOBAL' | 'BILLING_ENTITY')} value={scopeType}>
                  <option value="GLOBAL">Global</option>
                  <option value="BILLING_ENTITY">Billing Entity</option>
                </select>
              </label>
            )}
            {!editing && scopeType === 'BILLING_ENTITY' && (
              <label className="field">
                <span>Billing Entity</span>
                <select name="billingEntityId" defaultValue="" required>
                  <option value="" disabled>Choose a billing entity</option>
                  {availableBillingEntities.map(entity => (
                    <option key={entity.id} value={entity.id}>{entity.name}</option>
                  ))}
                </select>
                {!availableBillingEntities.length && <span className="muted text-sm">No available active billing entities.</span>}
              </label>
            )}
            <label className="field">
              <span>Label</span>
              <input defaultValue={editing?.label ?? ''} name="label" required />
            </label>
            <label className="field">
              <span>Environment</span>
              <select defaultValue={editing?.environment ?? 'SANDBOX'} name="environment">
                <option value="SANDBOX">Sandbox</option>
                <option value="PRODUCTION">Production</option>
              </select>
            </label>
            <label className="checkbox field">
              <input defaultChecked={editing?.enabled ?? true} name="enabled" type="checkbox" /> Enabled
            </label>
            <label className="field">
              <span>Mailbox address</span>
              <input defaultValue={editing?.mailboxAddress ?? ''} name="mailboxAddress" required type="email" />
            </label>
            <label className="field">
              <span>From Name</span>
              <input defaultValue={editing?.fromName ?? ''} name="fromName" required />
            </label>
            <label className="field">
              <span>From Address (optional — defaults to mailbox address)</span>
              <input defaultValue={editing?.fromAddress ?? ''} name="fromAddress" type="email" />
            </label>

            <h4 className="field-wide mt-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">Authentication</h4>
            <label className="field">
              <span>Mail provider / authentication</span>
              <select onChange={(e) => setAuthMode(e.target.value as 'BASIC' | 'MICROSOFT_OAUTH2')} value={authMode}>
                <option value="BASIC">SmarterMail / standard SMTP &amp; IMAP (username/password)</option>
                {(showLegacyAuth || authMode === 'MICROSOFT_OAUTH2') && (
                  <option value="MICROSOFT_OAUTH2">Legacy — Microsoft 365 OAuth2</option>
                )}
              </select>
            </label>
            {!showLegacyAuth && authMode === 'BASIC' && (
              <button className="button-secondary field" type="button" onClick={() => setShowLegacyAuth(true)}>
                Show legacy authentication options
              </button>
            )}
            {authMode === 'BASIC' && (
              <p className="field-wide muted text-sm">
                Use the full mailbox address and its password for both SMTP and IMAP. Enter the actual mail server hostname
                supplied by your hosting provider. For the single-mailbox integration, leave From Address blank or use the same mailbox.
                No server administrator credentials are needed.
              </p>
            )}
            {editing && <p className="field text-sm text-[var(--muted)]">Current: {editing.credentialsConfigured ? 'Configured' : 'Not configured'}</p>}
            {authMode === 'BASIC' ? (
              <label className="field field-wide">
                <span>{editing?.credentialsConfigured ? 'Replace password (leave blank to keep the current one)' : 'Password'}</span>
                <input autoComplete="new-password" name="password" type="password" />
              </label>
            ) : (
              <>
                <label className="field">
                  <span>Tenant ID</span>
                  <input name="tenantId" placeholder={editing?.credentialsConfigured ? 'Leave blank to keep current' : ''} />
                </label>
                <label className="field">
                  <span>Client ID</span>
                  <input name="clientId" placeholder={editing?.credentialsConfigured ? 'Leave blank to keep current' : ''} />
                </label>
                <label className="field field-wide">
                  <span>Client Secret {editing?.credentialsConfigured ? '(Configured — leave blank to keep current)' : ''}</span>
                  <input autoComplete="new-password" name="clientSecret" type="password" />
                </label>
              </>
            )}
            {editing?.credentialsConfigured && (
              <label className="checkbox field-wide">
                <input name="clearCredentials" type="checkbox" /> Clear stored credentials
              </label>
            )}

            <h4 className="field-wide mt-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">IMAP (inbound)</h4>
            <label className="field">
              <span>Host</span>
              <input defaultValue={editing?.imapHost ?? ''} name="imapHost" placeholder="Mail server hostname" required />
            </label>
            <label className="field">
              <span>Port</span>
              <input defaultValue={editing?.imapPort ?? SMARTERMAIL_IMAP.port} min={1} max={65535} name="imapPort" required type="number" />
            </label>
            <label className="field">
              <span>Encryption</span>
              <select defaultValue={(editing?.imapSecure ?? SMARTERMAIL_IMAP.secure) ? 'on' : 'off'} name="imapSecure">
                <option value="on">SSL/TLS (implicit, typically 993)</option>
                <option value="off">STARTTLS required (typically 143)</option>
              </select>
            </label>
            <button
              className="button-secondary field"
              onClick={(e) => fillDefaults(e.currentTarget.closest('form'), 'imap', authMode === 'MICROSOFT_OAUTH2' ? M365_IMAP : SMARTERMAIL_IMAP)}
              type="button"
            >
              {authMode === 'MICROSOFT_OAUTH2' ? 'Use legacy Microsoft 365 defaults' : 'Use SmarterMail IMAP defaults (993 / TLS)'}
            </button>
            <div className="field-wide space-y-1">
              <button className="button-secondary" disabled={!editing || dirty || saveState.busy || testing !== null}
                type="button" onClick={() => editing && void runTest(editing.id, 'imap')}>
                Test IMAP Connection
              </button>
              <p className="muted text-sm" role="status">{!editing || dirty ? 'Save settings before testing.' : connectionResult(editing.id, 'imap')}</p>
            </div>
            <label className="checkbox field-wide">
              <input defaultChecked={editing?.inboundSyncEnabled ?? false} name="inboundSyncEnabled" type="checkbox" /> Inbound sync enabled
            </label>

            <h4 className="field-wide mt-2 text-sm font-semibold uppercase tracking-wide text-[var(--muted)]">SMTP (outbound)</h4>
            <label className="field">
              <span>Host</span>
              <input defaultValue={editing?.smtpHost ?? ''} name="smtpHost" placeholder="Mail server hostname" required />
            </label>
            <label className="field">
              <span>Port</span>
              <input defaultValue={editing?.smtpPort ?? SMARTERMAIL_SMTP.port} min={1} max={65535} name="smtpPort" required type="number" />
            </label>
            <label className="field">
              <span>Encryption</span>
              <select defaultValue={(editing?.smtpSecure ?? SMARTERMAIL_SMTP.secure) ? 'on' : 'off'} name="smtpSecure">
                <option value="on">SSL/TLS (implicit, typically 465)</option>
                <option value="off">STARTTLS required (typically 587)</option>
              </select>
            </label>
            <button
              className="button-secondary field"
              onClick={(e) => fillDefaults(e.currentTarget.closest('form'), 'smtp', authMode === 'MICROSOFT_OAUTH2' ? M365_SMTP : SMARTERMAIL_SMTP)}
              type="button"
            >
              {authMode === 'MICROSOFT_OAUTH2' ? 'Use legacy Microsoft 365 defaults' : 'Use SmarterMail SMTP defaults (465 / TLS)'}
            </button>
            {authMode === 'BASIC' && (
              <>
                <button className="button-secondary field" type="button"
                  onClick={(e) => fillDefaults(e.currentTarget.closest('form'), 'smtp', SMTP_STARTTLS)}>
                  Use SMTP 587 / STARTTLS
                </button>
                <p className="field-wide muted text-sm">
                  SmarterMail presets change only the port and encryption, not the hostname or sending/sync switches.
                  Keep inbound sync and outbound sending off until the connection tests and controlled rollout are complete.
                </p>
              </>
            )}
            <div className="field-wide space-y-1">
              <button className="button-secondary" disabled={!editing || dirty || saveState.busy || testing !== null}
                type="button" onClick={() => editing && void runTest(editing.id, 'smtp')}>
                Test SMTP Connection
              </button>
              <p className="muted text-sm" role="status">{!editing || dirty ? 'Save settings before testing.' : connectionResult(editing.id, 'smtp')}</p>
            </div>
            <label className="checkbox field-wide">
              <input defaultChecked={editing?.outboundSendEnabled ?? false} name="outboundSendEnabled" type="checkbox" /> Outbound sending
              enabled
            </label>
            <p className="field-wide text-sm text-amber-700">
              Enabling outbound sending sets the activation time automatically. Renewal messages queued before activation
              remain blocked for review. Existing human replies follow their separate send policy.
              Keep sending disabled until connection tests and queue review are complete.
            </p>
            {editing?.outboundSendEnabled && !editing.outboundSendCutoverAt && (
              <p className="field-wide text-sm text-amber-700">
                Renewal sending is not armed. Save with outbound sending off, then explicitly enable it when ready.
              </p>
            )}
            {editing?.outboundSendEnabled && editing.outboundSendCutoverAt && (
              <p className="field-wide muted text-sm">Renewal sending activation: {new Date(editing.outboundSendCutoverAt).toLocaleString()}</p>
            )}

            <div className="field-wide flex gap-3">
              <button className="button-primary" disabled={saveState.busy || testing !== null} type="submit">
                Save
              </button>
              <button className="button-secondary" disabled={saveState.busy || testing !== null} onClick={() => setFormOpen(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      <section className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Scope / Mailbox</th>
              <th>Authentication</th>
              <th>IMAP</th>
              <th>SMTP</th>
              <th>Inbound Sync</th>
              <th>Outbound Sending</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>
                  {scopeLabel(item)}
                  <br />
                  <span className="muted">{item.mailboxAddress}</span>
                </td>
                <td>{item.authMode === 'MICROSOFT_OAUTH2' ? 'Microsoft 365 OAuth2' : item.authMode === 'BASIC' ? 'Basic' : 'Not configured'}</td>
                <td>
                  {item.imapHost}:{item.imapPort}
                  <br />
                  <span className="muted">{connectionResult(item.id, 'imap')}</span>
                </td>
                <td>
                  {item.smtpHost}:{item.smtpPort}
                  <br />
                  <span className="muted">{connectionResult(item.id, 'smtp')}</span>
                </td>
                <td>{item.inboundSyncEnabled ? 'ON' : 'OFF'}</td>
                <td>{item.outboundSendEnabled ? 'ON' : 'OFF'}</td>
                <td>
                  {canManage && (
                    <div className="flex flex-col gap-1">
                      <button className="button-small" onClick={() => openEdit(item)} type="button">
                        Edit
                      </button>
                      <button className="button-small" disabled={testing !== null || formOpen} onClick={() => void runTest(item.id, 'imap')} type="button">
                        Test IMAP
                      </button>
                      <button className="button-small" disabled={testing !== null || formOpen} onClick={() => void runTest(item.id, 'smtp')} type="button">
                        Test SMTP
                      </button>
                      <button className="button-small danger" disabled={testing !== null || deletingMail !== null || formOpen} type="button" onClick={() => void deleteMailbox(item.id)}>Delete</button>
                      <SentObservationControls mailboxId={item.id} />
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted text-sm">
          Connection tests do not confirm actual mail delivery or synchronization. Check Integration Health for current mail status.
        </p>
      </section>
    </>
  );
}

function AiSettingsSection({ canManage }: { canManage: boolean }) {
  const [settings, setSettings] = useState<AiSettingsView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const saveState = useModalSave();
  const [provider, setProvider] = useState('OPENAI');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    void apiRequest<AiSettingsView>('/settings/ai')
      .then(setSettings)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Load failed.'));
  }, []);

  if (!settings) return <Notice message={error} />;
  const providerChanged = settings.provider !== provider;

  function openEdit() {
    setProvider(settings!.provider);
    setModel(settings!.model ?? '');
    setApiKey('');
    setError('');
    setMessage(''); setFormOpen(true);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const threshold = String(fields.get('confidenceThreshold') ?? '');
    if (!saveState.begin()) return;
    try {
      const updated = await apiRequest<AiSettingsView>('/settings/ai', {
        method: 'PATCH',
        body: JSON.stringify({
          provider,
          model: model.trim() || undefined,
          confidenceThreshold: threshold ? Number(threshold) : undefined,
          apiKey: apiKey.trim() || undefined,
          clearApiKey: fields.get('clearApiKey') === 'on' || undefined,
        }),
      });
      setSettings(updated);
      setApiKey('');
      saveState.markSaved();
      setError('');
      setMessage('AI settings saved. Processing remains inactive.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed.');
    } finally {
      saveState.finish();
    }
  }

  return (
    <>
      {!formOpen && <Notice message={error} />}
      <Notice message={message} tone="success" />
      {formOpen && (
        <Modal maxWidth="36rem" closeDisabled={saveState.busy} onClose={() => setFormOpen(false)} title="Edit AI Settings">
          <Notice message={error} />
          <Notice message={message} tone="success" />
          <form className="form-grid" key={saveState.revision} onSubmit={(event) => void save(event)}>
            <label className="field">
              <span>Provider</span>
              <select
                onChange={(event) => {
                  const nextProvider = event.target.value;
                  setProvider(nextProvider);
                  setModel(nextProvider === settings.provider ? (settings.model ?? '') : '');
                  setApiKey('');
                }}
                value={provider}
              >
                {AI_PROVIDER_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Model ID</span>
              <input onChange={(event) => setModel(event.target.value)} required={providerChanged} value={model} />
            </label>
            <label className="field field-wide">
              <span>{settings.apiKeyConfigured && !providerChanged ? 'Replace stored API key' : 'API key'}</span>
              <input
                autoComplete="new-password"
                onChange={(event) => setApiKey(event.target.value)}
                required={providerChanged}
                type="password"
                value={apiKey}
              />
            </label>
            {settings.apiKeyConfigured && !providerChanged && (
              <label className="checkbox field-wide">
                <input name="clearApiKey" type="checkbox" /> Clear stored API key
              </label>
            )}
            <label className="field">
              <span>Confidence threshold</span>
              <input defaultValue={settings.confidenceThreshold ?? ''} max={1} min={0} name="confidenceThreshold" step={0.01} type="number" />
            </label>
            <div className="field-wide flex gap-3">
              <button className="button-primary" disabled={saveState.busy} type="submit">Save</button>
              <button className="button-secondary" disabled={saveState.busy} onClick={() => setFormOpen(false)} type="button">Close</button>
            </div>
          </form>
        </Modal>
      )}
      <section className="panel">
        <p>AI processing <strong>Inactive</strong></p>
        <p>Provider: {aiProviderLabel(settings.provider)}</p>
        <p>Model: {settings.model ?? 'Not configured'}</p>
        <p>API key: {settings.apiKeyConfigured ? 'Configured' : 'Not configured'}</p>
        <p>Confidence threshold: {settings.confidenceThreshold ?? '—'}</p>
        {settings.autoRouteAcceptCutoverAt && (
          <p>Saved acceptance cutover: {new Date(settings.autoRouteAcceptCutoverAt).toLocaleString()}</p>
        )}
        {canManage && <button className="button-primary mt-4" onClick={openEdit} type="button">Edit</button>}
      </section>
    </>
  );
}

function IntegrationHealthSection() {
  const [overview, setOverview] = useState<HealthOverview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let disposed = false;
    let busy = false;
    const refresh = async () => {
      if (busy || disposed) return;
      busy = true;
      try { const value = await apiRequest<HealthOverview>('/settings/health'); if (!disposed) { setOverview(value); setError(''); } }
      catch (cause: unknown) { if (!disposed) setError(cause instanceof Error ? cause.message : 'Load failed.'); }
      finally { busy = false; }
    };
    void refresh();
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, 30000);
    return () => { disposed = true; clearInterval(timer); };
  }, []);

  if (!overview) return <Notice message={error} />;

  return (
    <section className="panel table-wrap">
      <Notice message={error} />
      <div className="space-y-1 mb-4">
        <h3 className="font-medium">Independent worker cycle observations</h3>
        <p className="text-sm muted">API maintenance: {overview.apiMaintenancePaused === undefined ? 'Unknown' : overview.apiMaintenancePaused ? 'Paused' : 'Not paused'}. A recent cycle is not proof of SMTP acceptance or delivery.</p>
        {overview.workerObservations?.map(item => <p className="text-sm" key={item.channel}>{item.channel === 'REMINDER' ? 'Reminder dispatch' : item.channel === 'OPERATOR_REPLY' ? 'Operator replies' : 'Inbound IMAP'}: {item.state.replaceAll('_', ' ')}{item.observedAt ? ' · ' + new Date(item.observedAt).toLocaleString() : ''}{item.state === 'PAUSED' && overview.apiMaintenancePaused === false ? ' — API/worker maintenance mismatch' : ''}</p>)}
        {!overview.workerObservations && <p className="muted text-sm">No worker observation available.</p>}
      </div>
      <table>
        <thead>
          <tr>
            <th>Integration</th>
            <th>Scope / Mailbox</th>
            <th>Last Test Result</th>
            <th>Last Checked</th>
            <th>Message</th>
            <th>Effective Status</th>
          </tr>
        </thead>
        <tbody>
          {overview.mail.map((row) => (
            <Fragment key={row.mailConfigurationId}>
              <tr>
                <td>SMTP</td>
                <td>
                  {row.scope}
                  <br />
                  <span className="muted">{row.label}</span>
                </td>
                <td>{row.smtp?.status ?? 'Never checked'}</td>
                <td>{row.smtp ? new Date(row.smtp.checkedAt).toLocaleString() : '—'}</td>
                <td>{row.smtp?.message ?? '—'}</td>
                <td>
                  <EffectiveStatusCell status={row.smtpStatus} />
                </td>
              </tr>
              <tr>
                <td>IMAP</td>
                <td>
                  {row.scope}
                  <br />
                  <span className="muted">{row.label}</span>
                </td>
                <td>{row.imap?.status ?? 'Never checked'}</td>
                <td>{row.imap ? new Date(row.imap.checkedAt).toLocaleString() : '—'}</td>
                <td>{row.imap?.message ?? '—'}</td>
                <td>
                  <EffectiveStatusCell status={row.imapStatus} />
                </td>
              </tr>
            </Fragment>
          ))}
          <tr>
            <td>AI</td>
            <td>
              Global
              <br />
              <span className="muted">
                {aiProviderLabel(overview.ai.provider)} · {overview.ai.model ?? 'No model configured'}
              </span>
            </td>
            <td>{overview.ai.health?.status ?? 'Never checked'}</td>
            <td>{overview.ai.health ? new Date(overview.ai.health.checkedAt).toLocaleString() : '—'}</td>
            <td>{overview.ai.health?.message ?? '—'}</td>
            <td className="muted">Inactive</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}
