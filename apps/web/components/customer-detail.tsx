'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { apiRequest } from '../lib/api';
import { customerCombinedLabel } from '../lib/customer-name';
import { useControlPanel } from './app-shell';
import { CustomerChannelsManager } from './customer-channels-manager';
import { Modal } from './modal';
import { useModalSave } from '../lib/use-modal-save';
import { workspaceStatus } from '../lib/workspace-status';
import { Notice } from './notice';
import { PageHeading } from './page-heading';
import { SubscriptionModal } from './subscription-modal';
import { CustomerBalancesPanel } from './invoice-payments-panel';

interface BillingEntity {
  id: string;
  code: string;
  name: string;
}

interface Customer {
  id: string;
  customerCode: string;
  nameEn: string | null;
  nameAr: string | null;
  contactName: string | null;
  primaryEmail: string;
  effectivePrimaryEmail: { email: string; source: 'NORMALIZED_PRIMARY' | 'LEGACY_SCALAR_FALLBACK' } | null;
  secondaryEmail: string | null;
  phone: string | null;
  address: string | null;
  country: string | null;
  taxNumber: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  notes: string | null;
  billingEntity: BillingEntity | null;
  billingEntityNameSnapshot?: string | null;
  contacts?: Array<{
    id: string;
    role: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    primary: boolean;
    active: boolean;
  }>;
  subscriptions?: Array<{
    id: string;
    subscriptionCode: string;
    name: string;
    renewalDate: string;
    status: string;
    serviceType: { name: string } | null;
    serviceTypeNameSnapshot?: string | null;
  }>;
}

