'use client';

import { workspaceStatus, mailDispatchStatus } from '../lib/workspace-status';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { apiRequest, type PageResult } from '../lib/api';
import { customerDisplayName } from '../lib/customer-name';
import {
  daysLeftLabel,
  daysUntilDue,
  urgencyOf,
  URGENCY_LABEL,
  type Urgency,
} from '../lib/renewal-timing';
import { Notice } from './notice';
import { PageHeading } from './page-heading';
import { RenewalCaseDetail } from './renewal-case-detail';
import { useControlPanel } from './app-shell';

interface RenewalHold {
  id: string;
  reason: string;
  active: boolean;
  expiresAt?: string | null;
}

interface RenewalCase {
  id: string;
  dueDate: string;
  status: string;
  clarificationPending: boolean;
  unreadReplyCount: number;
  reminderSummary: { acceptedCount: number; lastAcceptedAt: string | null; limited?: boolean };
  reminderState?: { state: string; explanation: string };
  subscription: {
    id: string;
    subscriptionCode: string;
    renewalDate: string;
    name: string;
    status: string;
    sellingPrice: string;
    currency: string;
    packageNameSnapshot: string | null;
    customer: {
      id: string;
      customerCode: string;
      nameEn: string | null;
      nameAr: string | null;
      billingEntity: { name: string };
    };
    serviceType: { name: string };
    servicePackage: { name: string } | null;
  };
  holds: RenewalHold[];
  communicationOutbox: Array<{ status: string; queuedAt: string; audience: string; smtpUncertain?: boolean }>;
  _count: { communicationOutbox: number };
}

interface RenewalSummary {
  dueWithin7Days: number;
  dueWithin30Days: number;
  overdue: number;
  awaitingCustomer: number;
  onHold: number;
}

interface ServiceTypeOption {
  id: string;
  name: string;
}

interface PackageOption {
  id: string;
  serviceTypeId: string;
  name: string;
}

interface BillingEntityOption {
  id: string;
  name: string;
}

interface OutboxMessage {
  id: string;
  audience: string;
  recipient: string;
  subject: string;
  daysBeforeDue: number;
  status: string;
  queuedAt: string;
  customer: { nameEn: string | null; nameAr: string | null };
  subscription: { name: string };
}

const REMINDER_STYLES: Record<string, { label: string; color: string }> = {
  NOT_SENT: { label: 'Not sent', color: '#dc2626' },
  QUEUED: { label: 'Queued', color: '#9ca3af' },
  SENDING: { label: 'Sending', color: '#2563eb' },
  SENT: { label: 'Sent', color: '#eab308' },
  REPLIED: { label: 'Replied', color: '#16a34a' },
  BLOCKED: { label: 'Blocked', color: '#f97316' },
  RETRY_PENDING: { label: 'Retry pending', color: '#f97316' },
  FAILED: { label: 'Failed', color: '#dc2626' },
  UNCERTAIN: { label: 'Uncertain', color: '#9333ea' },
  CANCELLED: { label: 'Cancelled', color: '#6b7280' },
};

const STATUS_OPTIONS = [
  'UPCOMING',
  'REMINDER_CYCLE',
  'AWAITING_CUSTOMER',
  'HUMAN_REVIEW',
  'ACCEPTED',
  'REJECTED',
  'FULFILLED',
  'DO_NOT_RENEW',
  'SUSPENDED',
  'CLOSED',
  'ERROR',
];

