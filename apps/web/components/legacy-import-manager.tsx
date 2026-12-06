'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, type PageResult } from '../lib/api';
import { customerCombinedLabel } from '../lib/customer-name';
import { useControlPanel } from './app-shell';
import { CustomerCombobox } from './customer-combobox';
import type { CurrencyOption } from './currencies-manager';
import { Notice } from './notice';
import { PageHeading } from './page-heading';
import { workspaceStatus } from '../lib/workspace-status';

interface Batch {
  id: string;
  sourceFileName: string;
  sourceFileHash: string;
  status: string;
  totalRows: number;
  createdAt: string;
  summary?: Record<string, number>;
}
interface DuplicateCandidate {
  customerId: string;
  customerCode: string;
  nameEn: string | null;
  nameAr: string | null;
  reasons: string[];
  score: number;
}
interface ServiceType {
  id: string;
  name: string;
  active: boolean;
}
interface BillingEntity {
  id: string;
  name: string;
  active: boolean;
}
interface CustomerOption {
  id: string;
  customerCode: string;
  nameEn?: string | null;
  nameAr?: string | null;
  primaryEmail?: string | null;
}
interface PackageOption {
  id: string;
  serviceTypeId: string;
  code: string;
  name: string;
  kind: string;
  specifications: Record<string, unknown> | null;
}
interface CustomerDraft {
  nameEn?: string;
  nameAr?: string;
  contactName?: string;
  primaryEmail?: string;
  secondaryEmail?: string;
  phone?: string;
  address?: string;
  country?: string;
  taxNumber?: string;
  preferredLanguage?: string;
  billingEntityId?: string;
  notes?: string;
  contacts?: Array<{ ref?: string; role?: string; name?: string }>;
  // Canonical multi-channel import data. Not individually edited in this form yet, but must
  // survive being carried through the review form unchanged, or approval would silently lose
  // every phone/email beyond the first two scalar fields.
  emailChannels?: Array<{ email: string; role?: string; holderName?: string; primary?: boolean }>;
  phoneChannels?: Array<{
    phoneNumber: string;
    countryCallingCode?: string;
    phoneType?: string;
    country?: string;
    holderName?: string;
    primary?: boolean;
  }>;
  sourceSequence?: number;
  sourceLegacyReference?: string;
}
interface SubscriptionDraft {
  serviceTypeId?: string;
  servicePackageId?: string;
  name?: string;
  description?: string;
  startDate?: string | null;
  renewalDate?: string | null;
  billingFrequency?: string;
  renewalIntervalMonths?: number | null;
  contractTermMonths?: number | null;
  supplierCost?: string;
  sellingPrice?: string;
  currency?: string;
  providerAutoRenews?: boolean;
  graceHours?: number;
  status?: string;
  sourceRegistration?: string;
  packageNameSnapshot?: string;
  packageSpecificationsSnapshot?: Record<string, unknown>;
  customPackage?: boolean;
  classificationStatus?: string;
  classificationEvidence?: Record<string, unknown>;
  priceOverrideReason?: string;
  identifiers?: Array<{ type: string; value: string; label?: string }>;
  notes?: string;
}
interface ImportRow {
  id: string;
  sheetName: string;
  sourceRowNumber: number;
  sourceReference: string;
  rawPreview: Record<string, unknown>;
  mappedCustomer: CustomerDraft | null;
  mappedSubscriptions: SubscriptionDraft[] | null;
  duplicateCandidates: DuplicateCandidate[];
  validationIssues: string[];
  status: string;
  validationStatus: string;
  customerResolution: string | null;
  candidateCustomerId: string | null;
  manualReviewReason: string | null;
  approvedCustomer?: { customerCode: string; nameEn: string | null; nameAr: string | null } | null;
  subscriptionLinks: Array<{ subscription: { subscriptionCode: string; name: string } }>;
}

