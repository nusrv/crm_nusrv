'use client';

import { workspaceStatus, mailDispatchStatus } from '../../../lib/workspace-status';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useControlPanel } from '../../../components/app-shell';
import { PageHeading } from '../../../components/page-heading';
import { Notice } from '../../../components/notice';
import { OutboundEvidenceControls } from '../../../components/outbound-evidence-controls';
import { apiRequest } from '../../../lib/api';

type Lane = 'REVIEW_ONLY' | 'FOLLOW_UP' | 'UNCERTAIN_COMMUNICATION' | 'UNCERTAIN_REPLY';
type QueueItem = {
  subject?: string; reason?: string; folder?: string; sourceSha256?: string; bodyText?: string; uid?: string; uidValidity?: string;
  id: string; recipient: string; status: string; createdAt: string; lastAttemptAt?: string | null;
  subjectType?: string; subjectId?: string; attemptId?: string; originalMessageId?: string; revision?: number;
  resolutionReason?: string | null; resolvedById?: string | null; resolvedAt?: string | null;
  mailConfiguration?: { label: string }; _count?: { observations: number };
  observations?: { id: string; folder: string; enhancedStatus: string; createdAt: string }[];
  renewalCaseId?: string; threadId?: string; resendOfId?: string | null;
};
type Result = { enabled: boolean; items: QueueItem[]; hasMore: boolean };

