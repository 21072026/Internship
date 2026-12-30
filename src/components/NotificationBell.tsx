'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { showBrowserNotification } from '@/lib/browserNotifications';
import { NotificationTypeIcon } from '@/components/NotificationTypeIcon';
import { markSeen, useNotificationFeed, wantDisplay, type FeedNote } from '@/components/notificationFeed';

export function NotificationBell() {
  const t = useT();
  const { status } = useSession();
  const [open, setOpen] = useState(false);
  // What was unread when the bell was opened. Opening marks everything read, so
  // without this the reader could not tell the new rows from the old ones.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const ref = useRef<HTMLDivElement>(null);
  // One feed for every bell on the page (#3573): the shell mounts two (mobile
  // bar + desktop strip), which used to mean two fetches, two pollers and two
  // browser popups per new row. src/components/notificationFeed.ts owns the
  // fetching; a bell only renders the shared snapshot.
  //
  // The sentence comes from the server (`display`, #4116): the shell no longer
  // ships the notification event templates to every page. The
  // feed fetches it for a new unread row before calling this.
  const onNew = useCallback(
    (n: FeedNote) => showBrowserNotification(t.notificationBell.title, n.display ?? n.text ?? '', n.link),
    [t],
  );
  const { items, unread } = useNotificationFeed(status === 'authenticated', onNew);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  // While open, the feed keeps every row's sentence (#4116).
  useEffect(() => (open ? wantDisplay() : undefined), [open]);

  if (status !== 'authenticated') return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) return;
    setFresh(new Set(items.filter((n) => !n.read).map((n) => n.id)));
    if (unread > 0) void markSeen();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={toggle}
        // Ask for the sentences a moment early, so an open rarely shows a placeholder.
        onPointerEnter={() => wantDisplay(false)}
        onFocus={() => wantDisplay(false)}
        // The badge's text must be part of the accessible name (WCAG 2.5.3 label in name).
        aria-label={unread > 0 ? `${t.notificationBell.title} ${unread > 9 ? '9+' : unread}` : t.notificationBell.title}
        className="relative min-h-11 min-w-11 flex items-center justify-center text-gray-600 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 rounded-full"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span
            data-testid="notifications-unread-badge"
            className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg z-50">
          <div className="px-4 py-2 border-b border-gray-100 text-sm font-semibold text-gray-700">{t.notificationBell.title}</div>
          {items.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-400 text-center">{t.notificationBell.none}</p>
          ) : (
            items.map((n) => {
              const seen = n.read && !fresh.has(n.id);
              const inner = (
                <div
                  data-unread={seen ? undefined : ''}
                  className={`min-h-11 flex items-start gap-2.5 px-4 py-3 border-b border-gray-50 text-sm transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 ${
                    seen ? 'text-gray-500' : 'text-gray-900 bg-blue-50/40'
                  }`}
                >
                  <div
                    className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center ${
                      seen ? 'bg-gray-100 text-gray-400' : 'bg-blue-100 text-blue-600'
                    }`}
                  >
                    <NotificationTypeIcon type={n.type} className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {n.display !== undefined || n.text ? (
                      <p className={seen ? '' : 'font-medium'}>{n.display ?? n.text}</p>
                    ) : (
                      <p data-testid="notification-text-loading">
                        <span className="sr-only">{t.notificationBell.loading}</span>
                        <span aria-hidden="true" className="inline-block h-3 w-48 max-w-full rounded bg-gray-100 animate-pulse" />
                      </p>
                    )}
                    <p className="text-xs text-gray-400 mt-0.5"><RelativeTime date={n.createdAt} /></p>
                  </div>
                </div>
              );
              return n.link ? (
                <Link key={n.id} href={n.link} onClick={() => setOpen(false)} className="block">
                  {inner}
                </Link>
              ) : (
                <div key={n.id}>{inner}</div>
              );
            })
          )}
          <Link
            href="/notifications"
            onClick={() => setOpen(false)}
            className="min-h-11 flex items-center justify-center text-sm text-blue-600 hover:bg-gray-50 border-t border-gray-100"
          >
            {t.notificationBell.viewAll}
          </Link>
        </div>
      )}
    </div>
  );
}