const emptySubscription = (): SubscriptionDraft => ({
  startDate: '',
  renewalDate: '',
  billingFrequency: 'ANNUAL',
  renewalIntervalMonths: 12,
  contractTermMonths: 12,
  sellingPrice: '',
  currency: 'JOD',
  providerAutoRenews: true,
  graceHours: 24,
  status: 'ACTIVE',
  sourceRegistration: '',
  packageNameSnapshot: '',
  customPackage: false,
  classificationStatus: 'MANUAL_REVIEW',
  classificationEvidence: {},
  identifiers: [],
});

export function LegacyImportManager() {
  const { can } = useControlPanel();
  const canReview = can('ADMIN', 'SALES_DEVELOPMENT');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<Batch | null>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [editing, setEditing] = useState<ImportRow | null>(null);
  const [customer, setCustomer] = useState<CustomerDraft>({});
  const [subscriptions, setSubscriptions] = useState<SubscriptionDraft[]>([]);
  const [resolution, setResolution] = useState('CREATE_NEW');
  const [candidateCustomerId, setCandidateCustomerId] = useState('');
  const [candidateCustomerLabel, setCandidateCustomerLabel] = useState('');
  const [customerSearchLoading, setCustomerSearchLoading] = useState(false);
  const [types, setTypes] = useState<ServiceType[]>([]);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [entities, setEntities] = useState<BillingEntity[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [currencies, setCurrencies] = useState<CurrencyOption[]>([]);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('REQUIRES_MANUAL_REVIEW');
  const [pendingBatchId, setPendingBatchId] = useState('');
  const [deleting, setDeleting] = useState(false);
  const deletionLock = useRef(false);

  const loadBatches = useCallback(async () => {
    const result = await apiRequest<PageResult<Batch>>('/legacy-import/batches?pageSize=50');
    setBatches(result.data);
  }, []);
  const openBatch = useCallback(
    async (batch: Batch, rowStatus = status) => {
      const [detail, result] = await Promise.all([
        apiRequest<Batch>(`/legacy-import/batches/${batch.id}`),
        apiRequest<PageResult<ImportRow>>(
          `/legacy-import/batches/${batch.id}/rows?pageSize=300${rowStatus ? `&status=${rowStatus}` : ''}`,
        ),
      ]);
      setSelectedBatch(detail);
      setRows(result.data);
      setEditing(null);
      const params = new URLSearchParams(window.location.search);
      params.set('batchId', batch.id);
      window.history.replaceState(null, '', `?${params.toString()}`);
    },
    [status],
  );

  useEffect(() => {
    setPendingBatchId(new URLSearchParams(window.location.search).get('batchId') ?? '');
  }, []);

  useEffect(() => {
    void Promise.all([
      loadBatches(),
      apiRequest<ServiceType[]>('/service-types').then(setTypes),
      apiRequest<PackageOption[]>('/service-packages?active=true').then(setPackages),
      apiRequest<BillingEntity[]>('/billing-entities').then(setEntities),
      apiRequest<PageResult<CustomerOption>>('/customers?pageSize=500').then((value) =>
        setCustomers(value.data),
      ),
      apiRequest<CurrencyOption[]>('/currencies?active=true').then(setCurrencies),
    ]).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Load failed.'));
  }, [loadBatches]);

  useEffect(() => {
    if (!pendingBatchId) return;
    const target = batches.find((batch) => batch.id === pendingBatchId);
    if (!target) return;
    setPendingBatchId('');
    void openBatch(target).catch((cause: unknown) =>
      setError(cause instanceof Error ? cause.message : 'Load failed.'),
    );
  }, [pendingBatchId, batches, openBatch]);

  // Debounced server-side search for the "existing customer" combobox, since the customer count
  // can exceed the initial 500-row page (e.g. after a large canonical import).
  useEffect(() => {
    if (resolution !== 'ATTACH_EXISTING') return;
    setCustomerSearchLoading(true);
    const handle = setTimeout(() => {
      const params = new URLSearchParams({ pageSize: '50' });
      if (customerSearch.trim()) params.set('search', customerSearch.trim());
      void apiRequest<PageResult<CustomerOption>>(`/customers?${params.toString()}`)
        .then((value) => setCustomers(value.data))
        .catch((cause: unknown) =>
          setError(cause instanceof Error ? cause.message : 'Customer search failed.'),
        )
        .finally(() => setCustomerSearchLoading(false));
    }, 300);
    return () => clearTimeout(handle);
  }, [customerSearch, resolution]);

  function inspect(row: ImportRow) {
    setEditing(row);
    setCustomer(row.mappedCustomer ?? {});
    setSubscriptions(
      row.mappedSubscriptions?.length ? row.mappedSubscriptions : [emptySubscription()],
    );
    setResolution(row.customerResolution ?? 'CREATE_NEW');
    setCandidateCustomerId(row.candidateCustomerId ?? '');
    const candidate = row.duplicateCandidates.find(
      (item) => item.customerId === row.candidateCustomerId,
    );
    setCandidateCustomerLabel(
      candidate ? `${candidate.customerCode} · ${customerCombinedLabel(candidate)}` : '',
    );
    setCustomerSearch('');
  }

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const result = await apiRequest<{ batch: Batch; reused: boolean; refreshedRows?: number }>(
        '/legacy-import/batches',
        {
          method: 'POST',
          body: new FormData(event.currentTarget),
        },
      );
      setMessage(
        result.reused
          ? `Workbook already imported. ${result.refreshedRows ?? 0} pending rows updated.`
          : 'Workbook ready for review. Check for duplicate customers and subscriptions before approval.',
      );
      await loadBatches();
      await openBatch(result.batch, '');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import failed.');
    }
  }

  async function deleteBatch(batch: Batch) {
    if (!can('ADMIN') || deletionLock.current) return;
    deletionLock.current = true;
    setDeleting(true);
    setError('');
    setMessage('');
    try {
      const result = await apiRequest<{ deletedRows: number }>(
        `/legacy-import/batches/${batch.id}`, { method: 'DELETE' },
      );
      setSelectedBatch(null);
      setPendingBatchId('');
      setRows([]);
      setEditing(null);
      const params = new URLSearchParams(window.location.search);
      params.delete('batchId');
      window.history.replaceState(null, '', window.location.pathname + (params.size ? '?' + params.toString() : ''));
      setMessage(`Import batch deleted (${result.deletedRows} rows). Existing customers and subscriptions are unchanged.`);
      await loadBatches().catch(() => setError('Batch deleted, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import batch deletion failed.');
    } finally {
      deletionLock.current = false;
      setDeleting(false);
    }
  }

  async function deleteRow(row: ImportRow) {
    if (!can('ADMIN') || deletionLock.current || !selectedBatch) return;
    deletionLock.current = true;
    setDeleting(true);
    setError('');
    setMessage('');
    try {
      await apiRequest(`/legacy-import/rows/${row.id}`, { method: 'DELETE' });
      setRows(current => current.filter(item => item.id !== row.id));
      if (editing?.id === row.id) setEditing(null);
      setMessage('Import row deleted. Existing customers and subscriptions are unchanged.');
      await Promise.all([openBatch(selectedBatch, status), loadBatches()]).catch(() => setError('Row deleted, but the list could not be refreshed.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import row deletion failed.');
    } finally {
      deletionLock.current = false;
      setDeleting(false);
    }
  }

  async function review(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    if (resolution === 'ATTACH_EXISTING' && !candidateCustomerId) {
      setError('Select an existing customer from the list before validating.');
      return;
    }
    const form = new FormData(event.currentTarget);
    try {
      await apiRequest(`/legacy-import/rows/${editing.id}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          customerResolution: resolution,
          candidateCustomerId: resolution === 'ATTACH_EXISTING' ? candidateCustomerId : undefined,
          customer: resolution === 'ATTACH_EXISTING' ? undefined : customer,
          subscriptions,
          resolutionNotes: String(form.get('resolutionNotes') ?? '').trim() || undefined,
        }),
      });
      setEditing((prev) => (prev ? { ...prev, status: 'READY_FOR_APPROVAL' } : null));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Review failed.');
    }
  }

  async function approve(row: ImportRow) {
    if (!window.confirm(`Approve ${row.sourceReference} into live records?`)) return;
    try {
      await apiRequest(`/legacy-import/rows/${row.id}/approve`, { method: 'POST' });
      setMessage('Import row approved.');
      setEditing(null);
      if (selectedBatch) await openBatch(selectedBatch, status);
      await loadBatches();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Approval failed.');
    }
  }

  function patchSubscription(index: number, patch: Partial<SubscriptionDraft>) {
    setSubscriptions((current) =>
      current.map((item, itemIndex) => (itemIndex === index ? { ...item, ...patch } : item)),
    );
  }
  function selectPackage(index: number, packageId: string) {
    const selected = packages.find((item) => item.id === packageId);
    patchSubscription(
      index,
      selected
        ? {
            servicePackageId: selected.id,
            serviceTypeId: selected.serviceTypeId,
            name: selected.name,
            packageNameSnapshot: selected.name,
            packageSpecificationsSnapshot: selected.specifications ?? {},
            customPackage: selected.kind === 'CUSTOM_TEMPLATE',
            classificationStatus:
              selected.kind === 'CUSTOM_TEMPLATE' ? 'CUSTOM' : 'MATCHED_OFFICIAL',
            classificationEvidence: {
              ...(subscriptions[index]?.classificationEvidence ?? {}),
              humanSelectedPackageCode: selected.code,
            },
          }
        : { servicePackageId: undefined, classificationStatus: 'MANUAL_REVIEW' },
    );
  }

  return (
    <>
      <PageHeading
        title="Legacy Excel import"
        description="Source rows are staged intact. Package, date, price, contact, duplicate, split, and merge decisions are explicit and audited."
      />
      {!editing && (
        <>
          <Notice message={error} />
          <Notice message={message} tone="success" />
        </>
      )}
      {can('ADMIN') && (
        <form
          className="panel mb-6 flex flex-wrap items-end gap-4"
          onSubmit={(event) => void upload(event)}
        >
          <label className="field min-w-[280px]">
            <span>Untouched legacy workbook (.xls/.xlsx, max 10 MB)</span>
            <input accept=".xls,.xlsx" name="file" required type="file" />
          </label>
          <button className="button-primary" type="submit">
            Stage workbook
          </button>
        </form>
      )}
      <section className="panel mb-6 min-w-0">
        <h3 className="font-semibold">Import batches</h3>
        <div className="mt-4 flex flex-wrap gap-3">
          {batches.map((batch) => (
            <button
              className={`batch-card ${selectedBatch?.id === batch.id ? 'batch-card-active' : ''}`}
              key={batch.id}
              onClick={() => void openBatch(batch)}
              type="button"
            >
              <strong>{batch.sourceFileName}</strong>
              <span>
                {workspaceStatus(batch.status)} · {batch.totalRows} rows
              </span>
              <span>{new Date(batch.createdAt).toLocaleString()}</span>
            </button>
          ))}
          {!batches.length && <p className="muted text-sm">No workbooks staged yet.</p>}
        </div>
      </section>
      <div className="min-w-0">
        {selectedBatch ? (
            <>
              <section className="panel">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{selectedBatch.sourceFileName}</h3>
                    <details className="muted mt-1 text-xs"><summary>Advanced</summary><p className="break-all">File checksum: {selectedBatch.sourceFileHash}</p></details>
                  </div>
                  <span className="status-pill">{workspaceStatus(selectedBatch.status)}</span>
                  {can('ADMIN') && (
                    <button
                      className='button-small danger'
                      disabled={deleting}
                      onClick={() => void deleteBatch(selectedBatch)}
                      type='button'
                    >
                      Delete batch
                    </button>
                  )}
                </div>
                {selectedBatch.summary && (
                  <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                    {Object.entries(selectedBatch.summary).map(([label, value]) => (
                      <div className="rounded-lg bg-[var(--surface)] p-3" key={label}>
                        <strong className="block text-xl">{value}</strong>
                        <span className="muted text-xs">{humanize(label)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
              <section className="panel mt-6">
                <div className="toolbar">
                  <h3 className="font-semibold">Staged rows</h3>
                  <select
                    aria-label="Row status"
                    onChange={(event) => {
                      setStatus(event.target.value);
                      void openBatch(selectedBatch, event.target.value);
                    }}
                    value={status}
                  >
                    <option value="">All statuses</option>
                    <option>REQUIRES_MANUAL_REVIEW</option>
                    <option>READY_FOR_APPROVAL</option>
                    <option>APPROVED</option>
                    <option>FAILED</option>
                    <option>SKIPPED</option>
                  </select>
                </div>
                <div className="table-wrap mt-4">
                  <table>
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Candidate</th>
                        <th>Start → renewal</th>
                        <th>Price</th>
                        <th>Package status</th>
                        <th>Duplicates</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const primarySubscription = row.mappedSubscriptions?.[0];
                        const extraSubscriptions = (row.mappedSubscriptions?.length ?? 0) - 1;
                        return (
                        <tr key={row.id}>
                          <td>
                            {row.sheetName}!{row.sourceRowNumber}
                          </td>
                          <td>
                            {(row.mappedCustomer && customerCombinedLabel(row.mappedCustomer)) ||
                              'Unmapped'}
                          </td>
                          <td>
                            {primarySubscription?.startDate?.slice(0, 10) ?? '—'} →{' '}
                            {primarySubscription?.renewalDate?.slice(0, 10) ?? '—'}
                            {extraSubscriptions > 0 && (
                              <>
                                <br />
                                <span className="muted text-xs">+{extraSubscriptions} more</span>
                              </>
                            )}
                          </td>
                          <td>
                            {primarySubscription?.sellingPrice ?? '—'}{' '}
                            {primarySubscription?.currency ?? ''}
                          </td>
                          <td>
                            {workspaceStatus(primarySubscription?.classificationStatus ?? 'UNCLASSIFIED')}
                          </td>
                          <td>{row.duplicateCandidates.length}</td>
                          <td>{workspaceStatus(row.status)}</td>
                          <td>
                            <button
                              className="button-small"
                              onClick={() => inspect(row)}
                              type="button"
                            >
                              Inspect
                            </button>
                            {can('ADMIN') && <button className="button-small danger ml-2" disabled={deleting} type="button" onClick={() => void deleteRow(row)}>Delete</button>}
                            {can('ADMIN') && row.status === 'READY_FOR_APPROVAL' && (
                              <button
                                className="button-small ml-2"
                                onClick={() => void approve(row)}
                                type="button"
                              >
                                Approve
                              </button>
                            )}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : (
            <section className="panel">
              <p className="muted text-sm">Select an import batch.</p>
            </section>
          )}
      </div>
      {editing && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 50, overflowY: 'auto', background: 'rgba(0,0,0,0.6)' }}
          onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}
        >
          <div style={{ display: 'flex', minHeight: '100%', alignItems: 'flex-start', justifyContent: 'center', padding: '2.5rem 1rem' }}>
          <section className="panel" style={{ width: '100%', maxWidth: '64rem' }}>
          <div className="flex justify-between gap-4">
            <div>
              <h3 className="text-lg font-semibold">Review {editing.sourceReference}</h3>
              <p className="muted mt-1 text-sm">
                Redacted preview is shown; encrypted raw values remain unchanged and traceable.
              </p>
            </div>
            <button className="button-secondary" onClick={() => setEditing(null)} type="button">
              Close
            </button>
          </div>
          <Notice message={error} />
          <Notice message={message} tone="success" />
          <div className="mt-5 grid gap-6 xl:grid-cols-2">
            <div>
              <h4 className="font-medium">Raw source evidence</h4>
              <dl className="raw-grid mt-3">
                {Object.entries(editing.rawPreview).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{String(value ?? '')}</dd>
                  </div>
                ))}
              </dl>
              {!!editing.validationIssues.length && (
                <div className="notice notice-error mt-4">
                  <strong>Human decisions required</strong>
                  <ul className="mt-2 list-disc pl-5">
                    {editing.validationIssues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </div>
              )}
              {!!editing.duplicateCandidates.length && (
                <div className="notice mt-4">
                  <strong>Duplicate suggestions — no automatic merge</strong>
                  {editing.duplicateCandidates.map((item) => (
                    <p className="mt-2 text-sm" key={item.customerId}>
                      {item.customerCode} · {customerCombinedLabel(item)}
                      <br />
                      {item.reasons.join(', ')}
                    </p>
                  ))}
                </div>
              )}
            </div>
            <div>
              {editing.status === 'READY_FOR_APPROVAL' && can('ADMIN') ? (
                <div className="notice">
                  <strong>Validated — ready for approval</strong>
                  <p className="mt-2 text-sm">All decisions recorded. Approve to create live customer and subscription records.</p>
                  <button
                    className="button-primary mt-4"
                    onClick={() => void approve(editing)}
                    type="button"
                  >
                    Approve into live records
                  </button>
                </div>
              ) : canReview && editing.status !== 'APPROVED' ? (
                <form className="space-y-5" onSubmit={(event) => void review(event)}>
                  <fieldset className="space-y-3 rounded-lg border border-[var(--line)] p-4">
                    <legend className="px-2 font-medium">Customer resolution</legend>
                    <label className="field">
                      <span>Decision</span>
                      <select
                        onChange={(event) => setResolution(event.target.value)}
                        value={resolution}
                      >
                        <option value="CREATE_NEW">Create new customer</option>
                        <option value="NOT_DUPLICATE">
                          Create new — reject duplicate suggestions
                        </option>
                        <option value="ATTACH_EXISTING">Attach existing customer</option>
                      </select>
                    </label>
                    {resolution === 'ATTACH_EXISTING' ? (
                      <CustomerCombobox
                        loading={customerSearchLoading}
                        onSearchChange={setCustomerSearch}
                        onSelect={(id, label) => {
                          setCandidateCustomerId(id);
                          setCandidateCustomerLabel(label);
                        }}
                        options={customers}
                        required
                        searchValue={customerSearch}
                        selectedLabel={candidateCustomerLabel}
                        value={candidateCustomerId}
                      />
                    ) : (
                      <>
                        <Text
                          label="Customer Name (English)"
                          value={customer.nameEn}
                          onChange={(value) => setCustomer({ ...customer, nameEn: value })}
                        />
                        <Text
                          label="Customer Name (Arabic)"
                          value={customer.nameAr}
                          onChange={(value) => setCustomer({ ...customer, nameAr: value })}
                        />
                        <p className="muted field-wide text-xs">
                          At least one of English or Arabic name is required.
                        </p>
                        <Text
                          label="Contact name"
                          value={customer.contactName}
                          onChange={(value) => setCustomer({ ...customer, contactName: value })}
                        />
                        <Text
                          label="Primary email"
                          required
                          type="email"
                          value={customer.primaryEmail}
                          onChange={(value) => setCustomer({ ...customer, primaryEmail: value })}
                        />
                        <Text
                          label="Secondary email"
                          type="email"
                          value={customer.secondaryEmail}
                          onChange={(value) => setCustomer({ ...customer, secondaryEmail: value })}
                        />
                        <Text
                          label="Phone"
                          value={customer.phone}
                          onChange={(value) => setCustomer({ ...customer, phone: value })}
                        />
                        {(!!customer.emailChannels?.length || !!customer.phoneChannels?.length) && (
                          <div className="field-wide notice">
                            <strong>
                              Canonical contact channels ({customer.emailChannels?.length ?? 0} email
                              {(customer.emailChannels?.length ?? 0) === 1 ? '' : 's'},{' '}
                              {customer.phoneChannels?.length ?? 0} phone
                              {(customer.phoneChannels?.length ?? 0) === 1 ? '' : 's'})
                            </strong>
                            <p className="muted mt-1 text-sm">
                              Carried through unchanged on approval; edit individual channels from
                              the customer&apos;s contact-methods panel afterward if needed.
                            </p>
                            <ul className="mt-2 list-disc pl-5 text-sm">
                              {customer.emailChannels?.map((email, index) => (
                                <li key={`email-${String(index)}`}>
                                  {email.email}
                                  {email.primary ? ' · Primary' : ''}
                                  {email.holderName ? ` · ${email.holderName}` : ''}
                                </li>
                              ))}
                              {customer.phoneChannels?.map((phone, index) => (
                                <li key={`phone-${String(index)}`}>
                                  {phone.phoneNumber} · {phone.phoneType ?? 'PHONE'}
                                  {phone.primary ? ' · Primary' : ''}
                                  {phone.holderName ? ` · ${phone.holderName}` : ''}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        <Text
                          label="Address"
                          value={customer.address}
                          onChange={(value) => setCustomer({ ...customer, address: value })}
                        />
                        <label className="field">
                          <span>Billing Entity</span>
                          <select
                            onChange={(event) =>
                              setCustomer({ ...customer, billingEntityId: event.target.value })
                            }
                            required
                            value={customer.billingEntityId ?? ''}
                          >
                            <option value="">Select…</option>
                            {entities
                              .filter((item) => item.active)
                              .map((item) => (
                                <option key={item.id} value={item.id}>
                                  {item.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      </>
                    )}
                  </fieldset>
                  {subscriptions.map((subscription, index) => (
                    <fieldset
                      className="space-y-3 rounded-lg border border-[var(--line)] p-4"
                      key={index}
                    >
                      <legend className="px-2 font-medium">Subscription {index + 1}</legend>
                      <label className="field">
                        <span>Service Type</span>
                        <select
                          onChange={(event) =>
                            patchSubscription(index, {
                              serviceTypeId: event.target.value,
                              servicePackageId: undefined,
                              classificationStatus: 'MANUAL_REVIEW',
                            })
                          }
                          required
                          value={subscription.serviceTypeId ?? ''}
                        >
                          <option value="">Select…</option>
                          {types
                            .filter((item) => item.active)
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="field">
                        <span>Package decision</span>
                        <select
                          onChange={(event) => selectPackage(index, event.target.value)}
                          required
                          value={subscription.servicePackageId ?? ''}
                        >
                          <option value="">Human selection required…</option>
                          {packages
                            .filter(
                              (item) =>
                                !subscription.serviceTypeId ||
                                item.serviceTypeId === subscription.serviceTypeId,
                            )
                            .map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} · {item.kind}
                              </option>
                            ))}
                        </select>
                      </label>
                      <Text
                        label="Package details"
                        required
                        value={subscription.packageNameSnapshot}
                        onChange={(value) =>
                          patchSubscription(index, { packageNameSnapshot: value, name: value })
                        }
                      />
                      <Text
                        label="Source registration (preserved)"
                        required
                        value={subscription.sourceRegistration}
                        onChange={(value) =>
                          patchSubscription(index, { sourceRegistration: value })
                        }
                      />
                      <Text
                        label="Start date (confirmed)"
                        required
                        type="date"
                        value={subscription.startDate ?? ''}
                        onChange={(value) => patchSubscription(index, { startDate: value })}
                      />
                      <Text
                        label="Renewal date (confirmed)"
                        required
                        type="date"
                        value={subscription.renewalDate ?? ''}
                        onChange={(value) => patchSubscription(index, { renewalDate: value })}
                      />
                      <label className="field">
                        <span>Renewal interval</span>
                        <select
                          onChange={(event) =>
                            patchSubscription(index, {
                              renewalIntervalMonths: Number(event.target.value),
                              contractTermMonths: Number(event.target.value),
                              billingFrequency: frequency(Number(event.target.value)),
                            })
                          }
                          value={String(subscription.renewalIntervalMonths ?? 12)}
                        >
                          <option value="12">12 months</option>
                          <option value="24">24 months</option>
                          <option value="36">36 months</option>
                          <option value="60">60 months</option>
                          {subscription.renewalIntervalMonths &&
                            ![12, 24, 36, 60].includes(subscription.renewalIntervalMonths) && (
                              <option value={subscription.renewalIntervalMonths}>
                                Custom: {subscription.renewalIntervalMonths} months
                              </option>
                            )}
                        </select>
                      </label>
                      <Text
                        label="Custom interval months (1–120)"
                        type="number"
                        value={String(subscription.renewalIntervalMonths ?? '')}
                        onChange={(value) =>
                          patchSubscription(index, {
                            renewalIntervalMonths: Number(value),
                            billingFrequency: frequency(Number(value)),
                          })
                        }
                      />
                      <Text
                        label="Selling price (actual)"
                        required
                        type="number"
                        value={subscription.sellingPrice}
                        onChange={(value) => patchSubscription(index, { sellingPrice: value })}
                      />
                      <label className="field">
                        <span>Currency</span>
                        <select
                          onChange={(event) =>
                            patchSubscription(index, { currency: event.target.value })
                          }
                          required
                          value={subscription.currency ?? ''}
                        >
                          <option value="">Select…</option>
                          {subscription.currency &&
                            !currencies.some((currency) => currency.code === subscription.currency) && (
                              <option value={subscription.currency}>
                                {subscription.currency} (not yet active — add a rate in
                                Currencies/Rates)
                              </option>
                            )}
                          {currencies.map((currency) => (
                            <option key={currency.code} value={currency.code}>
                              {currency.code} — {currency.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Text
                        label="Negotiated price reason"
                        value={subscription.priceOverrideReason}
                        onChange={(value) =>
                          patchSubscription(index, { priceOverrideReason: value })
                        }
                      />
                      <label className="field">
                        <span>Domains / identifiers (one per line)</span>
                        <textarea
                          onChange={(event) =>
                            patchSubscription(index, {
                              identifiers: event.target.value
                                .split(/\r?\n/)
                                .map((value) => value.trim())
                                .filter(Boolean)
                                .map((value) => ({ type: 'DOMAIN', value })),
                            })
                          }
                          rows={3}
                          value={(subscription.identifiers ?? [])
                            .map((item) => item.value)
                            .join('\n')}
                        />
                      </label>
                      {subscriptions.length > 1 && (
                        <button
                          className="button-small danger"
                          onClick={() =>
                            setSubscriptions((current) =>
                              current.filter((_, itemIndex) => itemIndex !== index),
                            )
                          }
                          type="button"
                        >
                          Remove this explicitly split subscription
                        </button>
                      )}
                    </fieldset>
                  ))}
                  <button
                    className="button-secondary"
                    onClick={() => setSubscriptions((current) => [...current, emptySubscription()])}
                    type="button"
                  >
                    Add another subscription (explicit split)
                  </button>
                  <label className="field">
                    <span>Resolution notes / human rationale (optional)</span>
                    <textarea name="resolutionNotes" rows={3} />
                  </label>
                  <button className="button-primary" type="submit">
                    Validate structured review
                  </button>
                </form>
              ) : (
                <div className="notice">
                  <strong>{editing.status}</strong>
                  <p className="mt-2 text-sm">
                    {editing.approvedCustomer
                      ? `${editing.approvedCustomer.customerCode} · ${customerCombinedLabel(editing.approvedCustomer)}`
                      : 'Read-only for your role or row status.'}
                  </p>
                  {editing.subscriptionLinks.map((link) => (
                    <p className="mt-1 text-sm" key={link.subscription.subscriptionCode}>
                      {link.subscription.subscriptionCode} · {link.subscription.name}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
          </div>
        </div>
      )}
    </>
  );
}

function Text({
  label,
  value,
  onChange,
  required,
  type = 'text',
}: {
  label: string;
  value?: string;
  onChange: (value: string) => void;
  required?: boolean;
  type?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        onChange={(event) => onChange(event.target.value)}
        required={required}
        type={type}
        value={value ?? ''}
      />
    </label>
  );
}
function humanize(value: string) {
  return value.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
}
function frequency(months: number) {
  return months === 1
    ? 'MONTHLY'
    : months === 3
      ? 'QUARTERLY'
      : months === 6
        ? 'SEMI_ANNUAL'
        : months === 12
          ? 'ANNUAL'
          : months === 24
            ? 'BIENNIAL'
            : 'CUSTOM';
}
