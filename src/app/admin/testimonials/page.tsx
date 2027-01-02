'use client';

import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useState } from 'react';
import { Quote, Send, Upload, Undo2 } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { sendRequest } from '@/lib/sendRequest';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { useUrlTab } from '@/components/ui/UrlTabs';
import { May } from '@/lib/adminTierClient';

// Testimonial moderation (#1098). Only consented-on-both-sides evaluations
// ever reach this screen (the API enforces it — moderation never overrides
// consent). Publishing is a two-person decision: the admin drafts, the author
// approves the exact wording, then publish goes live.

interface Row {
  id: string;
  comment: string | null;
  publicExcerpt: string | null;
  excerptApprovedAt: string | null;
  publishedAt: string | null;
  skippedAt: string | null;
  createdAt: string;
  authorName: string;
  authorRole: 'mentor' | 'mentee';
  subjectName: string;
}

const TABS = ['candidates', 'review', 'published', 'skipped'] as const;
type Tab = (typeof TABS)[number];

export default function AdminTestimonialsPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useUrlTab(TABS);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const [limit, setLimit] = useState(100);
  const [hasMore, setHasMore] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    fetch(`/api/admin/testimonials?limit=${limit}`)
      .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((d) => { setRows(d.testimonials ?? []); setHasMore(Boolean(d.hasMore)); })
      .catch(() => setFailed(true));
  }, [limit]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (evaluationId: string, action: 'saveExcerpt' | 'discard' | 'skip' | 'unskip' | 'publish' | 'unpublish', excerpt?: string) => {
    const row = rows?.find((r) => r.id === evaluationId);
    if (action === 'saveExcerpt' && row?.publishedAt && !(await confirm({ message: t.testimonials.admin.rewordConfirm, confirmLabel: t.testimonials.admin.sendForApproval }))) return;
    if (action === 'discard' && !(await confirm({ message: t.testimonials.admin.discardConfirm, confirmLabel: t.testimonials.admin.discard, danger: true }))) return;
    setBusy(evaluationId);
    try {
      const res = await sendRequest('/api/admin/testimonials', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluationId, action, excerpt }),
      });
      if (res.ok) {
        toast(t.testimonials.admin[({ saveExcerpt: 'sentForApproval', discard: 'discarded', skip: 'skippedNote', unskip: 'unskippedNote', publish: 'published', unpublish: 'unpublished' } as const)[action]]);
        setDrafts(({ [evaluationId]: _sent, ...rest }) => rest);
        load();
      } else {
        const d = await res.json().catch(() => ({}));
        toast(adminFailure(res, d, t), 'error');
      }
    } finally {
      setBusy(null);
    }
  };

  const changed = (r: Row) => drafts[r.id] !== undefined && drafts[r.id].trim() !== (r.publicExcerpt ?? '');
  useUnsavedChanges((rows ?? []).some(changed));

  const buckets: Record<Tab, Row[]> = {
    candidates: (rows ?? []).filter((r) => !r.publicExcerpt && !r.skippedAt),
    review: (rows ?? []).filter((r) => r.publicExcerpt && !r.publishedAt),
    published: (rows ?? []).filter((r) => !!r.publishedAt),
    skipped: (rows ?? []).filter((r) => !r.publicExcerpt && r.skippedAt),
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.testimonials.admin.title}</h1>
        <p className="text-gray-500 mt-1">{t.testimonials.admin.subtitle}</p>
      </div>

      <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-gray-100 dark:bg-gray-800 p-1 max-w-2xl" role="tablist" onKeyDown={tabKeys}>
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            tabIndex={tab === k ? 0 : -1}
            onClick={() => setTab(k)}
            data-testid={`testimonials-tab-${k}`}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition ${
              tab === k ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100' : 'text-gray-600 dark:text-gray-300'
            }`}
          >
            {t.testimonials.admin.tabs[k]} ({buckets[k].length})
          </button>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Quote className="h-5 w-5 text-blue-600" />
            <CardTitle>{t.testimonials.admin.tabs[tab]}</CardTitle>
          </div>
        </CardHeader>
        <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">{t.testimonials.admin.consentNote}</p>
        {failed ? (
          <LoadErrorLine onRetry={load} />
        ) : rows === null ? (
          <p className="py-4 text-sm text-gray-400" data-testid="page-loading">{t.common.loading}</p>
        ) : buckets[tab].length === 0 ? (
          <p className="py-4 text-sm text-gray-500" data-testid="testimonials-empty">{t.testimonials.admin.empty}</p>
        ) : (
          <ul className="space-y-4">
            {buckets[tab].map((r) => (
              <li key={r.id} className="rounded-xl border border-gray-100 dark:border-gray-800 p-4" data-testid={`testimonial-row-${r.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-gray-900 dark:text-gray-100">
                    {r.authorName}
                    <span className="ml-1 text-xs text-gray-400">({t.testimonials.admin.roles[r.authorRole]})</span>
                    <span className="mx-1 text-gray-400">→</span>
                    {r.subjectName}
                  </span>
                  <RelativeTime date={r.createdAt} className="text-xs text-gray-400" />
                </div>
                {/* The original comment — read-only, never edited (audit rule). */}
                <p className="mt-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 p-3 text-sm text-gray-700 dark:text-gray-300">
                  {r.comment}
                </p>
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-gray-300">
                    {t.testimonials.admin.excerptLabel}
                  </label>
                  <textarea
                    aria-label={t.testimonials.admin.excerptLabel}
                    rows={2}
                    maxLength={1000}
                    value={drafts[r.id] ?? r.publicExcerpt ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                    data-testid={`testimonial-excerpt-${r.id}`}
                    className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                  />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <May permission="content.write"><Button
                    size="sm"
                    variant="outline"
                    loading={busy === r.id}
                    disabled={!(drafts[r.id] ?? r.publicExcerpt ?? '').trim() || (!!r.excerptApprovedAt && !changed(r))}
                    onClick={() => act(r.id, 'saveExcerpt', drafts[r.id] ?? r.publicExcerpt ?? '')}
                    data-testid={`testimonial-send-${r.id}`}
                  >
                    <Send className="h-4 w-4" />
                    {t.testimonials.admin.sendForApproval}
                  </Button></May>
                  {r.publicExcerpt && !r.publishedAt && (
                    <May permission="content.write"><Button
                      size="sm"
                      loading={busy === r.id}
                      disabled={!r.excerptApprovedAt || changed(r)}
                      title={r.excerptApprovedAt ? undefined : t.testimonials.admin.awaitingAuthor}
                      onClick={() => act(r.id, 'publish')}
                      data-testid={`testimonial-publish-${r.id}`}
                    >
                      <Upload className="h-4 w-4" />
                      {t.testimonials.admin.publish}
                    </Button></May>
                  )}
                  {r.publicExcerpt && !r.publishedAt && (
                    <May permission="content.write"><Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => act(r.id, 'discard')} data-testid={`testimonial-discard-${r.id}`}>{t.testimonials.admin.discard}</Button></May>
                  )}
                  {!r.publicExcerpt && (
                    <May permission="content.write"><Button size="sm" variant="ghost" disabled={busy === r.id || changed(r)} onClick={() => act(r.id, r.skippedAt ? 'unskip' : 'skip')} data-testid={`testimonial-${r.skippedAt ? 'unskip' : 'skip'}-${r.id}`}>
                      {r.skippedAt ? t.testimonials.admin.unskip : t.testimonials.admin.skip}
                    </Button></May>
                  )}
                  {r.publishedAt && (
                    <May permission="content.write"><Button size="sm" variant="outline" loading={busy === r.id} onClick={() => act(r.id, 'unpublish')} data-testid={`testimonial-unpublish-${r.id}`}>
                      <Undo2 className="h-4 w-4" />
                      {t.testimonials.admin.unpublish}
                    </Button></May>
                  )}
                  {r.publicExcerpt && !r.excerptApprovedAt && !r.publishedAt && (
                    <span className="text-xs text-amber-600 dark:text-amber-400">{t.testimonials.admin.awaitingAuthor}</span>
                  )}
                  {r.excerptApprovedAt && !r.publishedAt && (
                    <span className="text-xs text-green-600 dark:text-green-400">{t.testimonials.admin.authorApproved}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ListCapNote hasMore={hasMore} limit={limit} step={100} onLimit={setLimit} />
    </div>
  );
}
