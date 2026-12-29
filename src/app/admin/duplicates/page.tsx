'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { EmptyState } from '@/components/ui/EmptyState';
import { Card } from '@/components/ui/Card';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useToast } from '@/components/ui/Toast';
import { loadJson, type LoadState } from '@/lib/loadJson';
import type { FieldComparison, MergeChoiceField } from '@/lib/mergeFieldRule';
import { useSave } from '@/lib/useSave';
import { AlertTriangle, GitMerge, RefreshCw } from 'lucide-react';

// Admin review queue for suspected duplicate candidates (#841). The server
// scans every MENTEE pair in the org (src/lib/duplicateDetection.ts) and this
// page lets an admin compare the two records side by side and merge them
// (src/lib/mergeUsers.ts) behind the same double gate as erasure: typing the
// absorbed record's name + the acting admin's own password.

interface DuplicateRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  university: string | null;
  createdAt: string;
  isActive: boolean;
}

interface DuplicatePair {
  a: DuplicateRecord;
  b: DuplicateRecord;
  signals: string[];
  score: number;
}

interface RecordPreview {
  id: string;
  hasLogin: boolean;
  /** Kept, this record would take over the other one's login. */
  takesLogin: boolean;
  relations: { mentor: string; active: boolean; stage: string }[];
  counts: Record<string, number>;
}

interface MergePreview {
  fields: { field: MergeChoiceField; comparison: FieldComparison; a: string | null; b: string | null }[];
  a: RecordPreview;
  b: RecordPreview;
  suggestedId: string;
}

const pairKey = (p: DuplicatePair) => `${p.a.id}:${p.b.id}`;
const PAGE_SIZE = 25;

function RecordSummary({ record }: { record: DuplicateRecord }) {
  const t = useT();

  return (
    <div className="min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 p-3">
      <div className="flex items-start justify-between gap-2">
        <Link
          href={`/admin/candidates/${record.id}`}
          className="min-w-0 break-words font-semibold text-gray-900 dark:text-gray-100 hover:text-blue-700 dark:hover:text-blue-300 hover:underline"
        >
          {record.fullName}
        </Link>
        {record.isActive ? (
          <Badge variant="success">{t.candidates.activeTab}</Badge>
        ) : (
          <Badge variant="danger">{t.candidates.inactive}</Badge>
        )}
      </div>
      <div className="mt-2 space-y-1 text-sm text-gray-600 dark:text-gray-300">
        <p className="truncate">{record.email}</p>
        {record.university && <p className="break-words">🎓 {record.university}</p>}
        {record.phone && <p>📞 {record.phone}</p>}
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {t.duplicates.createdAt}: <RelativeTime date={record.createdAt} />
        </p>
      </div>
    </div>
  );
}

