'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useControlPanel } from './app-shell';
import { Notice } from './notice';
import { PageHeading } from './page-heading';

interface RenewalTemplate {
  id: string;
  code: string;
  name: string;
  subjectTemplate: string;
  bodyTemplate: string;
  enabled: boolean;
}

interface ReminderRule {
  id: string;
  code: string;
  name: string;
  daysBeforeDue: number;
  enabled: boolean;
  templateId: string | null;
}

interface NotificationRule {
  id: string;
  code: string;
  name: string;
  daysBeforeDue: number;
  recipientRoles: string[];
  recipientEmails: string[];
  suppressOnWorkflowHold: boolean;
  enabled: boolean;
}

interface Configuration {
  templates: RenewalTemplate[];
  reminderRules: ReminderRule[];
  notificationRules: NotificationRule[];
}

export function RenewalSettingsManager() {
  const { can } = useControlPanel();
  const canManage = can('ADMIN');
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [configuration, setConfiguration] = useState<Configuration | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setConfiguration(await apiRequest<Configuration>('/renewal-configuration'));
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Unable to load renewal settings.'),
    );
  }, [load]);

  async function mutate(operation: () => Promise<unknown>, message: string, refresh = true) {
    if (!canManage || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await operation();
      setNotice(message);
      if (refresh) await load().catch(() => setError('Saved successfully, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save renewal settings.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function patch(path: string, body: Record<string, unknown>, message: string) {
    return mutate(() => apiRequest(path, { method: 'PATCH', body: JSON.stringify(body) }), message);
  }

  function remove(kind: 'reminder-rules' | 'templates' | 'notification-rules', id: string) {
    return mutate(() => apiRequest(`/renewal-configuration/${kind}/${id}`, { method: 'DELETE' }), 'Deleted.');
  }

  function runEngine() {
    return mutate(() => apiRequest('/renewal-engine/run', {
      method: 'POST',
      body: JSON.stringify({ reason: 'Manual execution from renewal settings' }),
    }), 'Renewal evaluation requested.', false);
  }

  return (
    <>
      <PageHeading
        title="Renewal configuration"
        description="Customer milestones, allowlisted operational templates, configurable internal recipients, and the controlled manual evaluation trigger."
        actions={canManage && (
          <button className="button-primary" disabled={busy} onClick={() => void runEngine()} type="button">
            Evaluate Renewals
          </button>
        )}
      />
      <Notice message={error} />
      <Notice message={notice} tone="success" />
      {!configuration ? (
        <p className="text-sm text-[var(--muted)]">Loading renewal configuration…</p>
      ) : (
        <div className="space-y-6">
          <section className="panel">
            <h3 className="text-lg font-semibold">Customer reminder rules</h3>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {configuration.reminderRules.map((rule) => (
                <form
                  className="rounded-xl border border-[var(--line)] p-4"
                  key={rule.id + ':' + (rule.templateId ?? 'none') + ':' + rule.enabled}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void patch(
                      `/renewal-configuration/reminder-rules/${rule.id}`,
                      {
                        daysBeforeDue: Number(data.get('daysBeforeDue')),
                        templateId: String(data.get('templateId') ?? '') || null,
                        enabled: data.get('enabled') === 'on',
                      },
                      `${rule.name} updated.`,
                    );
                  }}
                >
                  <p className="font-medium">{rule.name}</p>
                  {!rule.templateId && <p className="muted text-xs">Select a template before enabling this rule.</p>}
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="text-sm">
                      Days before due
                      <input
                        className="input mt-1"
                        defaultValue={rule.daysBeforeDue}
                        name="daysBeforeDue"
                        type="number"
                        min="0"
                        max="365"
                      />
                    </label>
                    <label className="text-sm">
                      Template
                      <select
                        className="input mt-1"
                        defaultValue={rule.templateId ?? ''}
                        name="templateId"
                      >
                        <option value="">No template selected</option>
                        {configuration.templates.map((template) => (
                          <option key={template.id} value={template.id}>
                            {template.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="mt-3 flex gap-2 text-sm">
                    <input defaultChecked={rule.enabled} name="enabled" type="checkbox" /> Enabled
                  </label>
                  {canManage && <div className="mt-3 flex gap-2">
                    <button className="button-secondary" disabled={busy} type="submit">Save rule</button>
                    <button className="button-small danger" disabled={busy} type="button" onClick={() => void remove('reminder-rules', rule.id)}>Delete</button>
                  </div>}
                </form>
              ))}
            </div>
          </section>

          <section className="panel">
            <h3 className="text-lg font-semibold">Customer templates</h3>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Use the supported placeholders for customer and subscription details.
            </p>
            <div className="mt-4 space-y-4">
              {configuration.templates.map((template) => (
                <form
                  className="rounded-xl border border-[var(--line)] p-4"
                  key={template.id}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void patch(
                      `/renewal-configuration/templates/${template.id}`,
                      {
                        name: String(data.get('name')),
                        subjectTemplate: String(data.get('subjectTemplate')),
                        bodyTemplate: String(data.get('bodyTemplate')),
                        enabled: data.get('enabled') === 'on',
                      },
                      `${template.name} updated.`,
                    );
                  }}
                >
                  <div className="grid gap-3 lg:grid-cols-2">
                    <label className="text-sm">
                      Name
                      <input className="input mt-1" defaultValue={template.name} name="name" />
                    </label>
                    <label className="text-sm">
                      Subject
                      <input
                        className="input mt-1"
                        defaultValue={template.subjectTemplate}
                        name="subjectTemplate"
                      />
                    </label>
                  </div>
                  <label className="mt-3 block text-sm">
                    Body
                    <textarea
                      className="input mt-1 min-h-28"
                      defaultValue={template.bodyTemplate}
                      name="bodyTemplate"
                    />
                  </label>
                  <label className="mt-3 flex gap-2 text-sm">
                    <input defaultChecked={template.enabled} name="enabled" type="checkbox" />{' '}
                    Enabled
                  </label>
                  {canManage && <div className="mt-3 flex gap-2">
                    <button className="button-secondary" disabled={busy} type="submit">Save template</button>
                    <button className="button-small danger" disabled={busy} type="button" onClick={() => void remove('templates', template.id)}>Delete</button>
                  </div>}
                </form>
              ))}
            </div>
          </section>

          <section className="panel">
            <h3 className="text-lg font-semibold">Internal notification rules</h3>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {configuration.notificationRules.map((rule) => (
                <form
                  className="rounded-xl border border-[var(--line)] p-4"
                  key={rule.id}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    const split = (name: string) =>
                      String(data.get(name) ?? '')
                        .split(',')
                        .map((value) => value.trim())
                        .filter(Boolean);
                    void patch(
                      `/renewal-configuration/notification-rules/${rule.id}`,
                      {
                        recipientRoles: split('recipientRoles'),
                        recipientEmails: split('recipientEmails'),
                        enabled: data.get('enabled') === 'on',
                        suppressOnWorkflowHold: data.get('suppressOnWorkflowHold') === 'on',
                      },
                      `${rule.name} updated.`,
                    );
                  }}
                >
                  <p className="font-medium">
                    {rule.name} · {rule.daysBeforeDue === 0 ? 'Due date' : `${rule.daysBeforeDue} days before due`}
                  </p>
                  <label className="mt-3 block text-sm">
                    Recipient roles
                    <input
                      className="input mt-1"
                      defaultValue={rule.recipientRoles.join(', ')}
                      name="recipientRoles"
                    />
                  </label>
                  <label className="mt-3 block text-sm">
                    Additional emails
                    <input
                      className="input mt-1"
                      defaultValue={rule.recipientEmails.join(', ')}
                      name="recipientEmails"
                      type="text"
                    />
                  </label>
                  <label className="mt-3 flex gap-2 text-sm">
                    <input defaultChecked={rule.enabled} name="enabled" type="checkbox" /> Enabled
                  </label>
                  <details className="mt-2 text-sm">
                    <summary>Advanced</summary>
                    <label className="mt-2 flex gap-2">
                      <input defaultChecked={rule.suppressOnWorkflowHold} name="suppressOnWorkflowHold" type="checkbox" />
                      Pause internal notifications when a workflow hold applies
                    </label>
                  </details>
                  {canManage && <div className="mt-3 flex gap-2">
                    <button className="button-secondary" disabled={busy} type="submit">Save notification rule</button>
                    <button className="button-small danger" disabled={busy} type="button" onClick={() => void remove('notification-rules', rule.id)}>Delete</button>
                  </div>}
                </form>
              ))}
            </div>
          </section>
        </div>
      )}
    </>
  );
}
