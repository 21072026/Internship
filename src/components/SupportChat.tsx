'use client';

import { useEffect, useRef, useState } from 'react';
import { LifeBuoy } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { PageLoading } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SupportAttachmentList } from '@/components/SupportAttachmentList';
import { useMessagesHeaderTitle } from '@/components/MessagesShell';
import { useIsNarrow } from '@/hooks/useIsNarrow';
import { useRealtime } from '@/hooks/useRealtime';
import {
  MessageBubble,
  MessageComposer,
  PendingAttachmentList,
} from '@/components/MessageThread';
import {
  appendSupportAttachments,
  SUPPORT_ATTACHMENT_ACCEPT,
  type PendingSupportAttachment,
  type SupportAttachmentMeta,
} from '@/lib/supportAttachments';
import { RecordChip } from '@/components/affiliate/RecordChip';
import type { RecordSummary } from '@/lib/affiliateRecordRefRule';
import { contentLang } from '@/lib/contentLanguage';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

interface SupportMsg { id: string; body: string; createdAt: string; senderId: string; sender: { fullName: string; role: string }; attachments: SupportAttachmentMeta[]; record?: RecordSummary | null }
interface Ticket { id: string; status: 'OPEN' | 'IN_PROGRESS' | 'CLOSED'; subject?: string | null; createdAt: string; closedAt?: string | null; messages: SupportMsg[] }

const STATUS_VARIANT: Record<Ticket['status'], 'info' | 'warning' | 'default'> = {
  OPEN: 'info',
  IN_PROGRESS: 'warning',
  CLOSED: 'default',
};

