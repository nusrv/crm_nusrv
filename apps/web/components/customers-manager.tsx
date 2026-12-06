'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { apiRequest, type PageResult } from '../lib/api';
import { customerDisplayName, customerSecondaryName } from '../lib/customer-name';
import { useControlPanel } from './app-shell';
import { Modal } from './modal';
import { useModalSave } from '../lib/use-modal-save';
import { Notice } from './notice';
import { PageHeading } from './page-heading';
import { SubscriptionModal } from './subscription-modal';

interface BillingEntity {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

interface Customer {
  id: string;
  customerCode: string;
  nameEn: string | null;
  nameAr: string | null;
  contactName: string | null;
  primaryEmail: string;
  secondaryEmail: string | null;
  phone: string | null;
  address: string | null;
  country: string | null;
  taxNumber: string | null;
  preferredLanguage: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes: string | null;
  billingEntityId: string;
  billingEntity: BillingEntity | null;
  billingEntityNameSnapshot?: string | null;
  _count: { subscriptions: number };
}

const emptyCustomer = {
  nameEn: '',
  nameAr: '',
  contactName: '',
  primaryEmail: '',
  secondaryEmail: '',
  phone: '',
  phoneCountryCallingCode: '',
  address: '',
  country: '',
  taxNumber: '',
  preferredLanguage: 'en',
  billingEntityId: '',
  status: 'ACTIVE',
  notes: '',
};

// The Phone field takes a local number (e.g. "0799442940") and the calling code field takes
// its country prefix (e.g. "+962") separately, but the API requires one combined E.164 value
// (the calling code as its literal prefix). Combine them the way a customer types them in;
// if someone pastes an already-complete "+..." number into Phone, leave it untouched.
function composePhone(rawPhone: string, callingCode: string): string | undefined {
  const digits = rawPhone.replace(/[\s()-]/g, '');
  if (!digits) return undefined;
  if (digits.startsWith('+')) return digits;
  if (!callingCode) return digits;
  return `${callingCode}${digits.replace(/^0+/, '')}`;
}

export function CustomersManager() {
  const { can } = useControlPanel();
  const canManage = can('ADMIN');
  const [customers, setCustomers] = useState<PageResult<Customer> | null>(null);
  const [entities, setEntities] = useState<BillingEntity[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [billingEntityId, setBillingEntityId] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const saveState = useModalSave();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pendingEditId, setPendingEditId] = useState('');

  const load = useCallback(async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: '20' });
    if (search.trim()) params.set('search', search.trim());
    if (status) params.set('status', status);
    if (billingEntityId) params.set('billingEntityId', billingEntityId);
    if (createdFrom) params.set('createdFrom', createdFrom);
    if (createdTo) params.set('createdTo', createdTo);
    const [customerResult, entityResult] = await Promise.all([
      apiRequest<PageResult<Customer>>(`/customers?${params.toString()}`),
      apiRequest<BillingEntity[]>('/billing-entities'),
    ]);
    setCustomers(customerResult);
    setEntities(entityResult);
  }, [page, search, status, billingEntityId, createdFrom, createdTo]);

  useEffect(() => {
    setPendingEditId(new URLSearchParams(window.location.search).get('edit') ?? '');
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Load failed.'),
    );
  }, [load]);

  useEffect(() => {
    if (!pendingEditId) return;
    const target = customers?.data.find((item) => item.id === pendingEditId);
    if (target) {
      setEditing(target);
      setError(''); setSuccess(''); setFormOpen(true);
      setPendingEditId('');
      return;
    }
    // The customer to edit may not be on the current (filtered/paginated) page — fetch it
    // directly rather than requiring it to already be loaded.
    void apiRequest<Customer>(`/customers/${pendingEditId}`)
      .then((customer) => {
        setEditing(customer);
        setError(''); setSuccess(''); setFormOpen(true);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Load failed.'))
      .finally(() => setPendingEditId(''));
  }, [pendingEditId, customers]);

  function openCreate() {
    setEditing(null);
    setError(''); setSuccess(''); setFormOpen(true);
  }

  function openEdit(customer: Customer) {
    setEditing(customer);
    setError(''); setSuccess(''); setFormOpen(true);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const callingCode = value('phoneCountryCallingCode');
    const body = {
      nameEn: value('nameEn') || undefined,
      nameAr: value('nameAr') || undefined,
      contactName: value('contactName') || undefined,
      // primaryEmail is never sent through this generic edit/create form once a customer already
      // exists — the API rejects it there (see UpdateCustomerDto). Only the create path may set the
      // initial primary email; changing an existing customer's primary email goes through Contact
      // Channels on the customer's own detail page, which keeps the normalized channel and this
      // scalar in sync.
      ...(editing ? {} : { primaryEmail: value('primaryEmail') }),
      secondaryEmail: value('secondaryEmail') || undefined,
      phone: composePhone(value('phone'), callingCode),
      phoneCountryCallingCode: callingCode || undefined,
      address: value('address') || undefined,
      country: value('country') || undefined,
      taxNumber: value('taxNumber') || undefined,
      preferredLanguage: value('preferredLanguage'),
      billingEntityId: editing && value('billingEntityId') === editing.billingEntityId ? undefined : value('billingEntityId'),
      // Lifecycle status is never sent through this generic edit/create form once a customer
      // already exists — the API rejects it there (see UpdateCustomerDto). Only the create path
      // may set an initial status; existing customers are deactivated/reactivated through their
      // own dedicated actions below.
      ...(editing ? {} : { status: value('status') }),
      notes: value('notes') || undefined,
    };
    if (!saveState.begin()) return;
    try {
      const saved = await apiRequest<Customer>(`/customers${editing ? `/${editing.id}` : ''}`, {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      setSuccess(editing ? 'Customer updated.' : 'Customer created.');
      setEditing(saved);
      saveState.markSaved();
      await load().catch(() => setError('Saved successfully, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Save failed.');
    } finally {
      saveState.finish();
    }
  }

  async function deactivate(customer: Customer) {
    if (
      !window.confirm(
        `Deactivate ${customerDisplayName(customer)}? This does not delete any records. Their subscriptions will become inactive for CRM tracking only. Hosting and email services are not affected.`,
      )
    )
      return;
    try {
      await apiRequest(`/customers/${customer.id}/deactivate`, { method: 'POST' });
      setSuccess('Customer deactivated; operational history was preserved.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Deactivation failed.');
    }
  }

  async function reactivate(customer: Customer) {
    if (
      !window.confirm(
        `Reactivate ${customerDisplayName(customer)}? Their subscriptions remain inactive in CRM tracking until individually updated. Hosting and email services are not affected.`,
      )
    )
      return;
    try {
      await apiRequest(`/customers/${customer.id}/reactivate`, { method: 'POST' });
      setSuccess('Customer reactivated.');
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Reactivation failed.');
    }
  }

  async function deleteCustomer(customer: Customer) {
    try {
      const result = await apiRequest<{ deletedSubscriptions: number }>(
        `/customers/${customer.id}`,
        { method: 'DELETE' },
      );
      setSuccess(`Customer deleted along with ${result.deletedSubscriptions} subscription(s).`);
      if (editing?.id === customer.id) {
        setEditing(null);
        setFormOpen(false);
      }
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Delete failed.');
    }
  }

  function toggleSelected(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllOnPage() {
    const pageIds = customers?.data.map((customer) => customer.id) ?? [];
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) {
        for (const id of pageIds) next.delete(id);
      } else {
        for (const id of pageIds) next.add(id);
      }
      return next;
    });
  }

  async function deleteSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    if (
      !window.confirm(
        `Permanently delete ${String(ids.length)} selected customer(s) and all their subscriptions? This cannot be undone.`,
      )
    )
      return;
    setError('');
    setSuccess('');
    let deleted = 0;
    const failures: string[] = [];
    for (const id of ids) {
      const customer = customers?.data.find((entry) => entry.id === id);
      try {
        await apiRequest(`/customers/${id}`, { method: 'DELETE' });
        deleted += 1;
      } catch (cause) {
        failures.push(
          `${customer ? customerDisplayName(customer) : id}: ${cause instanceof Error ? cause.message : 'delete failed'}`,
        );
      }
    }
    setSelected(new Set());
    if (deleted) setSuccess(`Deleted ${String(deleted)} customer(s).`);
    if (failures.length)
      setError(`Could not delete ${String(failures.length)}: ${failures.join('; ')}`);
    await load();
  }

  const defaults = editing
    ? {
        ...emptyCustomer,
        ...Object.fromEntries(
          Object.entries(editing).map(([key, value]) => [key, value === null ? '' : value]),
        ),
      }
    : emptyCustomer;

  return (
    <>
      <PageHeading
        title="Customers"
        description="Operational customer records. Every customer is assigned to one legal Billing Entity; closing is controlled and non-destructive."
      />
      {!formOpen && (
        <>
          <Notice message={error} />
          <Notice message={success} tone="success" />
        </>
      )}
      {canManage && (
        <div className="mb-4">
          <button className="button-primary" onClick={openCreate} type="button">
            + Create customer
          </button>
        </div>
      )}
      {formOpen && (
        <Modal
          closeDisabled={saveState.busy}
          onClose={() => { if (!saveState.busy) setFormOpen(false); }}
          title={editing ? `Edit ${customerDisplayName(editing)}` : 'Create customer'}
        >
          <Notice message={error} />
          <Notice message={success} tone="success" />
          {editing && <p className="muted mb-4 text-xs">Customer Code: {editing.customerCode}</p>}
          {!editing && (
            <p className="muted mb-4 text-xs">
              Customer code is generated automatically from the Billing Entity once created.
            </p>
          )}
          <form
            className="form-grid"
            key={`${editing?.id ?? 'new'}:${saveState.revision}`}
            onSubmit={(event) => void save(event)}
          >
            <Field label="Customer Name (English)" name="nameEn" value={String(defaults.nameEn)} />
            <Field label="Customer Name (Arabic)" name="nameAr" value={String(defaults.nameAr)} />
            <p className="muted field-wide text-xs">
              At least one of English or Arabic name is required.
            </p>
            <Field label="Contact name" name="contactName" value={String(defaults.contactName)} />
            {editing ? (
              <p className="field field-wide muted text-xs">
                <span>Primary email</span>
                {String(defaults.primaryEmail)} — change it from Contact Channels on this
                customer&apos;s detail page.
              </p>
            ) : (
              <Field
                label="Primary email"
                name="primaryEmail"
                required
                type="email"
                value={String(defaults.primaryEmail)}
              />
            )}
            <Field
              label="Secondary email"
              name="secondaryEmail"
              type="email"
              value={String(defaults.secondaryEmail)}
            />
            <Field
              label="Phone (local number)"
              name="phone"
              placeholder="e.g. 0799442940"
              value={String(defaults.phone)}
            />
            <Field
              label="Phone country calling code"
              name="phoneCountryCallingCode"
              placeholder="e.g. +962"
              value=""
            />
            <Field label="Country" name="country" value={String(defaults.country)} />
            <Field label="Tax number" name="taxNumber" value={String(defaults.taxNumber)} />
            <label className="field">
              <span>Preferred language</span>
              <select defaultValue={String(defaults.preferredLanguage)} name="preferredLanguage">
                <option value="en">English</option>
                <option value="ar">Arabic</option>
              </select>
            </label>
            <label className="field">
              <span>Billing Entity</span>
              <select
                defaultValue={String(defaults.billingEntityId)}
                name="billingEntityId"
                required
              >
                <option value="">Select…</option>
                {editing && !entities.some(entity => entity.id === editing.billingEntityId && entity.active) && <option value={editing.billingEntityId}>{editing.billingEntity?.name ?? editing.billingEntityNameSnapshot ?? 'Historical issuer'} — unavailable</option>}
                {entities
                  .filter((entity) => entity.active)
                  .map((entity) => (
                    <option key={entity.id} value={entity.id}>
                      {entity.name}
                    </option>
                  ))}
              </select>
            </label>
            {!editing && (
              <label className="field">
                <span>Status</span>
                <select defaultValue={String(defaults.status)} name="status">
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </label>
            )}
            <label className="field field-wide">
              <span>Address</span>
              <textarea defaultValue={String(defaults.address)} name="address" rows={2} />
            </label>
            <label className="field field-wide">
              <span>Notes</span>
              <textarea defaultValue={String(defaults.notes)} name="notes" rows={3} />
            </label>
            <div className="field-wide flex gap-3">
              <button className="button-primary" disabled={saveState.busy} type="submit">
                {editing ? 'Save changes' : 'Create customer'}
              </button>
              <button className="button-secondary" disabled={saveState.busy} onClick={() => setFormOpen(false)} type="button">
                Cancel
              </button>
            </div>
          </form>
          {editing && can('ADMIN') && <CustomerSubscriptionPanel key={editing.id} customer={editing}
            onChanged={() => void load().catch(() => setError('Saved; refresh the customer list.'))} />}
        </Modal>
      )}
      <section className="panel">
        <div className="toolbar flex flex-wrap items-end gap-3">
          <input
            aria-label="Search customers"
            onChange={(event) => {
              setPage(1);
              setSearch(event.target.value);
            }}
            placeholder="Search code, name (English/Arabic), email, phone"
            value={search}
          />
          <select
            aria-label="Customer status"
            onChange={(event) => {
              setPage(1);
              setStatus(event.target.value);
            }}
            value={status}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <select
            aria-label="Billing Entity filter"
            onChange={(event) => {
              setPage(1);
              setBillingEntityId(event.target.value);
            }}
            value={billingEntityId}
          >
            <option value="">All Billing Entities</option>
            {entities.map((entity) => (
              <option key={entity.id} value={entity.id}>
                {entity.name}
              </option>
            ))}
          </select>
          <label className="field">
            <span>Created from</span>
            <input
              aria-label="Created from"
              onChange={(event) => {
                setPage(1);
                setCreatedFrom(event.target.value);
              }}
              type="date"
              value={createdFrom}
            />
          </label>
          <label className="field">
            <span>Created to</span>
            <input
              aria-label="Created to"
              onChange={(event) => {
                setPage(1);
                setCreatedTo(event.target.value);
              }}
              type="date"
              value={createdTo}
            />
          </label>
          {(search || status || billingEntityId || createdFrom || createdTo) && (
            <button
              className="button-small"
              onClick={() => {
                setPage(1);
                setSearch('');
                setStatus('');
                setBillingEntityId('');
                setCreatedFrom('');
                setCreatedTo('');
              }}
              type="button"
            >
              Clear filters
            </button>
          )}
          {can('ADMIN') && selected.size > 0 && (
            <button
              className="button-small danger"
              onClick={() => void deleteSelected()}
              type="button"
            >
              Delete {selected.size} selected
            </button>
          )}
        </div>
        <div className="table-wrap mt-4">
          <table>
            <thead>
              <tr>
                {can('ADMIN') && (
                  <th>
                    <input
                      aria-label="Select all customers on this page"
                      checked={
                        (customers?.data.length ?? 0) > 0 &&
                        (customers?.data.every((customer) => selected.has(customer.id)) ?? false)
                      }
                      onChange={() => toggleSelectAllOnPage()}
                      type="checkbox"
                    />
                  </th>
                )}
                <th>Customer</th>
                <th>Email / phone</th>
                <th>Billing Entity</th>
                <th>Subscriptions</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {customers?.data.map((customer) => (
                <tr key={customer.id}>
                  {can('ADMIN') && (
                    <td>
                      <input
                        aria-label={`Select ${customerDisplayName(customer)}`}
                        checked={selected.has(customer.id)}
                        onChange={() => toggleSelected(customer.id)}
                        type="checkbox"
                      />
                    </td>
                  )}
                  <td>
                    <Link className="table-link" href={`/dashboard/customers/${customer.id}`}>
                      <strong>{customerDisplayName(customer)}</strong>
                      {customerSecondaryName(customer) && (
                        <>
                          <br />
                          <span className="muted" dir="auto">
                            {customerSecondaryName(customer)}
                          </span>
                        </>
                      )}
                    </Link>
                  </td>
                  <td>
                    {customer.primaryEmail}
                    <br />
                    <span className="muted">{customer.phone}</span>
                  </td>
                  <td>{customer.billingEntity?.name ?? customer.billingEntityNameSnapshot ?? 'Unassigned issuer'}</td>
                  <td>{customer._count.subscriptions}</td>
                  <td>
                    <span className="status-pill">{customer.status}</span>
                  </td>
                  <td className="space-x-2">
                    <Link
                      className="button-small inline-block"
                      href={`/dashboard/customers/${customer.id}`}
                    >
                      View
                    </Link>
                    {canManage && (
                      <button
                        className="button-small"
                        onClick={() => openEdit(customer)}
                        type="button"
                      >
                        Edit
                      </button>
                    )}
                    {can('ADMIN') && customer.status === 'ACTIVE' && (
                      <button
                        className="button-small danger"
                        onClick={() => void deactivate(customer)}
                        type="button"
                      >
                        Deactivate
                      </button>
                    )}
                    {can('ADMIN') && customer.status === 'INACTIVE' && (
                      <button
                        className="button-small"
                        onClick={() => void reactivate(customer)}
                        type="button"
                      >
                        Reactivate
                      </button>
                    )}
                    {can('ADMIN') && (
                      <button
                        className="button-small danger"
                        onClick={() => void deleteCustomer(customer)}
                        type="button"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination meta={customers?.meta} onPage={setPage} />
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
  placeholder,
}: {
  label: string;
  name: string;
  value: string;
  required?: boolean;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        defaultValue={value}
        name={name}
        placeholder={placeholder}
        required={required}
        type={type}
      />
    </label>
  );
}

function Pagination({
  meta,
  onPage,
}: {
  meta?: PageResult<unknown>['meta'];
  onPage: (page: number) => void;
}) {
  if (!meta) return null;
  return (
    <div className="pagination">
      <button disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} type="button">
        Previous
      </button>
      <span>
        Page {meta.page} of {Math.max(meta.pageCount, 1)} · {meta.total} records
      </span>
      <button
        disabled={meta.page >= meta.pageCount}
        onClick={() => onPage(meta.page + 1)}
        type="button"
      >
        Next
      </button>
    </div>
  );
}


// A child dialog stays inside the parent customer dialog. Closing it restores
// the same mounted customer form, search, filters and list position.
function CustomerSubscriptionPanel({ customer, onChanged }: { customer: Customer; onChanged: () => void }) {
  const [rows, setRows] = useState<Array<{ id: string; name: string; subscriptionCode: string; status: string }> | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await apiRequest<PageResult<{ id: string; name: string; subscriptionCode: string; status: string }>>(
      '/subscriptions?' + new URLSearchParams({ customerId: customer.id, pageSize: '50' }).toString());
    setRows(result.data);
  }, [customer.id]);
  useEffect(() => { void load().catch(() => setError('Unable to load subscriptions.')); }, [load]);
  function changed(savedId?: string) {
    if (savedId) setId(savedId);
    void load().catch(() => setError('Saved, but the subscription list could not be refreshed.'));
    onChanged();
  }
  return <section className="mt-6 border-t border-[var(--line)] pt-5">
    <h4 className="font-semibold">Subscriptions</h4>
    <Notice message={error} />
    <div className="mt-3 flex flex-wrap gap-2">
      <button className="button-small" type="button" onClick={() => { setId(null); setOpen(true); }}>Add subscription</button>
      {rows?.map(row => <button className="button-secondary" type="button" key={row.id}
        onClick={() => { setId(row.id); setOpen(true); }}>{row.name} · {row.subscriptionCode}</button>)}
    </div>
    {rows?.length === 50 && <p className="muted text-sm mt-2">Showing the first 50 subscriptions. Open the customer details for the full list.</p>}
    {open && <SubscriptionModal subscriptionId={id} lockedCustomer={customer}
      onClose={() => { setOpen(false); setId(null); }}
      onSaved={changed} onDeleted={() => { setOpen(false); setId(null); changed(); }} />}
  </section>;
}