const URGENCY_OPTIONS: Urgency[] = ['overdue', 'today', 'week', 'month'];

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(base: Date, days: number): Date {
  const result = new Date(base);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

export function RenewalCasesManager() {
  const { can } = useControlPanel();
  const canHold = can('ADMIN');

  const [cases, setCases] = useState<RenewalCase[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<PageResult<RenewalCase>['meta'] | null>(null);
  const [customerFilter, setCustomerFilter] = useState('');
  const [asOf, setAsOf] = useState('');
  const [summary, setSummary] = useState<RenewalSummary | null>(null);
  const [outbox, setOutbox] = useState<OutboxMessage[]>([]);
  const [serviceTypes, setServiceTypes] = useState<ServiceTypeOption[]>([]);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [billingEntities, setBillingEntities] = useState<BillingEntityOption[]>([]);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [holdStatus, setHoldStatus] = useState('');
  const [serviceTypeId, setServiceTypeId] = useState('');
  const [servicePackageId, setServicePackageId] = useState('');
  const [billingEntityId, setBillingEntityId] = useState('');
  const [urgency, setUrgency] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');

  const [holdTarget, setHoldTarget] = useState<string | null>(null);
  const [holdReason, setHoldReason] = useState('');
  const [detailCaseId, setDetailCaseId] = useState<string | null>(null);
  const [prepareOnOpen, setPrepareOnOpen] = useState(false);
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [outboxSearch, setOutboxSearch] = useState('');
  const [outboxStatus, setOutboxStatus] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [reconcileJobId, setReconcileJobId] = useState<string | null>(null);
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false);
  const reconcileLock = useRef(false);
  const reconcileDeadline = useRef(0);

  const hasFilters = Boolean(
    customerFilter || search ||
    status ||
    holdStatus ||
    serviceTypeId ||
    servicePackageId ||
    billingEntityId ||
    urgency ||
    dueFrom ||
    dueTo,
  );

  const loadSequence = useRef(0);
  const load = useCallback(async (refreshOnly = false) => {
    const sequence = ++loadSequence.current;
    const params = new URLSearchParams({ pageSize: '50', page: String(page) });
    if (customerFilter) params.set('customerId', customerFilter);
    if (search) params.set('search', search);
    if (status) params.set('status', status);
    if (holdStatus) params.set('holdStatus', holdStatus);
    if (serviceTypeId) params.set('serviceTypeId', serviceTypeId);
    if (servicePackageId) params.set('servicePackageId', servicePackageId);
    if (billingEntityId) params.set('billingEntityId', billingEntityId);
    if (dueFrom) params.set('dueFrom', dueFrom);
    if (dueTo) params.set('dueTo', dueTo);
    // /service-types, /service-packages, and /billing-entities are not paginated: they return
    // plain arrays directly, unlike /renewal-cases and /communication-outbox, which both return
    // { data, meta }. See the /service-types crash this page had before for exactly what goes
    // wrong when that distinction is assumed wrong.
    if (refreshOnly) {
      const result = await apiRequest<PageResult<RenewalCase> & { asOf: string }>(`/renewal-cases?${params}`);
      if (sequence !== loadSequence.current) return;
      setCases(result.data ?? []); setMeta(result.meta); setAsOf(result.asOf);
      return;
    }
    const [caseResult, outboxResult, serviceTypeResult, packageResult, billingEntityResult] =
      await Promise.all([
        apiRequest<PageResult<RenewalCase> & { asOf: string }>(`/renewal-cases?${params}`),
        apiRequest<PageResult<OutboxMessage>>('/communication-outbox?pageSize=50'),
        apiRequest<ServiceTypeOption[]>('/service-types'),
        apiRequest<PackageOption[]>('/service-packages'),
        apiRequest<BillingEntityOption[]>('/billing-entities'),
      ]);
    // Defensive fallback to [] on every array-typed state: a future endpoint contract drift
    // should degrade to an empty list here, never crash the page on a stray .map() over
    // undefined.
    if (sequence !== loadSequence.current) return;
    setCases(caseResult.data ?? []);
    setMeta(caseResult.meta);
    setAsOf(caseResult.asOf ?? new Date().toISOString());
    setOutbox(outboxResult.data ?? []);
    setServiceTypes(serviceTypeResult ?? []);
    setPackages(packageResult ?? []);
    setBillingEntities(billingEntityResult ?? []);
  }, [
    page, customerFilter, search,
    status,
    holdStatus,
    serviceTypeId,
    servicePackageId,
    billingEntityId,
    dueFrom,
    dueTo,
  ]);

  const loadSummary = useCallback(async () => {
    setSummary(await apiRequest<RenewalSummary>('/renewal-cases/summary'));
  }, []);

  useEffect(() => {
    void load().catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Unable to load renewals.'),
    );
  }, [load]);

  useEffect(() => {
    void loadSummary().catch(() => {
      // The overview cards are a nice-to-have above the table; if they fail to load, the
      // filtered table below (already guarded by its own error state) still works.
    });
  }, [loadSummary]);

  useEffect(() => {
    if (detailCaseId || holdTarget || outboxOpen || reconcileJobId) return;
    let busy = false;
    const timer = setInterval(() => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      void Promise.all([load(true), loadSummary()]).catch(() => { /* Keep last successful snapshot. */ }).finally(() => { busy = false; });
    }, 30_000);
    return () => clearInterval(timer);
  }, [load, loadSummary, detailCaseId, holdTarget, outboxOpen, reconcileJobId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      const query = new URLSearchParams(window.location.search);
      if (query.get('case')) setDetailCaseId(query.get('case'));
      if (query.get('customer')) setCustomerFilter(query.get('customer') ?? '');
    });
    return () => { active = false; };
  }, []);

  function selectUrgency(value: string) {
    setPage(1);
    setUrgency(value);
    const today = new Date();
    if (value === 'overdue') {
      setDueFrom('');
      setDueTo(isoDate(addDays(today, -1)));
    } else if (value === 'today') {
      setDueFrom(isoDate(today));
      setDueTo(isoDate(today));
    } else if (value === 'week') {
      setDueFrom(isoDate(today));
      setDueTo(isoDate(addDays(today, 7)));
    } else if (value === 'month') {
      setDueFrom(isoDate(today));
      setDueTo(isoDate(addDays(today, 30)));
    } else {
      setDueFrom('');
      setDueTo('');
    }
  }

  function clearFilters() {
    setPage(1); setCustomerFilter('');
    setSearch('');
    setStatus('');
    setHoldStatus('');
    setServiceTypeId('');
    setServicePackageId('');
    setBillingEntityId('');
    setUrgency('');
    setDueFrom('');
    setDueTo('');
  }

  async function createHold() {
    if (!holdTarget || !holdReason.trim()) return;
    try {
      await apiRequest(`/renewal-cases/${holdTarget}/holds`, {
        method: 'POST',
        body: JSON.stringify({ reason: holdReason.trim() }),
      });
      setHoldTarget(null);
      setHoldReason('');
      setNotice('Workflow hold created.');
      setError('');
      await load();
      await loadSummary();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Hold failed.');
    }
  }

  async function releaseHold(caseId: string, holdId: string) {
    try {
      await apiRequest(`/renewal-cases/${caseId}/holds/${holdId}/release`, { method: 'POST' });
      setNotice('Workflow hold released.');
      setError('');
      await load();
      await loadSummary();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Release failed.');
    }
  }

  async function handleDetailChanged() {
    await load();
    await loadSummary();
  }

  async function refreshRenewals() {
    if (!canHold || reconcileLock.current || reconcileJobId) return;
    reconcileLock.current = true;
    setReconcileSubmitting(true); setError(''); setNotice('');
    try {
      const job = await apiRequest<{ jobId: string }>('/renewal-engine/reconcile', { method: 'POST' });
      if (!job.jobId) throw new Error('Reconciliation was not queued.');
      reconcileDeadline.current = Date.now() + 5 * 60 * 1000;
      setReconcileJobId(job.jobId);
      setNotice('Renewal reconciliation queued. No email will be sent.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to queue renewal reconciliation.');
    } finally {
      reconcileLock.current = false; setReconcileSubmitting(false);
    }
  }

  useEffect(() => {
    if (!reconcileJobId) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const result = await apiRequest<{ status: string; casesCreated?: number; limitReached?: boolean }>(`/renewal-engine/reconcile/${encodeURIComponent(reconcileJobId)}`);
        if (disposed) return;
        if (result.status === 'COMPLETED') {
          setNotice(`Renewal reconciliation completed. ${result.casesCreated ?? 0} new cases.${result.limitReached ? ' More cases may remain; periodic reconciliation will continue.' : ''} No email was sent by this operation.`);
          setReconcileJobId(null);
          await Promise.all([load(), loadSummary()]).catch(() => setError('Reconciliation completed, but the list could not be refreshed.'));
        } else if (result.status === 'QUEUED') {
          if (Date.now() >= reconcileDeadline.current) {
            setNotice('Reconciliation is still pending. Refresh the page later to see new cases.');
            setReconcileJobId(null);
          } else {
            timer = setTimeout(() => void check(), 2000);
          }
        } else {
          setNotice(''); setError('Renewal reconciliation did not complete or its job is no longer available.');
          setReconcileJobId(null);
        }
      } catch (cause) {
        if (!disposed) {
          setNotice(''); setError(cause instanceof Error ? cause.message : 'Unable to check reconciliation status.');
          setReconcileJobId(null);
        }
      }
    };
    void check();
    return () => { disposed = true; if (timer !== undefined) clearTimeout(timer); };
  }, [reconcileJobId, load, loadSummary]);

  const filteredOutbox = outbox.filter((message) => {
    if (outboxStatus && message.status !== outboxStatus) return false;
    if (!outboxSearch) return true;
    const needle = outboxSearch.toLowerCase();
    return (
      message.recipient.toLowerCase().includes(needle) ||
      message.subject.toLowerCase().includes(needle) ||
      customerDisplayName(message.customer).toLowerCase().includes(needle) ||
      message.subscription.name.toLowerCase().includes(needle)
    );
  });

  return (
    <>
      <PageHeading
        title="Renewal operations"
        description="Operational management of subscriptions that have entered the renewal workflow — driven by renewal cases, not a raw subscription list. Prepare and review reminders here; email is sent only on explicit human approval."
      />
      {canHold && <div className="mb-3">
        <button className="button-secondary" type="button" disabled={reconcileSubmitting || reconcileJobId !== null} onClick={() => void refreshRenewals()}>
          {reconcileSubmitting || reconcileJobId ? 'Refreshing renewals…' : 'Refresh Renewals'}
        </button>
        <p className="muted text-xs">Find missing renewal cases. This does not send email.</p>
      </div>}
      {customerFilter && <p className="muted">Showing renewal cases for the selected customer. <button className="button-small" type="button" onClick={() => { setCustomerFilter(''); setPage(1); }}>Show all customers</button></p>}
      {!holdTarget && !detailCaseId && (
        <>
          <Notice message={error} />
          <Notice message={notice} tone="success" />
        </>
      )}

      {summary && (
        <section className="metric-grid mb-6">
          {(
            [
              ['Due within 7 days', summary.dueWithin7Days],
              ['Due within 30 days', summary.dueWithin30Days],
              ['Overdue', summary.overdue],
              ['Awaiting customer', summary.awaitingCustomer],
              ['On hold', summary.onHold],
            ] as const
          ).map(([label, value]) => (
            <article className="metric-card" key={label}>
              <p className="text-sm text-[var(--muted)]">{label}</p>
              <p className="mt-3 text-3xl font-semibold">{value}</p>
            </article>
          ))}
        </section>
      )}

      <section className="panel mb-6 grid gap-3 md:grid-cols-4 xl:grid-cols-5">
        <input
          aria-label="Search renewals"
          className="input"
          onChange={(event) => { setPage(1); setSearch(event.target.value); }}
          placeholder="Customer code/name, subscription code/name"
          value={search}
        />
        <select
          aria-label="Renewal status"
          className="input"
          onChange={(event) => { setPage(1); setStatus(event.target.value); }}
          value={status}
        >
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((value) => (
            <option key={value} value={value}>{workspaceStatus(value)}</option>
          ))}
        </select>
        <select
          aria-label="Hold state"
          className="input"
          onChange={(event) => { setPage(1); setHoldStatus(event.target.value); }}
          value={holdStatus}
        >
          <option value="">Any hold state</option>
          <option value="ACTIVE">On hold</option>
          <option value="NONE">No active hold</option>
        </select>
        <select
          aria-label="Urgency"
          className="input"
          onChange={(event) => selectUrgency(event.target.value)}
          value={urgency}
        >
          <option value="">Any urgency</option>
          {URGENCY_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {URGENCY_LABEL[value]}
            </option>
          ))}
        </select>
        <select
          aria-label="Service Type filter"
          className="input"
          onChange={(event) => {
            setPage(1);
            setServiceTypeId(event.target.value);
            setServicePackageId('');
          }}
          value={serviceTypeId}
        >
          <option value="">All service types</option>
          {serviceTypes.map((serviceType) => (
            <option key={serviceType.id} value={serviceType.id}>
              {serviceType.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Package filter"
          className="input"
          onChange={(event) => { setPage(1); setServicePackageId(event.target.value); }}
          value={servicePackageId}
        >
          <option value="">All packages</option>
          {packages
            .filter((item) => !serviceTypeId || item.serviceTypeId === serviceTypeId)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
        </select>
        <select
          aria-label="Billing Entity filter"
          className="input"
          onChange={(event) => { setPage(1); setBillingEntityId(event.target.value); }}
          value={billingEntityId}
        >
          <option value="">All Billing Entities</option>
          {billingEntities.map((entity) => (
            <option key={entity.id} value={entity.id}>
              {entity.name}
            </option>
          ))}
        </select>
        <label className="field">
          <span>Due from</span>
          <input
            aria-label="Due from"
            onChange={(event) => {
              setPage(1);
              setDueFrom(event.target.value);
              setUrgency('');
            }}
            type="date"
            value={dueFrom}
          />
        </label>
        <label className="field">
          <span>Due to</span>
          <input
            aria-label="Due to"
            onChange={(event) => {
              setPage(1);
              setDueTo(event.target.value);
              setUrgency('');
            }}
            type="date"
            value={dueTo}
          />
        </label>
        {hasFilters && (
          <button className="button-small" onClick={clearFilters} type="button">
            Clear filters
          </button>
        )}
      </section>

      {holdTarget ? (
        <section className="panel mb-6">
          <h3 className="font-semibold">Create workflow hold</h3>
          <textarea
            className="input mt-3 min-h-24"
            onChange={(event) => setHoldReason(event.target.value)}
            placeholder="Required operational reason"
            value={holdReason}
          />
          <div className="mt-3 flex gap-2">
            <button className="button-primary" onClick={() => void createHold()} type="button">
              Save hold
            </button>
            <button className="button-secondary" onClick={() => setHoldTarget(null)} type="button">
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      <section className="panel overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Due</th>
              <th>Days</th>
              <th>Customer</th>
              <th>Subscription</th>
              <th>Service / Package</th>
              <th>Amount</th>
              <th>Billing Entity</th>
              <th>Status</th>
              <th>Reminder</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((renewalCase) => {
              const activeHold = renewalCase.holds.find(
                (hold) => hold.active && (!hold.expiresAt || new Date(hold.expiresAt) > new Date()),
              );
              const days = asOf ? daysUntilDue(renewalCase.dueDate, asOf) : 0;
              const { subscription } = renewalCase;
              const { customer } = subscription;
              const historicalCycle = renewalCase.dueDate.slice(0, 10) !== subscription.renewalDate.slice(0, 10);
              return (
                <tr key={renewalCase.id}>
                  <td>{renewalCase.dueDate.slice(0, 10)}{historicalCycle && <p className="muted text-xs" title={'Current subscription due date: ' + subscription.renewalDate.slice(0, 10)}>Historical cycle</p>}</td>
                  <td className={urgencyOf(days) === 'overdue' ? 'danger' : undefined}>
                    {daysLeftLabel(days)}
                  </td>
                  <td>
                    <Link className="table-link" href={`/dashboard/customers/${customer.id}`}>
                      {customer.customerCode} · {customerDisplayName(customer)}
                    </Link>
                  </td>
                  <td>
                    <Link
                      className="table-link"
                      href={`/dashboard/subscriptions?edit=${subscription.id}`}
                    >
                      {subscription.subscriptionCode}
                    </Link>
                    <p className="text-xs text-[var(--muted)]">{subscription.name}</p>
                  </td>
                  <td>
                    {subscription.serviceType.name}
                    <p className="text-xs text-[var(--muted)]">
                      {subscription.packageNameSnapshot ??
                        subscription.servicePackage?.name ??
                        'Unclassified'}
                    </p>
                  </td>
                  <td>
                    {subscription.sellingPrice} {subscription.currency}
                  </td>
                  <td>{customer.billingEntity.name}</td>
                  <td>
                    <span className="status-pill">{workspaceStatus(renewalCase.status)}</span>
                  </td>
                  <td>
                    <button type="button" className="inline-flex items-center gap-2 whitespace-nowrap text-sm"
                      title={renewalCase.reminderState?.explanation ?? 'Status unavailable. Open details.'}
                      onClick={() => { setPrepareOnOpen(false); setDetailCaseId(renewalCase.id); }}>
                      <span aria-hidden="true" className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: (REMINDER_STYLES[renewalCase.reminderState?.state ?? 'UNCERTAIN'] ?? REMINDER_STYLES.UNCERTAIN)!.color }} />
                      {(REMINDER_STYLES[renewalCase.reminderState?.state ?? 'UNCERTAIN'] ?? REMINDER_STYLES.UNCERTAIN)!.label}
                    </button>
                  </td>
                  <td className="space-x-2 whitespace-nowrap">
                    <button
                      className="link-button"
                      onClick={() => { setPrepareOnOpen(false); setDetailCaseId(renewalCase.id); }}
                      type="button"
                    >
                      View
                    </button>
                    {canHold && !historicalCycle && ['UPCOMING', 'REMINDER_CYCLE', 'AWAITING_CUSTOMER'].includes(renewalCase.status) && !renewalCase.clarificationPending && (
                      <button className="button-small" type="button" onClick={() => { setPrepareOnOpen(true); setDetailCaseId(renewalCase.id); }}>Prepare Reminder</button>
                    )}
                    {canHold && renewalCase.unreadReplyCount > 0 && (
                      <button className="button-small" type="button" onClick={() => { setPrepareOnOpen(false); setDetailCaseId(renewalCase.id); }}>{renewalCase.unreadReplyCount} unread {renewalCase.unreadReplyCount === 1 ? 'reply' : 'replies'}</button>
                    )}
                    {canHold && !activeHold && (
                      <button
                        className="link-button"
                        onClick={() => setHoldTarget(renewalCase.id)}
                        type="button"
                      >
                        Hold
                      </button>
                    )}
                    {canHold && activeHold && (
                      <button
                        className="link-button"
                        onClick={() => void releaseHold(renewalCase.id, activeHold.id)}
                        type="button"
                      >
                        Release
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {meta && <div className="pagination"><span>Page {meta.page} of {Math.max(meta.pageCount, 1)} · {meta.total} renewal cases</span><button type="button" disabled={page <= 1} onClick={() => setPage(current => current - 1)}>Previous</button><button type="button" disabled={page >= meta.pageCount} onClick={() => setPage(current => current + 1)}>Next</button></div>}
        {!cases.length && (
          <p className="py-8 text-center text-sm text-[var(--muted)]">
            {hasFilters
              ? 'No renewal cases match the selected filters.'
              : 'No subscriptions are currently within the active renewal window.'}
          </p>
        )}
      </section>

      <section className="panel mt-6">
        <button
          className="flex w-full items-center justify-between gap-3 text-left"
          onClick={() => setOutboxOpen((open) => !open)}
          type="button"
        >
          <h3 className="text-lg font-semibold">
            Communication outbox <span className="muted text-sm">({filteredOutbox.length})</span>
          </h3>
          <span className="button-small">{outboxOpen ? 'Hide' : 'Show'}</span>
        </button>
        {outboxOpen && (
          <>
            <p className="muted mt-2 text-xs">
              Secondary/debugging view — for a specific renewal, open its case above instead;
              communication history there is already grouped for you.
            </p>
            <div className="toolbar mt-3">
              <input
                aria-label="Search outbox"
                onChange={(event) => setOutboxSearch(event.target.value)}
                placeholder="Search recipient, subject, customer, subscription"
                value={outboxSearch}
              />
              <select
                aria-label="Outbox status"
                onChange={(event) => setOutboxStatus(event.target.value)}
                value={outboxStatus}
              >
                <option value="">All statuses</option>
                {['QUEUED', 'PROCESSING', 'DELIVERED', 'FAILED', 'CANCELLED'].map((value) => (
                  <option key={value} value={value}>{mailDispatchStatus(value)}</option>
                ))}
              </select>
            </div>
            <div className="table-wrap mt-4 overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Queued</th>
                    <th>Audience</th>
                    <th>Customer / service</th>
                    <th>Recipient</th>
                    <th>Milestone</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOutbox.map((message) => (
                    <tr key={message.id}>
                      <td>{new Date(message.queuedAt).toLocaleString()}</td>
                      <td>{message.audience}</td>
                      <td>
                        {customerDisplayName(message.customer)}
                        <br />
                        <span className="text-xs text-[var(--muted)]">
                          {message.subscription.name}
                        </span>
                      </td>
                      <td>{message.recipient}</td>
                      <td>{message.daysBeforeDue === 0 ? 'D0' : `D-${message.daysBeforeDue}`}</td>
                      <td>{mailDispatchStatus(message.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!filteredOutbox.length && (
                <p className="py-8 text-center text-sm text-[var(--muted)]">
                  No communication outbox entries match.
                </p>
              )}
            </div>
          </>
        )}
      </section>

      {detailCaseId && (
        <RenewalCaseDetail
          key={detailCaseId}
          caseId={detailCaseId}
          prepareOnOpen={prepareOnOpen}
          onChanged={() => void handleDetailChanged()}
          onClose={() => { setDetailCaseId(null); const url = new URL(window.location.href); url.searchParams.delete('case'); window.history.replaceState(null, '', url); }}
        />
      )}
    </>
  );
}
