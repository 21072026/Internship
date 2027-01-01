'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { LifeBuoy, UserPlus } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SupportAttachmentList } from '@/components/SupportAttachmentList';
import {
  MessageComposer,
  PendingAttachmentList,
  type PendingMessageAttachment,
} from '@/components/MessageThread';
import {
  SUPPORT_ATTACHMENT_ACCEPT,
  SUPPORT_ATTACHMENT_MAX_COUNT,
  type SupportAttachmentMeta,
  validateSupportFile,
} from '@/lib/supportAttachments';
import { useCannedReplies, withCannedText } from '@/components/CannedReplies';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { SupportTabs } from '@/components/SupportTabs';
import { RecordChip } from '@/components/affiliate/RecordChip';
import type { RecordSummary } from '@/lib/affiliateRecordRefRule';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { NoMatches } from '@/components/ui/NoMatches';
import { useListState } from '@/lib/useListState';
import { knownValue } from '@/lib/listUrlState';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { recordChanged } from '@/lib/recordChange';

type Status = 'OPEN' | 'IN_PROGRESS' | 'CLOSED';

interface Msg { id: string; body: string; createdAt: string; senderId: string; readAt?: string | null; sender: { fullName: string; role: string }; attachments: SupportAttachmentMeta[]; record?: RecordSummary | null }
interface Ticket {
  id: string;
  status: Status;
  subject?: string | null;
  createdAt: string;
  updatedAt: string;
  requester: { id: string; fullName: string; email: string; role: string };
  assignedAdmin?: { id: string; fullName: string } | null;
  messages: Msg[];
}

const STATUS_VARIANT: Record<Status, 'info' | 'warning' | 'default'> = {
  OPEN: 'info', IN_PROGRESS: 'warning', CLOSED: 'default',
};

