'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { Input } from '@/components/ui/Input';
import { ListCapNote } from '@/components/ui/ListCapNote';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { OFFER_CURRENCIES } from '@/lib/compensation';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { PROGRAM_COST_CATEGORIES, formatMinor } from '@/lib/roi';
import { amountText, monthOf, parseCostAmount } from '@/lib/programCostForm';
import { sendRequest } from '@/lib/sendRequest';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useSave } from '@/lib/useSave';

// The cost lines behind the ROI report's "Cost by category" (#4364), and the
// only screen that writes them. The list covers the same dates and cohort as
// the report above it. It is not part of the printed page.

/** The list's own size; the route's default is the same. */
const COST_LINES = 100;

interface CostLine {
  id: string;
  cohortId: string | null;
  category: string;
  label: string;
  amountMinor: number;
  currency: string;
  periodStart: string;
  periodEnd: string;
  note: string | null;
}

interface Draft {
  id: string | null;
  category: string;
  label: string;
  amount: string;
  currency: string;
  periodStart: string;
  periodEnd: string;
  cohortId: string;
  note: string;
}

interface Props {
  from: string;
  to: string;
  cohortId: string;
  cohorts: { id: string; name: string }[];
  /** What a new line starts in. */
  currency: string;
  canEdit: boolean;
  /** A line was written: the figures above are out of date. */
  onChanged: () => void;
}