// The pinned "Support" conversation (#593) — the user's direct line to the
// admins. Shows the current ticket's thread plus past-ticket history with
// status badges; a message after a closed ticket opens a fresh one.
// Rendered at /messages/support and, for a partner, at /affiliate/support, where
// the first message may carry the affiliate row it asks about (#3353).
export function SupportChat({ attach = null }: { attach?: { ref: string; summary: RecordSummary } | null }) {
  const t = useT();
  const s = t.support;
  const narrow = useIsNarrow();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [me, setMe] = useState('');
  const [email, setEmail] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  const [attachments, setAttachments] = useState<PendingSupportAttachment[]>([]);
  const [record, setRecord] = useState(attach);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useMessagesHeaderTitle(s.title);

  const load = () =>
    loadJson<{ tickets?: Ticket[]; me?: string; email?: string | null }>('/api/support').then((got) => {
      setLoadFailed(got.state === 'failed');
      if (got.state === 'failed') return;
      setTickets(got.state === 'ok' ? got.data.tickets ?? [] : []);
      if (got.state === 'ok') {
        setMe(got.data.me ?? '');
        setEmail(got.data.email ?? null);
      }
    });

  useEffect(() => { load(); }, []);
  // An admin reply writes a `support.replied` notification, which reaches us on
  // the live stream (#1464) — so this thread refreshes itself like any other
  // instead of only on mount. `tick` covers the polling fallback.
  //
  // Not in a hidden tab: the read marks the reply read and clears its bell row,
  // and nobody is looking (#4224). Coming back emits a `tick`.
  useRealtime((signal) => {
    if (document.visibilityState === 'hidden') return;
    if (signal.type === 'notification' || signal.type === 'tick') void load();
  });
  // Only a new message moves the list; a refresh with the same ones does not.
  const newestId = (tickets ?? []).flatMap((ticket) => ticket.messages).reduce<SupportMsg | null>((a, m) => (!a || m.createdAt > a.createdAt ? m : a), null)?.id ?? null;
  useEffect(() => { bottomRef.current?.scrollIntoView({ block: 'end' }); }, [newestId]);
  const bodyNowRef = useRef(body);
  bodyNowRef.current = body;

  const send = async () => {
    // The box stays open meanwhile: only what was sent is taken out of it.
    const sentBody = body;
    const sentFiles = attachments;
    const text = body.trim();
    if (!text && attachments.length === 0) return;
    setBusy(true);
    setErr('');
    try {
      const res = await sendRequest('/api/support', {
        method: 'POST',
        body: (() => {
          const form = new FormData();
          form.append('body', text);
          if (record) form.append('recordRef', record.ref);
          // One altText per file, same order — the route pairs them (#3407).
          attachments.forEach(({ file, alt }) => {
            form.append('files', file);
            form.append('altText', alt ?? '');
          });
          return form;
        })(),
      });
      if (res.ok) {
        const now = bodyNowRef.current;
        setBody(now.startsWith(sentBody) ? now.slice(sentBody.length).trimStart() : now);
        setRecord(null);
        sentFiles.forEach(({ url }) => URL.revokeObjectURL(url));
        setAttachments((prev) => prev.filter((a) => !sentFiles.some((f) => f.url === a.url)));
        await load();
      } else {
        setErr(apiFailure(res, await res.json().catch(() => null), t));
      }
    } finally {
      setBusy(false);
    }
  };

  const addFiles = async (selected: File[]) => {
    const result = await appendSupportAttachments(attachments, selected, s);
    setAttachments(result.attachments);
    setErr(result.error);
  };

  const statusLabel: Record<Ticket['status'], string> = {
    OPEN: s.statusOpen, IN_PROGRESS: s.statusInProgress, CLOSED: s.statusClosed,
  };

  return (
    // Same full-height mobile frame as a normal thread: only the ticket history
    // scrolls, the composer stays put (see MessagesShell).
    <div className="flex h-full min-h-0 max-w-3xl flex-col lg:h-auto lg:block">
      {/* The shell header is the heading on mobile (see MessagesShell). */}
      {!narrow && (
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-1">
            <LifeBuoy className="h-6 w-6 text-blue-600" />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{s.title}</h1>
          </div>
          <p className="text-gray-500">{s.subtitle}</p>
        </div>
      )}

      <div data-testid="support-chat" className="flex min-h-0 flex-1 flex-col lg:block">
        <Card className="mb-3 flex min-h-0 flex-1 flex-col overflow-hidden p-3 lg:mb-4 lg:block lg:p-6">
          {loadFailed && <LoadErrorLine onRetry={() => void load()} testId="support-load-error" />}
          {email && (
            <p className="mb-3 break-words text-sm text-gray-600 dark:text-gray-300" data-testid="support-email">
              {s.byEmail}{' '}
              <a href={`mailto:${email}`} className="text-blue-700 underline dark:!text-blue-300">{email}</a>
            </p>
          )}
          {tickets === null ? (
          !loadFailed && <PageLoading label={t.common.loading} rows={3} />
        ) : tickets.length === 0 ? (
          <p className="text-center py-10 text-gray-400">{s.empty}</p>
        ) : (
          <div tabIndex={0} role="region" aria-label={s.title} className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain pr-1 lg:max-h-[50vh] lg:flex-none">
            {[...tickets].reverse().map((ticket) => (
              <div key={ticket.id} data-testid={`ticket-${ticket.id}`}>
                <div className="flex items-center gap-2 mb-2">
                  <Badge variant={STATUS_VARIANT[ticket.status]} className="text-xs">{statusLabel[ticket.status]}</Badge>
                  <RelativeTime date={ticket.createdAt} className="text-xs text-gray-400" />
                </div>
                <div className="space-y-2">
                  {ticket.messages.map((m) => (
                    <MessageBubble key={m.id} mine={m.senderId === me} senderLabel={m.senderId !== me ? s.teamLabel : undefined}>
                        {m.record && <RecordChip record={m.record} />}
                        {m.body && <p lang={contentLang(m.body)} className="whitespace-pre-wrap break-words">{m.body}</p>}
                        <SupportAttachmentList attachments={m.attachments ?? []} />
                    </MessageBubble>
                  ))}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
          )}
        </Card>

        <div className="shrink-0">
        {err && <p role="alert" className="text-xs text-red-600 mb-2 dark:text-red-400" data-testid="support-error">{err}</p>}
        {record && (
          <div className="mb-2">
            <RecordChip record={record.summary} onRemove={() => setRecord(null)} />
          </div>
        )}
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
        <MessageComposer
          body={body}
          onBodyChange={setBody}
          onSubmit={send}
          sending={busy}
          hasAttachments={attachments.length > 0}
          placeholder={s.placeholder}
          sendLabel={t.messages.send}
          attachLabel={s.attach}
          fileInputRef={fileRef}
          accept={SUPPORT_ATTACHMENT_ACCEPT}
          onFilesSelected={(selected) => void addFiles(selected)}
          textareaTestId="support-input"
          inputTestId="support-file-input"
          attachTestId="support-attach"
          sendTestId="support-send"
        />
        </div>
      </div>
    </div>
  );
}
