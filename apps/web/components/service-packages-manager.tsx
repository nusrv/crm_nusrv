'use client';

import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useControlPanel } from './app-shell';
import { Modal } from './modal';
import { useModalSave } from '../lib/use-modal-save';
import { Notice } from './notice';
import { PageHeading } from './page-heading';

interface ServiceType {
  id: string;
  name: string;
  active: boolean;
}
interface PackageTerm {
  termMonths: number;
  currency: string;
  standardSellingPrice: string;
  active: boolean;
}
interface ServicePackage {
  id: string;
  serviceTypeId: string | null;
  code: string;
  name: string;
  kind: string;
  description: string | null;
  specifications: Record<string, unknown> | null;
  active: boolean;
  serviceType: ServiceType | null;
  serviceTypeNameSnapshot?: string | null;
  terms: PackageTerm[];
  _count: { subscriptions: number };
}

export function ServicePackagesManager() {
  const { can } = useControlPanel();
  const [items, setItems] = useState<ServicePackage[]>([]);
  const [types, setTypes] = useState<ServiceType[]>([]);
  const [editing, setEditing] = useState<ServicePackage | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const saveState = useModalSave();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    const [packages, serviceTypes] = await Promise.all([
      apiRequest<ServicePackage[]>('/service-packages'),
      apiRequest<ServiceType[]>('/service-types'),
    ]);
    setItems(packages);
    setTypes(serviceTypes);
  }
  useEffect(() => {
    void load().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Load failed.'),
    );
  }, []);

  const [deleting, setDeleting] = useState<string | null>(null);
  async function deleteItem(id: string) {
    if (deleting) return;
    setDeleting(id);
    setError('');
    setMessage('');
    try {
      await apiRequest(`/service-packages/${id}`, { method: 'DELETE' });
      await load();
      setMessage('Package deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete package.');
    } finally {
      setDeleting(null);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const terms = value('terms')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [months, currency, price] = line.split(',').map((part) => part.trim());
        return { termMonths: Number(months), currency, standardSellingPrice: price };
      });
    const originalTerms = editing?.terms.map(term => `${term.termMonths}, ${term.currency}, ${term.standardSellingPrice}`).join('\n') ?? '';
    const termsChanged = !editing || value('terms') !== originalTerms;
    const specifications = value('specifications');
    if (!saveState.begin()) return;
    try {
      const saved = await apiRequest<ServicePackage>(`/service-packages${editing ? `/${editing.id}` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...(editing ? {} : { code: value('code') }),
          serviceTypeId: !editing || value('serviceTypeId') !== (editing.serviceTypeId ?? '') ? value('serviceTypeId') || undefined : undefined,
          name: value('name'),
          kind: value('kind'),
          description: value('description') || undefined,
          specifications: specifications ? JSON.parse(specifications) : undefined,
          ...(termsChanged ? { terms } : {}),
          ...(editing && (value('active') === 'true') !== editing.active ? { active: value('active') === 'true' } : {}),
        }),
      });
      setEditing(saved);
      saveState.markSaved();
      setMessage('Package saved.');
      setError('');
      await load().catch(() => setError('Saved successfully, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed.');
    } finally {
      saveState.finish();
    }
  }

  return (
    <>
      <PageHeading
        title="Package Catalog"
        description="Official offers and custom templates. Catalog prices are references; subscription selling prices remain historical values."
      />
      {!formOpen && (
        <>
          <Notice message={error} />
          <Notice message={message} tone="success" />
        </>
      )}
      {can('ADMIN') && (
        <div className="mb-4">
          <button
            className="button-primary"
            onClick={() => {
              setEditing(null);
              setError(''); setMessage(''); setFormOpen(true);
            }}
            type="button"
          >
            + Create package
          </button>
        </div>
      )}
      {formOpen && (
        <Modal
          maxWidth="56rem"
          closeDisabled={saveState.busy}
          onClose={() => { if (!saveState.busy) setFormOpen(false); }}
          title={editing ? `Edit ${editing.code}` : 'Create package'}
        >
          <Notice message={error} />
          <Notice message={message} tone="success" />
          <form
            className="form-grid"
            key={`${editing?.id ?? 'new'}:${saveState.revision}`}
            onSubmit={(event) => void save(event)}
          >
            {!editing && <Field label="Code" name="code" required />}
            <label className="field">
              <span>Service Type</span>
              <select defaultValue={editing?.serviceTypeId ?? ''} name="serviceTypeId" required={!editing || Boolean(editing.serviceTypeId)}>
                <option value="">{editing && !editing.serviceTypeId ? editing.serviceTypeNameSnapshot ?? "Historical service type" : "Select…"}</option>
                {types
                  .filter((type) => type.active || type.id === editing?.serviceTypeId)
                  .map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.name}{type.active ? '' : ' (Inactive)'}
                    </option>
                  ))}
              </select>
            </label>
            <Field label="Name" name="name" required value={editing?.name} />
            <label className="field">
              <span>Kind</span>
              <select defaultValue={editing?.kind ?? 'STANDARD'} name="kind">
                <option>STANDARD</option>
                <option>ADD_ON</option>
                <option>CUSTOM_TEMPLATE</option>
              </select>
            </label>
            {editing && (
              <label className="field">
                <span>Status</span>
                <select defaultValue={String(editing.active)} name="active">
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </label>
            )}
            <label className="field field-wide">
              <span>Description</span>
              <textarea defaultValue={editing?.description ?? ''} name="description" rows={2} />
            </label>
            <label className="field field-wide">
              <span>Specifications (structured JSON)</span>
              <textarea
                defaultValue={JSON.stringify(editing?.specifications ?? {}, null, 2)}
                name="specifications"
                rows={5}
              />
            </label>
            <label className="field field-wide">
              <span>Catalog terms — one per line: months, currency, price</span>
              <textarea
                defaultValue={
                  editing?.terms
                    .map(
                      (term) =>
                        `${term.termMonths}, ${term.currency}, ${term.standardSellingPrice}`,
                    )
                    .join('\n') ?? ''
                }
                name="terms"
                placeholder="12, JOD, 250.000"
                rows={5}
              />
            </label>
            <div className="field-wide flex gap-3">
              <button className="button-primary" disabled={saveState.busy} type="submit">
                Save package
              </button>
              <button className="button-secondary" disabled={saveState.busy} onClick={() => setFormOpen(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
      <section className="panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Package</th>
                <th>Type</th>
                <th>Terms</th>
                <th>Subscriptions</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.name}</strong>
                    <br />
                    <span className="muted text-xs">
                      {item.code} · {item.kind}
                    </span>
                  </td>
                  <td>{item.serviceType?.name ?? item.serviceTypeNameSnapshot ?? 'Unclassified'}</td>
                  <td>
                    {item.terms.length
                      ? item.terms
                          .map(
                            (term) =>
                              `${term.termMonths}m ${term.standardSellingPrice} ${term.currency}${term.active ? '' : ' (Inactive)'}`,
                          )
                          .join(' · ')
                      : 'Custom price'}
                  </td>
                  <td>{item._count.subscriptions}</td>
                  <td>
                    <span className="status-pill">{item.active ? 'ACTIVE' : 'INACTIVE'}</span>
                  </td>
                  <td>
                    {can('ADMIN') && (
                      <button
                        className="button-small"
                        onClick={() => {
                          setEditing(item);
                          setError(''); setMessage(''); setFormOpen(true);
                        }}
                        type="button"
                      >
                        Edit
                      </button>
                    )}
                    {can('ADMIN') && <button className="button-small danger" type="button" disabled={deleting !== null} onClick={() => void deleteItem(item.id)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Field({
  label,
  name,
  value,
  required,
}: {
  label: string;
  name: string;
  value?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input defaultValue={value} name={name} required={required} />
    </label>
  );
}
