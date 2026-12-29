'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useLocale, useT } from '@/i18n/client';
import { formatDateTime } from '@/lib/relativeTime';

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

export function ApplicationErrors({ reloadKey }: { reloadKey: number }) {
  const t = useT();
  const o = t.operations;
  const locale = useLocale();
  const [view, setView] = useState<{ open: number; errors: ErrorRow[] } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [resolveFailed, setResolveFailed] = useState(false);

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

  const resolve = async (id: string) => {
    setBusy(id);
    setResolveFailed(false);
    try {
      const res = await fetch(`/api/admin/operations/errors/${id}`, { method: 'POST' });
      // 404: somebody else resolved it, or it aged out. The reload shows that.
      if (!res.ok && res.status !== 404) setResolveFailed(true);
      else await load();
    } catch {
      setResolveFailed(true);
    } finally {
      setBusy(null);
    }
  };

  if (state === 'hidden') return null;
  const sourceLabel: Record<string, string> = { server: o.sourceServer, browser: o.sourceBrowser, job: o.sourceJob, log: o.sourceLog };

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
            {view.errors.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid={`application-error-${e.id}`}>
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant={e.level === 'warning' ? 'warning' : 'danger'}>{sourceLabel[e.source] ?? e.source}</Badge>
                    <span className="break-all font-mono text-gray-900 dark:text-gray-100">{e.job ?? e.route ?? '—'}</span>
                  </div>
                  <p className="mt-1 break-words text-sm text-gray-700 dark:text-gray-300">
                    <span className="font-medium">{e.type}</span>
                    {e.message && `: ${e.message}`}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    {fillTemplate(o.appErrorSeen, {
                      count: String(e.count),
                      last: <RelativeTime date={e.lastSeenAt} locale={locale} title={formatDateTime(e.lastSeenAt, locale)} />,
                      first: <RelativeTime date={e.firstSeenAt} locale={locale} title={formatDateTime(e.firstSeenAt, locale)} />,
                    })}
                    {e.firstVersion && ` · ${o.appErrorSince} ${e.firstVersion}`}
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
                <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => resolve(e.id)}>
                  {o.resolve}
                </Button>
              </li>
            ))}
          </ul>
          {view.open > view.errors.length && (
            <p className="mt-2 text-xs text-gray-500">{fillTemplate(o.appErrorsMore, { count: String(view.open - view.errors.length) })}</p>
          )}
        </>
      )}
    </Card>
  );
}
