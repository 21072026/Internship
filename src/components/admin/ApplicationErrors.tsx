'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useLocale, useT } from '@/i18n/client';
import { formatDateTime } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';

// The error ledger on the operations console: one row per distinct error. The
// route answers 403 to everyone but the platform operator, and then this card is
// simply not there; the console around it stays.

interface ErrorRow {
  id: string;
  source: string;
  level: string;
  type: string;
  message: string;
  route: string | null;
  job: string | null;
  stack: string | null;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  firstVersion: string | null;
  lastVersion: string | null;
  lastRequestId: string | null;
}

/** The same failure on several pages is one thing to look at: newest first, as the route sends them. */
function byFailure(errors: ErrorRow[]): ErrorRow[][] {
  const groups = new Map<string, ErrorRow[]>();
  for (const e of errors) {
    const key = JSON.stringify([e.source, e.level, e.type, e.message]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return [...groups.values()];
}

// The scheduled jobs stand below this card: a bad day must not push them out of sight.
const SHOWN = 10;

export function ApplicationErrors({ reloadKey }: { reloadKey: number }) {
  const t = useT();
  const o = t.operations;
  const locale = useLocale();
  const [view, setView] = useState<{ open: number; errors: ErrorRow[] } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [resolveFailed, setResolveFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  // Only the newest request may fill the list: one sent before "Mark resolved"
  // can answer after the reload that follows it, and would bring the error back.
  const newest = useRef(0);
  const load = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const res = await fetch('/api/admin/operations/errors');
      const body = res.ok ? await res.json() : null;
      if (mine !== newest.current) return;
      if (res.status === 403) return setState('hidden');
      if (!res.ok) return setState('failed');
      setView(body);
      setState('ready');
    } catch {
      if (mine === newest.current) setState('failed');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const resolve = async (group: ErrorRow[]) => {
    setBusy(group[0].id);
    setResolveFailed(false);
    try {
      for (const { id } of group) {
        const res = await fetch(`/api/admin/operations/errors/${id}`, { method: 'POST' });
        // 404: somebody else resolved it, or it aged out. The reload shows that.
        if (!res.ok && res.status !== 404) { setResolveFailed(true); break; }
      }
      await load();
    } catch {
      setResolveFailed(true);
    } finally {
      setBusy(null);
    }
  };

  if (state === 'hidden') return null;
  const sourceLabel: Record<string, string> = { server: o.sourceServer, browser: o.sourceBrowser, job: o.sourceJob, log: o.sourceLog };

  const groups = byFailure(view?.errors ?? []);

  return (
    <Card data-testid="application-errors">
      <CardHeader>
        <CardTitle>{o.appErrorsTitle}</CardTitle>
      </CardHeader>
      {state === 'failed' && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {o.appErrorsLoadFailed}
        </p>
      )}
      {resolveFailed && (
        <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-400">
          {o.resolveFailed}
        </p>
      )}
      {state === 'loading' && <p className="text-sm text-gray-500">{o.loading}</p>}
      {view && view.errors.length === 0 && <p className="text-sm text-gray-500">{o.appErrorsNone}</p>}
      {view && view.errors.length > 0 && (
        <>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {(showAll ? groups : groups.slice(0, SHOWN)).map((group) => ({ group, e: group[0], first: group.reduce((a, b) => (b.firstSeenAt < a.firstSeenAt ? b : a)) })).map(({ group, e, first }) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid={`application-error-${e.id}`}>
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant={e.level === 'warning' ? 'warning' : 'danger'}>{sourceLabel[e.source] ?? e.source}</Badge>
                    <span className="break-all font-mono text-gray-900 dark:text-gray-100">{e.job ?? e.route ?? '—'}</span>
                    {group.length > 1 && (
                      <details className="text-xs text-gray-500" data-testid={`application-error-places-${e.id}`}>
                        <summary className="cursor-pointer">{interpolate(o.appErrorPlaces, { count: group.length - 1 })}</summary>
                        <ul className="mt-1 space-y-0.5 break-all font-mono">
                          {group.slice(1).map((x) => <li key={x.id}>{x.job ?? x.route ?? '—'}</li>)}
                        </ul>
                      </details>
                    )}
                  </div>
                  <p className="mt-1 break-words text-sm text-gray-700 dark:text-gray-300">
                    <span className="font-medium">{e.type}</span>
                    {e.message && `: ${e.message}`}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {fillTemplate(o.appErrorSeen, {
                      count: String(group.reduce((n, x) => n + x.count, 0)),
                      last: <RelativeTime date={e.lastSeenAt} locale={locale} title={formatDateTime(e.lastSeenAt, locale)} />,
                      first: <RelativeTime date={first.firstSeenAt} locale={locale} title={formatDateTime(first.firstSeenAt, locale)} />,
                    })}
                    {first.firstVersion && ` · ${o.appErrorSince} ${first.firstVersion}`}
                  </p>
                  {(e.stack || e.lastRequestId) && (
                    <details className="mt-1 text-xs text-gray-500">
                      <summary className="cursor-pointer">{o.appErrorDetails}</summary>
                      {e.lastRequestId && <p className="mt-1 break-all font-mono">x-request-id: {e.lastRequestId}</p>}
                      {e.stack && (
                        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all font-mono" tabIndex={0}>
                          {e.stack}
                        </pre>
                      )}
                    </details>
                  )}
                </div>
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => resolve(group)}>
                  {o.resolve}
                </Button>
              </li>
            ))}
          </ul>
          {!showAll && groups.length > SHOWN && (
            <Button size="sm" variant="ghost" className="mt-2" onClick={() => setShowAll(true)} data-testid="application-errors-all">
              {interpolate(t.common.showAllCount, { n: groups.length })}
            </Button>
          )}
          {view.open > view.errors.length && (
            <p className="mt-2 text-xs text-gray-500">{fillTemplate(o.appErrorsMore, { count: String(view.open - view.errors.length) })}</p>
          )}
        </>
      )}
    </Card>
  );
}