// Admin support queue (#594): every ticket across the platform, filterable by
// status, with inline reply, status transitions and take-assignment.
export default function AdminSupportPage() {
  const t = useT();
  const s = t.support;
  const a = t.adminSupport;
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [me, setMe] = useState('');
  // In the address (docs/lists.md), so a reload and Back keep the queue.
  const { values, set } = useListState({ status: '', owner: '', search: '', ticket: '' });
  const filter = knownValue(values.status, ['', 'OPEN', 'IN_PROGRESS', 'CLOSED'] as const, '');
  const owner = knownValue(values.owner, ['', 'me', 'none'] as const, '');
  const search = values.search.trim();
  const filtered = filter !== '' || owner !== '' || search !== '';
  // The open ticket: a notice about one leads here with it opened.
  const openId = values.ticket;
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [attachments, setAttachments] = useState<PendingMessageAttachment[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const [limit, setLimit] = useState(100);
  const [hasMore, setHasMore] = useState(false);

  const replyRef = useRef<HTMLTextAreaElement>(null);
  // The pool of /admin/message-templates, as beside every message thread.
  const canned = useCannedReplies((text) => {
    setReply(withCannedText(reply, text));
    replyRef.current?.focus();
  });

  // Read by the load, not a reason for one: opening a row fetches nothing.
  const openRef = useRef(openId);
  useEffect(() => { openRef.current = openId; }, [openId]);
  const beginRequest = useLatestRequest();
  const load = useCallback(() => {
    const isLatest = beginRequest();
    const qs = new URLSearchParams({ limit: String(limit) });
    if (filter) qs.set('status', filter);
    if (owner) qs.set('owner', owner);
    if (search) qs.set('search', search);
    if (openRef.current) qs.set('ticket', openRef.current);
    return fetch(`/api/admin/support?${qs}`)
      .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((d) => {
        if (!isLatest()) return;
        setTickets(d.tickets ?? []); setHasMore(Boolean(d.hasMore)); setMe(d.me ?? ''); setFailed(false);
      })
      .catch(() => { if (isLatest()) setFailed(true); });
  }, [filter, owner, search, limit, beginRequest]);

  // A typed search waits for a pause, everything else loads at once.
  useEffect(() => {
    if (!search) { void load(); return; }
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load, search]);

  // WCAG 4.1.3 (#2864): the new result count is spoken while a filter is active.
  useFilterAnnouncement(tickets && filtered ? resultCountMessage(t.a11y, tickets.length) : null);

  const statusLabel: Record<Status, string> = {
    OPEN: s.statusOpen, IN_PROGRESS: s.statusInProgress, CLOSED: s.statusClosed,
  };

  const sendReply = async (ticketId: string) => {
    const body = reply.trim();
    if (!body && attachments.length === 0) return;
    setBusy(true);
    setErr('');
    try {
      const form = new FormData();
      form.append('ticketId', ticketId);
      form.append('body', body);
      // One altText per file, same order — the route pairs them (#3407).
      attachments.forEach(({ file, alt }) => {
        form.append('files', file);
        form.append('altText', alt ?? '');
      });
      const res = await fetch('/api/admin/support', { method: 'POST', body: form });
      if (res.ok) {
        setReply('');
        attachments.forEach(({ url }) => URL.revokeObjectURL(url));
        setAttachments([]);
        if (fileRef.current) fileRef.current.value = '';
        await load();
        recordChanged();
      } else {
        setErr(adminFailure(res, await res.json().catch(() => null), t));
      }
    } catch {
      setErr(t.common.error);
    } finally {
      setBusy(false);
    }
  };

  const addFiles = async (selected: File[]) => {
    if (!selected.length) return;
    setErr('');
    const next = [...attachments];
    for (const file of Array.from(selected)) {
      const duplicate = next.some(({ file: current }) =>
        current.name === file.name && current.size === file.size &&
        current.type === file.type && current.lastModified === file.lastModified
      );
      if (duplicate) {
        setErr(s.attachmentDuplicate.replace('{name}', file.name));
        continue;
      }
      if (next.length >= SUPPORT_ATTACHMENT_MAX_COUNT) {
        setErr(s.attachmentTooMany.replace('{count}', String(SUPPORT_ATTACHMENT_MAX_COUNT)));
        break;
      }
      const validation = await validateSupportFile(file);
      if (validation) {
        const label = {
          unsupported: s.attachmentUnsupported,
          tooLarge: s.attachmentTooLarge,
          unreadable: s.attachmentUnreadable,
        }[validation];
        setErr(label.replace('{name}', file.name));
        continue;
      }
      next.push({ file, url: URL.createObjectURL(file) });
    }
    setAttachments(next);
    if (fileRef.current) fileRef.current.value = '';
  };

  const clearDraft = useCallback(() => {
    setReply('');
    setAttachments((current) => {
      current.forEach(({ url }) => URL.revokeObjectURL(url));
      return [];
    });
    if (fileRef.current) fileRef.current.value = '';
  }, []);

  // A draft belongs to the ticket it was written in, however that one is left.
  useEffect(() => clearDraft, [openId, clearDraft]);

  // A notice followed while the queue is on screen can name a ticket it does
  // not hold yet; the first time a ticket is on screen it is scrolled to.
  const arrived = useRef(openId);
  const asked = useRef('');
  useEffect(() => {
    if (!openId || !tickets) return;
    if (!tickets.some((tk) => tk.id === openId)) {
      if (asked.current !== openId) { asked.current = openId; void load(); }
      return;
    }
    if (arrived.current === openId || asked.current === openId) {
      document.querySelector(`[data-testid="admin-ticket-${CSS.escape(openId)}"]`)?.scrollIntoView({ block: 'start' });
    }
    arrived.current = '';
    asked.current = '';
  }, [openId, tickets, load]);

  const update = async (ticketId: string, data: { status?: Status; assignToMe?: boolean; expectedAssigneeId?: string | null }) => {
    setBusy(true);
    setErr('');
    try {
      const res = await fetch('/api/admin/support', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketId, ...data }),
      });
      if (res.ok) { await load(); recordChanged(); }
      else {
        const said = adminFailure(res, await res.json().catch(() => null), t);
        if (res.status === 409) { await load(); recordChanged(); }
        setErr(said);
      }
    } catch {
      setErr(t.common.error);
    } finally {
      setBusy(false);
    }
  };

  const unreadCount = (tk: Ticket) => tk.messages.filter((m) => m.senderId === tk.requester.id && !m.readAt).length;

  const FILTERS: { value: Status | ''; label: string }[] = [
    { value: '', label: a.filterAll },
    { value: 'OPEN', label: s.statusOpen },
    { value: 'IN_PROGRESS', label: s.statusInProgress },
    { value: 'CLOSED', label: s.statusClosed },
  ];
  const OWNERS = [
    { value: 'me', label: a.filterMine },
    { value: 'none', label: a.unassigned },
  ];
  const chipClass = (on: boolean) =>
    `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
      on
        ? 'bg-blue-600 text-white'
        : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-gray-700'
    }`;

  return (
    <div>
      <div className="flex items-center gap-2 mb-1">
        <LifeBuoy className="h-6 w-6 text-blue-600" />
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{a.title}</h1>
      </div>
      <p className="text-gray-500 mb-6">{a.subtitle}</p>
      <SupportTabs />

      {/* Filter chips wrap: in German the four labels ran 14px past the screen
          and put the whole page into horizontal scroll (#1305). */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="contents" data-testid="support-filters">
        {FILTERS.map((f) => (
          <button
            key={f.value || 'all'}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => { set({ status: f.value, ticket: '' }); }}
            className={chipClass(filter === f.value)}
          >
            {f.label}
          </button>
        ))}
        </div>
        <span aria-hidden="true" className="hidden sm:block h-6 border-l border-gray-200 dark:border-gray-700" />
        {OWNERS.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={owner === o.value}
            data-testid={`support-owner-${o.value}`}
            onClick={() => { set({ owner: owner === o.value ? '' : o.value, ticket: '' }); }}
            className={chipClass(owner === o.value)}
          >
            {o.label}
          </button>
        ))}
        <input
          type="search"
          data-testid="support-search"
          value={values.search}
          onChange={(e) => set({ search: e.target.value })}
          aria-label={a.searchPlaceholder}
          placeholder={a.searchPlaceholder}
          className="w-full sm:w-72 sm:ml-auto rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-900 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>

      {err && <p role="alert" className="text-sm text-red-600 mb-3">{err}</p>}

      {failed ? (
        <LoadErrorCard onRetry={() => void load()} />
      ) : tickets === null ? (
        <p className="text-center py-10 text-gray-400" data-testid="page-loading">{t.common.loading}</p>
      ) : tickets.length === 0 ? (
        <Card>
          {filtered ? <NoMatches onClear={() => set({ status: '', owner: '', search: '', ticket: '' })} /> : <EmptyState testId="support-empty" size="sm" icon={LifeBuoy} title={a.empty} />}
        </Card>
      ) : (
        <div className="space-y-3">
          {tickets.map((tk) => {
            const expanded = openId === tk.id;
            const unread = unreadCount(tk);
            return (
              <Card key={tk.id} data-testid={`admin-ticket-${tk.id}`}>
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => set({ ticket: expanded ? '' : tk.id })}
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-medium text-gray-900 dark:text-gray-100 truncate">
                        <PersonHoverCard personId={tk.requester.id} name={tk.requester.fullName} role={tk.requester.role} />
                        <span className="ml-2 text-xs text-gray-400 font-normal">{tk.requester.email}</span>
                      </p>
                      <p className="text-sm text-gray-500 truncate">{tk.subject ?? '—'}</p>
                      {!expanded && tk.status !== 'CLOSED' && (
                        <p className="text-xs text-gray-500 truncate" data-testid="ticket-owner">
                          {tk.assignedAdmin ? `${a.assignedTo} ${tk.assignedAdmin.fullName}` : a.unassigned}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {unread > 0 && (
                        <Badge variant="danger" className="text-xs" data-testid="unread-badge">{unread}</Badge>
                      )}
                      <Badge variant={STATUS_VARIANT[tk.status]} className="text-xs">{statusLabel[tk.status]}</Badge>
                      <RelativeTime date={tk.updatedAt} className="text-xs text-gray-400" />
                    </div>
                  </div>
                </button>

                {expanded && (
                  <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800">
                    <div className="flex items-center gap-2 mb-3 text-xs text-gray-500">
                      <span>
                        {tk.assignedAdmin
                          ? <>{a.assignedTo}{' '}<PersonHoverCard personId={tk.assignedAdmin.id} name={tk.assignedAdmin.fullName} role="ADMIN" /></>
                          : a.unassigned}
                      </span>
                      {(!tk.assignedAdmin || tk.assignedAdmin.id !== me) && (
                        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => update(tk.id, { assignToMe: true, expectedAssigneeId: tk.assignedAdmin?.id ?? null })} data-testid="assign-me">
                          <UserPlus className="h-3.5 w-3.5 mr-1" /> {a.assignToMe}
                        </Button>
                      )}
                    </div>

                    <div tabIndex={0} role="region" aria-label={tk.subject ?? tk.requester.fullName} className="space-y-2 max-h-[40vh] overflow-y-auto pr-1 mb-3">
                      {tk.messages.map((m) => (
                        <div key={m.id} className={`flex ${m.senderId === tk.requester.id ? 'justify-start' : 'justify-end'}`}>
                          <div className={`max-w-[80%] rounded-xl px-3 py-2 text-sm whitespace-pre-line ${
                            m.senderId === tk.requester.id
                              ? 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200'
                              : 'bg-blue-600 text-white'
                          }`}>
                            <p className="text-[11px] font-medium opacity-70 mb-0.5">
                              <PersonHoverCard personId={m.senderId} name={m.sender.fullName} role={m.sender.role} />
                            </p>
                            {m.record && <span className="mb-1 block"><RecordChip record={m.record} /></span>}
                            {m.body}
                            <SupportAttachmentList attachments={m.attachments ?? []} />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mb-3">
                      <PendingAttachmentList
                        attachments={attachments}
                        removeLabel={s.removeAttachment}
                        onAltChange={(index, alt) => setAttachments((current) => current.map((a, i) => (i === index ? { ...a, alt } : a)))}
                        onRemove={(index) => setAttachments((current) => {
                          const next = [...current];
                          const [removed] = next.splice(index, 1);
                          if (removed) URL.revokeObjectURL(removed.url);
                          return next;
                        })}
                      />
                      {canned.panel}
                      <MessageComposer
                        textareaRef={replyRef}
                        body={reply}
                        onBodyChange={setReply}
                        onSubmit={() => sendReply(tk.id)}
                        sending={busy}
                        hasAttachments={attachments.length > 0}
                        placeholder={a.replyPlaceholder}
                        sendLabel={t.messages.send}
                        attachLabel={s.attach}
                        fileInputRef={fileRef}
                        accept={SUPPORT_ATTACHMENT_ACCEPT}
                        onFilesSelected={(selected) => void addFiles(selected)}
                        textareaTestId="admin-reply-input"
                        inputTestId="admin-reply-file-input"
                        attachTestId="admin-reply-attach"
                        sendTestId="admin-reply-send"
                      />
                      <div className="mt-1.5">{canned.toggle}</div>
                    </div>

                    <div className="flex gap-2 flex-wrap">
                      {tk.status !== 'IN_PROGRESS' && tk.status !== 'CLOSED' && (
                        <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => update(tk.id, { status: 'IN_PROGRESS' })} data-testid="mark-in-progress">
                          {a.markInProgress}
                        </Button>
                      )}
                      {tk.status !== 'CLOSED' ? (
                        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => update(tk.id, { status: 'CLOSED' })} data-testid="close-ticket">
                          {a.closeTicket}
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => update(tk.id, { status: 'OPEN' })} data-testid="reopen-ticket">
                          {a.reopenTicket}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
      <ListCapNote hasMore={hasMore} limit={limit} step={100} onLimit={setLimit} />
    </div>
  );
}