export function CustomerDetail() {
  const params = useParams<{ id: string }>();
  const customerId = params.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { can } = useControlPanel();
  const canManage = can('ADMIN');
  const [detail, setDetail] = useState<Customer | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [contactFormOpen, setContactFormOpen] = useState(false);
  const [contactSaved, setContactSaved] = useState(false);
  const saveState = useModalSave();
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [subscriptionModalId, setSubscriptionModalId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setDetail(await apiRequest<Customer>(`/customers/${customerId}`));
  }, [customerId]);

  useEffect(() => {
    apiRequest<Customer>(`/customers/${customerId}`)
      .then(setDetail)
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : 'Unable to load customer.'),
      );
  }, [customerId]);

  // Deep-link the create-subscription modal onto this page's own URL (?newSubscription=1) so a
  // refresh while it's open reopens it with the same Customer context — `customerId` itself is
  // already sourced from the route, which Next.js already preserves across a refresh on its own.
  useEffect(() => {
    if (searchParams.get('newSubscription') === '1') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSubscriptionModalId(null);
      setSubscriptionModalOpen(true);
    }
    // Only ever read this once per mount — the modal's own open/close handlers own the param
    // afterward, so this must not re-fire just because searchParams' identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [deletingContact, setDeletingContact] = useState<string | null>(null);
  async function deleteContact(id: string) {
    if (deletingContact) return;
    setDeletingContact(id);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/customers/${customerId}/contacts/${id}`, { method: 'DELETE' });
      await load();
      setSuccess('Contact deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete contact.');
    } finally {
      setDeletingContact(null);
    }
  }

  async function addContact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (contactSaved) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    if (!saveState.begin()) return;
    try {
      await apiRequest(`/customers/${customerId}/contacts`, {
        method: 'POST',
        body: JSON.stringify({
          role: value('role'),
          name: value('name') || undefined,
          email: value('email') || undefined,
          phone: value('phone') || undefined,
          primary: value('primary') === 'true',
        }),
      });
      setSuccess('Customer contact saved and audited.');
      setError('');
      setContactSaved(true);
      await load().catch(() => setError('Contact saved; refresh the customer to see it.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Contact save failed.');
    } finally {
      saveState.finish();
    }
  }

  function openSubscription(id: string) {
    setSubscriptionModalId(id);
    setSubscriptionModalOpen(true);
  }

  function openCreateSubscription() {
    setSubscriptionModalId(null);
    setSubscriptionModalOpen(true);
    router.replace(`/dashboard/customers/${customerId}?newSubscription=1`, { scroll: false });
  }

  function closeSubscriptionModal() {
    setSubscriptionModalOpen(false);
    setSubscriptionModalId(null);
    if (searchParams.get('newSubscription') === '1') {
      router.replace(`/dashboard/customers/${customerId}`, { scroll: false });
    }
  }

  async function handleSubscriptionSaved(id: string) {
    setSubscriptionModalId(id);
    if (searchParams.get('newSubscription') === '1') {
      router.replace(`/dashboard/customers/${customerId}`, { scroll: false });
    }
    setSuccess('Subscription saved and audited.');
    await load().catch(() => setError('Subscription saved; refresh the customer to see it.'));
  }

  async function handleSubscriptionDeleted() {
    closeSubscriptionModal();
    setSuccess('Subscription deleted and audited.');
    await load();
  }

  if (!detail) {
    return (
      <>
        <PageHeading title="Customer" description="Loading…" />
        <Notice message={error} />
      </>
    );
  }

  return (
    <>
      <Link className="table-link" href="/dashboard/customers">
        ← Back to customers
      </Link>
      <PageHeading
        title={customerCombinedLabel(detail)}
        description={`${detail.customerCode} · ${detail.billingEntity?.name ?? detail.billingEntityNameSnapshot ?? 'Unassigned issuer'} · ${detail.status}`}
      />
      {can('ADMIN') && <CustomerBalancesPanel customerId={customerId} />}
      {!contactFormOpen && (
        <>
          <Notice message={error} />
          <Notice message={success} tone="success" />
        </>
      )}
      <section className="panel">
        <h4 className="font-medium">Company details</h4>
        <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <p>
            <span className="muted">Primary email:</span>{' '}
            {detail.effectivePrimaryEmail
              ? detail.effectivePrimaryEmail.email
              : 'No active primary email on file — set one in Contact channels below.'}
          </p>
          <p>
            <span className="muted">Secondary email:</span> {detail.secondaryEmail ?? '—'}
          </p>
          <p>
            <span className="muted">Phone:</span> {detail.phone ?? '—'}
          </p>
          <p>
            <span className="muted">Country:</span> {detail.country ?? '—'}
          </p>
          <p>
            <span className="muted">Tax number:</span> {detail.taxNumber ?? '—'}
          </p>
          <p>
            <span className="muted">Contact name:</span> {detail.contactName ?? '—'}
          </p>
          {detail.address && (
            <p className="sm:col-span-2">
              <span className="muted">Address:</span> {detail.address}
            </p>
          )}
          {detail.notes && (
            <p className="sm:col-span-2">
              <span className="muted">Notes:</span> {detail.notes}
            </p>
          )}
        </div>
        {canManage && (
          <Link
            className="button-small mt-4 inline-block"
            href={`/dashboard/customers?edit=${detail.id}`}
          >
            Edit company details
          </Link>
        )}
      </section>
      <section className="panel mt-6">
        <h4 className="font-medium">Contact channels</h4>
        <CustomerChannelsManager canManage={canManage} customerId={detail.id} onChanged={load} />
        <div className="mt-6 flex items-center justify-between gap-3">
          <h4 className="font-medium">Combined contacts</h4>
          {canManage && (
            <button className="button-small" onClick={() => { setContactSaved(false); setSuccess(''); setError(''); setContactFormOpen(true); }} type="button">
              + Add contact
            </button>
          )}
        </div>
        <div className="mt-2 space-y-2">
          {detail.contacts
            ?.map((contact) => (
              <div className="rounded-lg border border-[var(--line)] p-3 text-sm" key={contact.id}>
                <strong>
                  {contact.role}
                  {contact.primary ? ' · Primary' : ''}
                </strong>{' '}
                · {contact.name ?? 'Unnamed'} · {contact.email ?? 'No email'} ·{' '}
                {contact.phone ?? 'No phone'}{contact.active ? '' : ' · Inactive'}
                {canManage && <button className="button-small danger ml-2" type="button" disabled={deletingContact !== null} onClick={() => void deleteContact(contact.id)}>Delete</button>}
              </div>
            ))}
          {!detail.contacts?.length && (
            <p className="muted text-sm">No combined contacts.</p>
          )}
        </div>
        {contactFormOpen && (
          <Modal closeDisabled={saveState.busy} onClose={() => setContactFormOpen(false)} title="Add contact">
            <Notice message={error} />
            <Notice message={success} tone="success" />
            {!contactSaved && <form className="form-grid" onSubmit={(event) => void addContact(event)}>
              <label className="field">
                <span>Contact role</span>
                <select name="role">
                  <option>PRIMARY</option>
                  <option>BILLING</option>
                  <option>TECHNICAL</option>
                  <option>MANAGEMENT</option>
                  <option>OTHER</option>
                </select>
              </label>
              <Field label="Contact name" name="name" />
              <Field label="Contact email" name="email" type="email" />
              <Field label="Contact phone" name="phone" />
              <label className="field">
                <span>Primary</span>
                <select name="primary">
                  <option value="false">No</option>
                  <option value="true">Yes</option>
                </select>
              </label>
              <div className="field-wide flex gap-3">
                <button className="button-primary" disabled={saveState.busy} type="submit">
                  Add contact
                </button>
                <button
                  className="button-secondary"
                  disabled={saveState.busy}
                  onClick={() => setContactFormOpen(false)}
                  type="button"
                >
                  Cancel
                </button>
              </div>
            </form>}
          </Modal>
        )}
      </section>
      <section className="panel mt-6">
        <h4 className="font-medium">Subscriptions</h4>
        <Link className="button-small" href={`/dashboard/renewals?customer=${customerId}`}>View customer renewals / reminders</Link>
        {canManage && (
          <button className="button-small mt-3" onClick={openCreateSubscription} type="button">
            Add another subscription to this customer
          </button>
        )}
        <div className="mt-3 space-y-2">
          {detail.subscriptions?.length ? (
            detail.subscriptions.map((subscription) => (
              <button
                className="block w-full rounded-lg border border-[var(--line)] p-3 text-left text-sm transition hover:border-[var(--accent)] hover:bg-[var(--surface)]"
                key={subscription.id}
                onClick={() => openSubscription(subscription.id)}
                type="button"
              >
                <strong>{subscription.subscriptionCode}</strong> · {subscription.name} ·{' '}
                {subscription.serviceType?.name ?? subscription.serviceTypeNameSnapshot ?? 'Unclassified'} · {workspaceStatus(subscription.status)} · renews{' '}
                {subscription.renewalDate.slice(0, 10)}
              </button>
            ))
          ) : (
            <p className="muted text-sm">No subscriptions.</p>
          )}
        </div>
      </section>
      {subscriptionModalOpen && (
        <SubscriptionModal
          lockedCustomer={{
            id: detail.id,
            customerCode: detail.customerCode,
            nameEn: detail.nameEn,
            nameAr: detail.nameAr,
          }}
          onClose={closeSubscriptionModal}
          onDeleted={() => void handleSubscriptionDeleted()}
          onSaved={id => void handleSubscriptionSaved(id)}
          subscriptionId={subscriptionModalId}
        />
      )}
    </>
  );
}

function Field({ label, name, type = 'text' }: { label: string; name: string; type?: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input name={name} type={type} />
    </label>
  );
}
