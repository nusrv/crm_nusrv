'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useControlPanel } from './app-shell';
import { Modal } from './modal';
import { useModalSave } from '../lib/use-modal-save';
import { Notice } from './notice';
import { PageHeading } from './page-heading';

export interface CurrencyOption {
  code: string;
  name: string;
  rateToJod: string | null;
  effectiveDate: string | null;
  active: boolean;
}

export function CurrenciesManager() {
  const { can } = useControlPanel();
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [editing, setEditing] = useState<CurrencyOption | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const saveState = useModalSave();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => setCurrencies(await apiRequest('/currencies')), []);

  useEffect(() => {
    void load().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Unable to load currencies.'),
    );
  }, [load]);

  function openCreate() {
    setEditing(null);
    setError(''); setMessage(''); setFormOpen(true);
  }

  function openEdit(currency: CurrencyOption) {
    setEditing(currency);
    setError(''); setMessage(''); setFormOpen(true);
  }

  const [deleting, setDeleting] = useState<string | null>(null);
  async function deleteCurrency(code: string) {
    if (deleting) return;
    setDeleting(code);
    setError('');
    setMessage('');
    try {
      await apiRequest(`/currencies/${code}`, { method: 'DELETE' });
      await load();
      setMessage('Currency deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete currency.');
    } finally {
      setDeleting(null);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const code = editing?.code ?? value('code').toUpperCase();
    if (!saveState.begin()) return;
    try {
      const saved = await apiRequest<CurrencyOption>(`/currencies${editing ? `/${code}` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...(editing ? {} : { code }),
          name: value('name'),
          rateToJod: value('rateToJod'),
          effectiveDate: value('effectiveDate'),
          active: value('active') === 'true',
          changeReason: value('changeReason') || undefined,
        }),
      });
      setEditing(saved);
      saveState.markSaved();
      setMessage('Exchange rate saved and audited.');
      setError('');
      await load().catch(() => setError('Saved successfully, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save exchange rate.');
    } finally {
      saveState.finish();
    }
  }

  return (
    <>
      <PageHeading
        title="Currencies and exchange rates"
        description="The only rate direction used by the system is 1 unit of the selected currency = X JOD. Subscription contract amounts remain stored in their original currency."
      />
      {!formOpen && (
        <>
          <Notice message={error} />
          <Notice message={message} tone="success" />
        </>
      )}
      {can('ADMIN') && (
        <div className="mb-4">
          <button className="button-primary" onClick={openCreate} type="button">
            + Add supported currency
          </button>
        </div>
      )}
      {formOpen && (
        <Modal
          closeDisabled={saveState.busy}
          onClose={() => { if (!saveState.busy) setFormOpen(false); }}
          title={editing ? `Edit ${editing.code}` : 'Add supported currency'}
        >
          <Notice message={error} />
          <Notice message={message} tone="success" />
          <form className="form-grid" key={`${editing?.code ?? 'new'}:${saveState.revision}`} onSubmit={save}>
            <Field
              label="ISO currency code"
              name="code"
              required
              value={editing?.code ?? ''}
              disabled={Boolean(editing)}
            />
            <Field label="Currency name" name="name" required value={editing?.name ?? ''} />
            <Field
              label={`Rate: 1 ${editing?.code ?? '[currency]'} = X JOD`}
              name="rateToJod"
              required
              type="number"
              step="0.000000001"
              value={editing?.rateToJod ?? ''}
            />
            <Field
              label="Rate effective date"
              name="effectiveDate"
              required
              type="date"
              value={editing?.effectiveDate?.slice(0, 10) ?? new Date().toISOString().slice(0, 10)}
            />
            <label className="field">
              <span>Available for subscriptions</span>
              <select defaultValue={String(editing?.active ?? true)} name="active">
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </label>
            <Field label="Change reason" name="changeReason" value="" />
            <div className="field-wide flex gap-3">
              <button className="button-primary" disabled={saveState.busy} type="submit">
                Save currency
              </button>
              <button className="button-secondary" disabled={saveState.busy} onClick={() => setFormOpen(false)} type="button">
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
              <th>Currency</th>
              <th>Defined direction</th>
              <th>Effective date</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {currencies.map((currency) => (
              <tr key={currency.code}>
                <td>
                  <strong>{currency.code}</strong>
                  <br />
                  <span className="muted">{currency.name}</span>
                </td>
                <td>
                  {currency.rateToJod
                    ? `1 ${currency.code} = ${currency.rateToJod} JOD`
                    : 'Rate not configured'}
                </td>
                <td>{currency.effectiveDate?.slice(0, 10) ?? '—'}</td>
                <td>{currency.active ? 'Active' : 'Inactive'}</td>
                <td>
                  {can('ADMIN') && (
                    <button
                      className="button-small"
                      onClick={() => openEdit(currency)}
                      type="button"
                    >
                      Edit
                    </button>
                  )}
                  {can('ADMIN') && currency.code !== 'JOD' && <button className="button-small danger" type="button" disabled={deleting !== null} onClick={() => void deleteCurrency(currency.code)}>Delete</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}

function Field({
  label,
  name,
  value,
  required,
  type = 'text',
  step,
  disabled,
}: {
  label: string;
  name: string;
  value: string;
  required?: boolean;
  type?: string;
  step?: string;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        defaultValue={value}
        disabled={disabled}
        name={name}
        required={required}
        step={step}
        type={type}
      />
    </label>
  );
}