export default function ActionQueuePage() {
  const { can } = useControlPanel();
  const admin = can('ADMIN');
  const [lane, setLane] = useState<Lane>('UNCERTAIN_COMMUNICATION');
  const [status, setStatus] = useState<'OPEN' | 'RESOLVED'>('OPEN');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<QueueItem | null>(null);
  const [reason, setReason] = useState('');
  const request = useRef(0);

  const load = useCallback(async () => {
    if (!admin) return;
    const generation = ++request.current;
    try {
      const data = await apiRequest<Result>('/mail/action-queue?' + new URLSearchParams({ lane, status, page: String(page) }));
      if (request.current === generation) { setResult(data); setError(''); }
    } catch (cause) {
      if (request.current === generation) { setResult(null); setError(cause instanceof Error ? cause.message : 'Unable to load action queue.'); }
    }
  }, [admin, lane, page, status]);

  useEffect(() => {
    let active = true;
    // Start the asynchronous read after effect setup; cancelled effects must not start a request.
    void Promise.resolve().then(() => { if (active) return load(); });
    return () => { active = false; request.current += 1; };
  }, [load]);

  async function removeItem(item: QueueItem) {
    if (busy || selection) return;
    const path = lane === 'FOLLOW_UP' || lane === 'REVIEW_ONLY'
      ? `/mail/action-queue/${lane}/${item.id}`
      : lane === 'UNCERTAIN_COMMUNICATION' && item.renewalCaseId
        ? `/renewal-cases/${item.renewalCaseId}/outbox/${item.id}`
        : lane === 'UNCERTAIN_REPLY' && item.threadId
          ? `/communication-threads/${item.threadId}/outbox/${item.id}` : null;
    if (!path) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(path, { method: 'DELETE' });
      setResult(current => current ? { ...current, items: current.items.filter(row => row.id !== item.id) } : current);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete queue item.');
    } finally { setBusy(false); }
  }

  async function closeTask() {
    if (!selection || !reason.trim() || selection.revision === undefined || busy) return;
    setBusy(true); setError('');
    try {
      await apiRequest('/mail/action-queue/resolve', { method: 'POST', body: JSON.stringify({
        taskId: selection.id, expectedRevision: selection.revision, reason: reason.trim(),
      }) });
      setSelection(null); setReason(''); await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to resolve task.'); }
    finally { setBusy(false); }
  }

  if (!admin) return <Notice message="ADMIN access required." />;
  return <>
    <PageHeading eyebrow="Communications" title="Action / Error Queue"
      description="Review recorded delivery evidence and uncertain SMTP attempts. Resolving a follow-up records your review only; it does not send email or change a renewal decision."
      actions={<Link className="button-secondary" href="/dashboard/communications">Communication Center</Link>} />
    <Notice message={error} />
    {result?.enabled === false ? <section className="panel">Action queue is currently disabled.</section> :
      <section className="panel">
        <div className="toolbar">
          <select aria-label="Message review type" disabled={busy || selection !== null} value={lane}
            onChange={e => { setResult(null); setLane(e.target.value as Lane); setPage(1); }}>
            <option value="FOLLOW_UP">Delivery failure follow-ups</option>
            <option value="REVIEW_ONLY">Unverified delivery reports</option>
            <option value="UNCERTAIN_COMMUNICATION">Renewal messages requiring review</option>
            <option value="UNCERTAIN_REPLY">Replies requiring review</option>
          </select>
          {lane === 'FOLLOW_UP' && <select aria-label="Task status" disabled={busy || selection !== null} value={status}
            onChange={e => { setResult(null); setStatus(e.target.value as 'OPEN' | 'RESOLVED'); setPage(1); }}>
            <option value="OPEN">Open</option><option value="RESOLVED">Resolved</option>
          </select>}
          <button type="button" className="button-secondary" disabled={busy || selection !== null} onClick={() => void load()}>Refresh</button>
        </div>
        {lane === 'REVIEW_ONLY' && <p className="muted mt-3">Untrusted evidence only. The report sender is not the original recipient. Review the original mailbox and recorded attempt if necessary; these reports do not prove delivery or failure.</p>}
        {lane !== 'FOLLOW_UP' && lane !== 'REVIEW_ONLY' && <p className="muted mt-3">An uncertain attempt is not proof of delivery or failure. Review its original communication before using the separate warned manual resend workflow.</p>}
        <div className="table-wrap mt-4"><table className="data-table">
          <thead><tr><th>{lane === 'REVIEW_ONLY' ? 'Report sender / recorded identity' : 'Recipient / recorded identity'}</th><th>Evidence / status</th><th>Action</th></tr></thead>
          <tbody>{result?.items.map(item => <tr key={item.id}>
            <td><strong>{item.recipient}</strong>{item.mailConfiguration?.label && <div className="muted text-xs">{item.mailConfiguration.label}</div>}
              {item.subject && <div>{item.subject}</div>}
              {item.reason && <div>{workspaceStatus(item.reason)}</div>}
              {item.bodyText !== undefined && <details><summary>Unverified report</summary><pre className="whitespace-pre-wrap break-all">{item.bodyText}</pre></details>}
              <details className="muted text-xs"><summary>Advanced</summary>
                {item.folder && <div>Folder: {item.folder} · UID {item.uidValidity}/{item.uid}</div>}
                {item.sourceSha256 && <div className="break-all">File checksum: {item.sourceSha256}</div>}
                {item.subjectId && <div>{item.subjectType}: {item.subjectId}</div>}
                {item.attemptId && <div>Attempt: {item.attemptId}</div>}
                {item.originalMessageId && <div className="break-all">{item.originalMessageId}</div>}
                <div>Record ID: {item.id}</div>
              </details>
            </td>
            <td>{lane === 'UNCERTAIN_COMMUNICATION' || lane === 'UNCERTAIN_REPLY' ? mailDispatchStatus(item.status, true) : workspaceStatus(item.status)}<div className="muted text-xs">{new Date(item.lastAttemptAt ?? item.createdAt).toLocaleString()}</div>
              {item._count && <div>{item._count.observations} observation(s)</div>}
              {item.observations?.map(o => <div className="muted text-xs" key={o.id}>{o.enhancedStatus} · {o.folder} · {new Date(o.createdAt).toLocaleString()}</div>)}
              {item.resolutionReason && <div>{item.resolutionReason}</div>}
              {item.resolvedAt && <div className="muted text-xs">Reviewed {new Date(item.resolvedAt).toLocaleString()}</div>}
              {item.resolvedById && <details className="muted text-xs"><summary>Reviewer details</summary>{item.resolvedById}</details>}
            </td>
            <td>{lane === 'FOLLOW_UP' && item.status === 'OPEN' ?
              <button type="button" disabled={busy || selection !== null} className="button-secondary" onClick={() => { setSelection(item); setReason(''); }}>Review / resolve</button> :
              item.threadId ? <Link href={'/dashboard/communications/' + item.threadId} className="table-link">Open thread</Link> :
              item.renewalCaseId ? <Link href={'/dashboard/renewals?case=' + item.renewalCaseId} className="table-link">Open renewal</Link> : '—'}
               {lane === 'UNCERTAIN_COMMUNICATION' && item.renewalCaseId && <OutboundEvidenceControls path={`/renewal-cases/${item.renewalCaseId}/outbox/${item.id}`} onChanged={() => void load()} />}
               {lane === 'UNCERTAIN_REPLY' && item.threadId && <OutboundEvidenceControls path={`/communication-threads/${item.threadId}/outbox/${item.id}`} onChanged={() => void load()} />}
               <button type="button" className="button-small danger" disabled={busy || selection !== null} onClick={() => void removeItem(item)}>Delete</button></td>
          </tr>)}</tbody>
        </table></div>
        {!result ? <p className="muted mt-4">{error ? 'Unable to load results.' : 'Loading…'}</p> : result.items.length === 0 && <p className="muted mt-4">No recorded items in this lane.</p>}
        <div className="toolbar mt-4">
          <button type="button" className="button-secondary" disabled={page === 1 || busy || selection !== null} onClick={() => { setResult(null); setPage(p => p - 1); }}>Previous</button>
          <span>Page {page}</span>
          <button type="button" className="button-secondary" disabled={!result?.hasMore || page >= 400 || busy || selection !== null} onClick={() => { setResult(null); setPage(p => p + 1); }}>Next</button>
        </div>
      </section>}
    {selection && <section className="panel mt-4">
      <h3 className="font-semibold">Resolve follow-up for {selection.recipient}</h3>
      <p className="muted mt-2">Confirm only after reviewing the recorded evidence. This does not resend any email.</p>
      <label className="block mt-3">Resolution reason<input className="w-full" maxLength={500} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} /></label>
      <div className="toolbar mt-3">
        <button type="button" className="button-primary" disabled={busy || !reason.trim()} onClick={() => void closeTask()}>{busy ? 'Saving…' : 'Resolve follow-up'}</button>
        <button type="button" className="button-secondary" disabled={busy} onClick={() => { setSelection(null); setReason(''); }}>Cancel</button>
      </div>
    </section>}
  </>;
}