// What the merge puts together, before anybody types a password (#4331): what
// hangs off each record, and a choice for every field the two disagree on.
function MergeComparison({ preview, keepId, taken, onTake, name }: {
  preview: MergePreview;
  keepId: string;
  taken: MergeChoiceField[];
  onTake: (field: MergeChoiceField, take: boolean) => void;
  name: string;
}) {
  const t = useT();
  const d = t.duplicates;
  const keepsA = keepId === preview.a.id;
  const kept = keepsA ? preview.a : preview.b;
  const differing = preview.fields.filter((f) => f.comparison === 'differs');
  const filled = preview.fields.filter((f) => f.comparison === (keepsA ? 'only_b' : 'only_a'));
  const countLabels = d.counts as Record<string, string>;

  return (
    <div className="space-y-4" data-testid="merge-comparison">
      <div>
        <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-100">{d.relatedTitle}</h4>
        <div className="grid grid-cols-1 gap-3 text-sm text-gray-600 dark:text-gray-300 sm:grid-cols-2">
          {[preview.a, preview.b].map((r) => (
            <div key={r.id} className="space-y-1" data-testid={`merge-related-${r.id}`}>
              {r.relations.length === 0 && <p>{d.noRelations}</p>}
              {r.relations.map((rel, i) => (
                <p key={i} className="break-words">
                  {rel.mentor} · {rel.stage} · {rel.active ? d.activeRelation : d.closedRelation}
                </p>
              ))}
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {Object.entries(r.counts)
                  .filter(([, n]) => n > 0)
                  .map(([key, n]) => `${countLabels[key] ?? key}: ${n}`)
                  .join(' · ')}
              </p>
              {!r.hasLogin && <p className="text-xs text-gray-500 dark:text-gray-400">{d.noLogin}</p>}
            </div>
          ))}
        </div>
      </div>

      <div>
        <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{d.fieldsTitle}</h4>
        <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{differing.length ? d.fieldsHint : d.noDifferences}</p>
        <div className="divide-y divide-gray-100 dark:divide-gray-800">
          {differing.map((f) => (
            <fieldset key={f.field} className="py-2" data-testid={`merge-field-${f.field}`}>
              <legend className="float-left w-full text-xs text-gray-500 dark:text-gray-400">{d.fields[f.field]}</legend>
              <div className="clear-both grid grid-cols-1 gap-x-3 sm:grid-cols-2">
                {([[f.a, keepsA], [f.b, !keepsA]] as const).map(([value, isKept], i) => (
                  <label key={i} className="flex cursor-pointer items-start gap-2 py-1 text-sm text-gray-900 dark:text-gray-100">
                    <input
                      type="radio"
                      name={`${name}-${f.field}`}
                      className="mt-1 flex-shrink-0"
                      checked={taken.includes(f.field) !== isKept}
                      onChange={() => onTake(f.field, !isKept)}
                    />
                    <span className="line-clamp-3 min-w-0 break-words">{value}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        {filled.length > 0 && (
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400" data-testid="merge-filled">
            {d.filled.replace('{fields}', filled.map((f) => d.fields[f.field]).join(', '))}
          </p>
        )}
      </div>

      {kept.takesLogin && (
        <p className="text-sm text-gray-700 dark:text-gray-300" data-testid="merge-takes-login">{d.takesLogin}</p>
      )}
    </div>
  );
}

function DuplicatePairCard({ pair, dismissed, onMerged, onMoved }: {
  pair: DuplicatePair;
  /** On the list of ruled-out pairs. */
  dismissed: boolean;
  onMoved: () => void;
  onMerged: (absorbedId: string, movedCount: number) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [keepId, setKeepId] = useState(pair.a.id);
  const [confirmName, setConfirmName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [previewState, setPreviewState] = useState<LoadState>('loading');
  const [taken, setTaken] = useState<MergeChoiceField[]>([]);
  const save = useSave();
  const toast = useToast();
  const [error, setError] = useState('');

  const signalLabels = t.duplicates.signals as Record<string, string>;
  const absorbed = keepId === pair.a.id ? pair.b : pair.a;

  const loadPreview = async () => {
    setPreviewState('loading');
    const res = await loadJson<MergePreview>(`/api/admin/duplicates/preview?a=${pair.a.id}&b=${pair.b.id}`);
    if (res.state !== 'ok') {
      setPreviewState('failed');
      return;
    }
    setPreview(res.data);
    setKeepId(res.data.suggestedId);
    setPreviewState('ready');
  };

  const move = async () => {
    setMoving(true);
    const res = await save('/api/admin/duplicates/dismiss', {
      method: dismissed ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aId: pair.a.id, bId: pair.b.id }),
    });
    setMoving(false);
    if (!res.ok) return;
    toast(dismissed ? t.duplicates.restoredToast : t.duplicates.dismissedToast, 'success');
    onMoved();
  };

  const merge = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/duplicates/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          primaryId: keepId,
          duplicateId: absorbed.id,
          confirmName,
          adminPassword,
          take: taken,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The endpoint answers with a MergeError CODE, not prose — rendering
        // `body.error` put the literal token ('linked_by_mentorship') in front
        // of the admin. Every code has translated text; anything unknown falls
        // back to the generic failure line.
        const codes = t.duplicates.mergeErrors as Record<string, string>;
        const code = String(body.code ?? body.error ?? '');
        let msg = codes[code] ?? t.duplicates.failed;
        const detail = body.detail as { primaryMentorName?: string; duplicateMentorName?: string } | undefined;
        if (detail?.primaryMentorName || detail?.duplicateMentorName) {
          msg = msg
            .replace('{a}', detail.primaryMentorName ?? '')
            .replace('{b}', detail.duplicateMentorName ?? '');
        }
        setError(msg);
        return;
      }
      const counts = (body.counts ?? {}) as Record<string, number>;
      const moved = Object.values(counts).reduce((sum, n) => sum + (typeof n === 'number' ? n : 0), 0);
      onMerged(absorbed.id, moved);
    } catch {
      setError(t.duplicates.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card data-testid="duplicate-pair">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {pair.signals.map((s) => (
            <Badge key={s} variant={s === 'email' || s === 'phone' ? 'danger' : 'warning'}>
              {signalLabels[s] ?? s}
            </Badge>
          ))}
        </div>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {t.duplicates.score}: <span className="font-semibold text-gray-900 dark:text-gray-100">{pair.score}</span>
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <RecordSummary record={pair.a} />
        <RecordSummary record={pair.b} />
      </div>

      {!open ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {!dismissed && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOpen(true);
                void loadPreview();
              }}
            >
              <GitMerge className="h-4 w-4" />
              {t.duplicates.mergeAction}
            </Button>
          )}
          <Button variant="outline" size="sm" loading={moving} onClick={move} data-testid="duplicate-dismiss">
            {dismissed ? t.duplicates.restore : t.duplicates.notDuplicate}
          </Button>
        </div>
      ) : previewState !== 'ready' || !preview ? (
        <div className="mt-4 border-t border-gray-100 pt-4 dark:border-gray-800">
          {previewState === 'failed' ? <LoadErrorLine onRetry={loadPreview} /> : <SkeletonRows rows={3} />}
        </div>
      ) : (
        <div data-testid="merge-form" className="mt-4 space-y-3 border-t border-gray-100 dark:border-gray-800 pt-4">
          <h3 className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-400">
            <AlertTriangle className="h-4 w-4" /> {t.duplicates.mergeTitle}
          </h3>

          {/* Which record survives — the other one is absorbed and deleted. */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[pair.a, pair.b].map((record) => (
              <label
                key={record.id}
                className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm ${
                  keepId === record.id
                    ? 'border-blue-400 bg-blue-50 dark:bg-blue-950/40 dark:border-blue-700'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <input
                  type="radio"
                  name={`keep-${pairKey(pair)}`}
                  className="mt-0.5 flex-shrink-0"
                  checked={keepId === record.id}
                  onChange={() => {
                    setKeepId(record.id);
                    setConfirmName('');
                    setTaken([]);
                  }}
                />
                <span className="min-w-0">
                  <span className="block break-words font-medium text-gray-900 dark:text-gray-100">{record.fullName}</span>
                  <span className={`block text-xs ${keepId === record.id ? 'text-blue-700 dark:text-blue-300' : 'text-red-600 dark:text-red-400'}`}>
                    {keepId === record.id ? t.duplicates.keepLabel : t.duplicates.absorbLabel}
                    {preview.suggestedId === record.id && ` · ${t.duplicates.suggested}`}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <MergeComparison
            preview={preview}
            keepId={keepId}
            taken={taken}
            name={pairKey(pair)}
            onTake={(field, take) => setTaken((prev) => (take ? [...prev.filter((f) => f !== field), field] : prev.filter((f) => f !== field)))}
          />

          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
            {t.duplicates.mergeHint}
          </div>

          <div className="max-w-md space-y-3">
            <div>
              <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                {t.duplicates.confirmNameLabel}
              </label>
              <input
                type="text"
                data-testid="merge-confirm-name"
                value={confirmName}
                onChange={(e) => setConfirmName(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 dark:text-gray-400 mb-1">
                {t.duplicates.adminPasswordLabel}
              </label>
              <input
                type="password"
                autoComplete="current-password"
                data-testid="merge-admin-password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400" data-testid="merge-error">{error}</p>}

          <div className="flex items-center gap-2">
            <Button
              variant="danger"
              size="sm"
              loading={busy}
              disabled={confirmName.trim() !== absorbed.fullName || !adminPassword}
              onClick={merge}
            >
              {t.duplicates.confirmButton}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setOpen(false);
                setConfirmName('');
                setAdminPassword('');
                setTaken([]);
                setError('');
              }}
            >
              {t.common.cancel}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export default function DuplicatesPage() {
  const t = useT();
  const [pairs, setPairs] = useState<DuplicatePair[]>([]);
  // The scan returns up to 200 pairs; drawing all of them at once made a page
  // 54 000 px tall with 200 merge buttons (#1436). Strongest first, a page at
  // a time.
  const [shown, setShown] = useState(PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [dismissed, setDismissed] = useState(false);

  const fetchPairs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/duplicates${dismissed ? '?dismissed=1' : ''}`);
      if (!res.ok) throw new Error('scan failed');
      const data = await res.json();
      setPairs(data.pairs || []);
      setShown(PAGE_SIZE);
    } catch {
      setError(t.duplicates.failed);
    } finally {
      setLoading(false);
    }
  }, [t, dismissed]);

  useEffect(() => {
    fetchPairs();
  }, [fetchPairs]);

  // Every pair involving the absorbed record is stale once it's gone.
  const handleMerged = (absorbedId: string, movedCount: number) => {
    setPairs((prev) => prev.filter((p) => p.a.id !== absorbedId && p.b.id !== absorbedId));
    setSuccess(t.duplicates.merged.replace('{count}', String(movedCount)));
  };

  return (
    <div>
      <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.duplicates.title}</h1>
          <p className="text-gray-500 mt-1">{t.duplicates.subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => setDismissed((v) => !v)} disabled={loading} data-testid="duplicates-toggle-dismissed">
            {dismissed ? t.duplicates.showOpen : t.duplicates.showDismissed}
          </Button>
          <Button variant="outline" onClick={fetchPairs} disabled={loading} data-testid="duplicates-rescan">
            <RefreshCw className="h-4 w-4" />
            {t.duplicates.scan}
          </Button>
        </div>
      </div>

      {success && (
        <div role="status" data-testid="merge-success" className="mb-4 p-3 bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-900 rounded-lg text-green-700 dark:text-green-300 text-sm">
          {success}
        </div>
      )}

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <Card><SkeletonRows rows={6} /></Card>
      ) : pairs.length === 0 ? (
        <Card>
          <EmptyState testId="duplicates" icon={GitMerge} title={dismissed ? t.duplicates.emptyDismissed : t.duplicates.empty} />
        </Card>
      ) : (
        <div className="space-y-4">
          <p data-testid="duplicates-showing" className="text-sm text-gray-500 dark:text-gray-400">
            {t.duplicates.showing
              .replace('{shown}', String(Math.min(shown, pairs.length)))
              .replace('{total}', String(pairs.length))}
          </p>
          {pairs.slice(0, shown).map((pair) => (
            <DuplicatePairCard
              key={pairKey(pair)}
              pair={pair}
              dismissed={dismissed}
              onMerged={handleMerged}
              onMoved={() => setPairs((prev) => prev.filter((p) => pairKey(p) !== pairKey(pair)))}
            />
          ))}
          {pairs.length > shown && (
            <div className="flex justify-center">
              <Button data-testid="duplicates-show-more" variant="secondary" onClick={() => setShown((n) => n + PAGE_SIZE)}>
                {t.duplicates.showMore}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
