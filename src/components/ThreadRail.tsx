'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LifeBuoy } from 'lucide-react';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { useRealtime } from '@/hooks/useRealtime';
import { contentLang } from '@/lib/contentLanguage';

/** What the rail needs of an inbox row (src/lib/inbox.ts, as JSON). */
interface Row {
  conversationId: string;
  name: string;
  last: { body: string; createdAt: string } | null;
  unread: number;
  archived: boolean;
}

/** One reload per window, however chatty a group gets (as MessagesLiveRefresh). */
const MIN_INTERVAL_MS = 1_500;

/**
 * The conversation list beside an open thread (#4160), as every desktop chat
 * has it: switching to the next person no longer goes through the inbox page.
 *
 * MessagesShell mounts it only where there is room for both, so a phone neither
 * renders the list nor asks the server for it. It reads GET /api/conversations,
 * the same read as the inbox; search, filters, pinning and "new chat" stay on
 * the inbox itself.
 */
export function ThreadRail() {
  const t = useT();
  const pathname = usePathname();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [supportUnread, setSupportUnread] = useState(0);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const last = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    last.current = Date.now();
    try {
      const res = await fetch('/api/conversations');
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (mine !== seq.current) return;
      setRows((data.threads as Row[]).filter((r) => !r.archived));
      setSupportUnread(data.supportUnread ?? 0);
      setFailed(false);
    } catch {
      if (mine === seq.current) setFailed(true);
    }
  }, []);

  // Also on every thread change: opening one clears its unread count.
  useEffect(() => {
    void load();
  }, [load, pathname]);
  useEffect(() => () => {
    if (pending.current) clearTimeout(pending.current);
  }, []);

  useRealtime((signal) => {
    if (signal.type === 'notification' || signal.type === 'typing' || signal.type === 'agenda' || signal.type === 'sessionNote') return;
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      void load();
    }, Math.max(0, MIN_INTERVAL_MS - (Date.now() - last.current)));
  });

  // The thread on screen is being read, whatever the last answer counted.
  const row = (href: string, unread: number) => {
    const active = pathname === href;
    return {
      active,
      count: active ? 0 : unread,
      className: `block rounded-lg px-3 py-2.5 ${active ? 'bg-blue-50 dark:bg-blue-950' : 'hover:bg-gray-50 dark:hover:bg-gray-800'}`,
    };
  };
  const support = row('/messages/support', supportUnread);

  return (
    <nav
      aria-label={t.messages.threads}
      data-testid="thread-rail"
      className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 shadow-sm dark:border-gray-800 dark:bg-gray-900"
    >
      <Link href="/messages/support" aria-current={support.active ? 'page' : undefined} className={support.className}>
        <span className="flex items-center gap-2 text-sm font-medium text-gray-900 dark:text-gray-100">
          <LifeBuoy className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t.support.title}</span>
          <Unread count={support.count} />
        </span>
      </Link>
      {rows === null ? (
        failed ? (
          <p className="px-3 py-4 text-sm text-gray-600 dark:text-gray-400">{t.common.error}</p>
        ) : (
          <div className="p-3">
            <SkeletonRows rows={5} />
          </div>
        )
      ) : (
        rows.map((r) => {
          const s = row(`/messages/c/${r.conversationId}`, r.unread);
          return (
            <Link
              key={r.conversationId}
              href={`/messages/c/${r.conversationId}`}
              aria-current={s.active ? 'page' : undefined}
              className={s.className}
              data-testid={`thread-rail-${r.conversationId}`}
            >
              <span className="flex items-center gap-2">
                <span className={`min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-gray-100 ${s.count > 0 ? 'font-bold' : 'font-medium'}`}>{r.name}</span>
                {r.last && <RelativeTime date={r.last.createdAt} className="shrink-0 text-xs text-gray-600 dark:text-gray-400" />}
                <Unread count={s.count} />
              </span>
              {r.last && (
                <span lang={contentLang(r.last.body)} className="mt-0.5 block truncate text-xs text-gray-600 dark:text-gray-400">
                  {r.last.body}
                </span>
              )}
            </Link>
          );
        })
      )}
    </nav>
  );
}

function Unread({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">
      {count > 9 ? '9+' : count}
    </span>
  );
}