export function ProgramCostPanel({ from, to, cohortId, cohorts, currency, canEdit, onChanged }: Props) {
  const t = useT();
  const locale = useLocale();
  const c = t.roi.costLines;
  const confirm = useConfirm();
  const toast = useToast();
  const save = useSave();
  const [state, setState] = useState<LoadState>('loading');
  const [lines, setLines] = useState<CostLine[]>([]);
  const [limit, setLimit] = useState(COST_LINES);
  const [hasMore, setHasMore] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    const params = new URLSearchParams({ from, to, limit: String(limit) });
    if (cohortId) params.set('cohortId', cohortId);
    const res = await loadJson<{ costs: CostLine[]; hasMore: boolean }>(`/api/admin/program-costs?${params}`);
    if (!isLatest()) return;
    if (res.state !== 'ok') {
      setState('failed');
      return;
    }
    setLines(res.data.costs);
    setHasMore(res.data.hasMore);
    setState('ready');
  }, [from, to, cohortId, limit, beginRequest]);
  useEffect(() => {
    void load();
  }, [load]);

  const openId = draft ? draft.id ?? 'new' : null;
  useEffect(() => {
    if (openId) formRef.current?.querySelector<HTMLElement>('input, select')?.focus();
  }, [openId]);

  const categoryLabel = (key: string) => (t.roi.categories as Record<string, string>)[key] ?? key;
  const cohortName = (id: string | null) => (id ? cohorts.find((x) => x.id === id)?.name ?? '—' : c.wholeProgramme);
  const day = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const startNew = () => {
    setError('');
    // The month the report ends in, so the new line lands in the dates on screen.
    const month = monthOf(to);
    setDraft({ id: null, category: 'PLATFORM', label: '', amount: '', currency, periodStart: month.start, periodEnd: month.end, cohortId, note: '' });
  };
  const startEdit = (line: CostLine) => {
    setError('');
    setDraft({
      id: line.id,
      category: line.category,
      label: line.label,
      amount: amountText(line.amountMinor, line.currency, locale),
      currency: line.currency,
      periodStart: line.periodStart.slice(0, 10),
      periodEnd: line.periodEnd.slice(0, 10),
      cohortId: line.cohortId ?? '',
      note: line.note ?? '',
    });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft || saving) return;
    const amountMinor = parseCostAmount(draft.amount, draft.currency);
    if (amountMinor === null) return setError(c.amountInvalid);
    if (draft.periodStart > draft.periodEnd) return setError(c.periodInvalid);
    setError('');
    setSaving(true);
    const res = await sendRequest('/api/admin/program-costs', {
      method: draft.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(draft.id ? { id: draft.id } : {}),
        category: draft.category,
        label: draft.label.trim(),
        amountMinor,
        currency: draft.currency,
        periodStart: draft.periodStart,
        periodEnd: draft.periodEnd,
        cohortId: draft.cohortId || null,
        note: draft.note.trim() || null,
      }),
    });
    setSaving(false);
    if (!res.ok) return setError(apiFailure(res, await res.json().catch(() => null), t));
    // A line the report's dates or cohort leave out is saved but not listed here.
    const shown = draft.periodStart <= to && draft.periodEnd >= from && (!cohortId || draft.cohortId === cohortId);
    toast(shown ? c.saved : c.savedElsewhere, 'success');
    setDraft(null);
    void load();
    onChanged();
  };

  const remove = async (line: CostLine) => {
    if (!(await confirm({ message: c.deleteConfirm.replace('{label}', () => line.label), confirmLabel: t.common.delete, danger: true }))) return;
    const res = await save('/api/admin/program-costs', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: line.id }),
    });
    if (!res.ok) return;
    if (draft?.id === line.id) setDraft(null);
    void load();
    onChanged();
  };

  const options = (known: readonly string[], current: string) => (known.includes(current) ? known : [...known, current]);

  return (
    <section className="no-print mb-6 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900" data-testid="cost-lines">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold text-gray-900 dark:text-gray-100">{c.title}</h2>
          <p className="text-xs text-gray-500">{c.intro}</p>
        </div>
        {canEdit && !draft && (
          <Button type="button" size="sm" onClick={startNew} data-testid="cost-add">
            <Plus className="mr-1 h-4 w-4" /> {c.add}
          </Button>
        )}
      </div>

      {draft && (
        <form ref={formRef} onSubmit={submit} className="mb-4 rounded-xl border border-gray-200 p-3 dark:border-gray-800" data-testid="cost-form">
          <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-gray-100">{draft.id ? c.editTitle : c.add}</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <Input id="cost-label" label={c.label} required maxLength={200} value={draft.label} onChange={(e) => set({ label: e.target.value })} data-testid="cost-label" />
            </div>
            <Select
              id="cost-category"
              label={c.category}
              value={draft.category}
              onChange={(e) => set({ category: e.target.value })}
              options={options(PROGRAM_COST_CATEGORIES, draft.category).map((k) => ({ value: k, label: categoryLabel(k) }))}
              data-testid="cost-category"
            />
            <Select
              id="cost-cohort"
              label={t.roi.screen.cohort}
              value={draft.cohortId}
              onChange={(e) => set({ cohortId: e.target.value })}
              options={[{ value: '', label: c.wholeProgramme }, ...cohorts.map((x) => ({ value: x.id, label: x.name }))]}
              data-testid="cost-cohort"
            />
            <Input id="cost-amount" label={c.amount} hint={c.amountHint} required inputMode="text" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="cost-amount" />
            <Select
              id="cost-currency"
              label={t.roi.screen.currency}
              value={draft.currency}
              onChange={(e) => set({ currency: e.target.value })}
              options={options(OFFER_CURRENCIES, draft.currency).map((k) => ({ value: k, label: k }))}
              data-testid="cost-currency"
            />
            <Input id="cost-start" type="date" label={c.periodStart} required value={draft.periodStart} onChange={(e) => set({ periodStart: e.target.value })} data-testid="cost-start" />
            <Input id="cost-end" type="date" label={c.periodEnd} required min={draft.periodStart} value={draft.periodEnd} onChange={(e) => set({ periodEnd: e.target.value })} data-testid="cost-end" />
            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="cost-note" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{c.note}</label>
              <Textarea id="cost-note" rows={2} maxLength={2000} value={draft.note} onChange={(e) => set({ note: e.target.value })} data-testid="cost-note" />
            </div>
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400" data-testid="cost-error">{error}</p>}
          <div className="mt-3 flex gap-2">
            <Button type="submit" size="sm" loading={saving} data-testid="cost-save">{t.common.save}</Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>{t.common.cancel}</Button>
          </div>
        </form>
      )}

      {state === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="cost-lines-error" />}
      {state === 'loading' && <p className="text-sm text-gray-500">{t.common.loading}</p>}
      {state === 'ready' && lines.length === 0 && <p className="text-sm text-gray-500" data-testid="cost-lines-empty">{t.roi.noCosts}</p>}
      {state === 'ready' && lines.length > 0 && (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {lines.map((line) => (
            <li key={line.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm" data-testid={`cost-line-${line.id}`}>
              <div className="min-w-0 flex-1 basis-56">
                <p className="break-words font-medium text-gray-900 dark:text-gray-100">{line.label}</p>
                <p className="text-xs text-gray-500">
                  {categoryLabel(line.category)} · {day(line.periodStart)} – {day(line.periodEnd)} · {cohortName(line.cohortId)}
                </p>
                {line.note && <p className="whitespace-pre-wrap break-words text-xs text-gray-500">{line.note}</p>}
              </div>
              <span className="whitespace-nowrap font-medium text-gray-900 dark:text-gray-100">{formatMinor(line.amountMinor, line.currency, locale)}</span>
              {canEdit && (
                <span className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(line)} aria-label={`${t.common.edit}: ${line.label}`} data-testid={`cost-edit-${line.id}`}>{t.common.edit}</Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => void remove(line)} aria-label={`${t.common.delete}: ${line.label}`} data-testid={`cost-delete-${line.id}`}>{t.common.delete}</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {state === 'ready' && <ListCapNote hasMore={hasMore} limit={limit} step={COST_LINES} onLimit={setLimit} />}
    </section>
  );
}
