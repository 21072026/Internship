'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Coins, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useT, useLocale } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import {
  DEAL_VALUE_CURRENCIES,
  DEFAULT_DEAL_VALUE_CURRENCY,
  dealValueInputText,
  parseDealValueInput,
  type DealValueInputError,
} from '@/lib/dealValue';
import { isProbability, type DealForecastError } from '@/lib/dealForecast';
import { formatDate } from '@/lib/relativeTime';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { useMay } from '@/lib/adminTierClient';

export interface DealValueState {
  valueMinor: number | null;
  currency: string | null;
  source: string | null;
  /** The day the deal is expected to close, 'YYYY-MM-DD' (#4162). */
  expectedCloseOn: string | null;
  /** The chance of winning it, in whole percent. */
  probability: number | null;
}

/**
 * The ESTIMATED monthly value of one funnel record (#2422), with an editor for
 * its owner and ADMIN (GET/PUT /api/mentorship/[id]/value). Every word on it
 * says "estimated": pricing is usage-based, and this is a guess, not revenue.
 *
 * `initial` given → rendered straight away (the /sales page reads the row on the
 * server). `initial` omitted → the panel asks the route itself, and renders
 * nothing when the route says the record's vertical has no deal values (404) —
 * which is how the shared admin record page shows it for MARKETING only.
 *
 * Read first (#3803), like the trial end: once an estimate exists the panel shows
 * it as text, with "Edit" (a pencil) and "Remove estimate" side by side; the form
 * opens on Edit and closes again on Save or Cancel. With no estimate yet there is
 * nothing to read, so the form is open from the start.
 */
export function DealValuePanel({
  relationId,
  initial,
  onSaved,
  readOnly: closed = false,
}: {
  relationId: string;
  initial?: DealValueState;
  onSaved?: () => void | Promise<void>;
  /** A colleague's record read whole (#4105): the figure, no edit, clear or form. */
  readOnly?: boolean;
}) {
  // An admin tier that only reads gets the record without its controls (#4697).
  const mayWrite = useMay('relation.write');
  const readOnly = closed || !mayWrite;
  const t = useT();
  const d = t.dealValue;
  const locale = useLocale();
  const toast = useToast();
  const [state, setState] = useState<DealValueState | null>(initial ?? null);
  const [amount, setAmount] = useState(dealValueInputText(initial?.valueMinor));
  const [currency, setCurrency] = useState(initial?.currency ?? DEFAULT_DEAL_VALUE_CURRENCY);
  const [closeOn, setCloseOn] = useState(initial?.expectedCloseOn ?? '');
  const [chance, setChance] = useState(initial?.probability?.toString() ?? '');
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  // Back to reading after Save or Cancel: the keyboard returns to the pencil.
  useEffect(() => {
    if (!editing && returnFocus.current) {
      returnFocus.current = false;
      editRef.current?.focus();
    }
  }, [editing]);

  /** Puts a stored estimate into the form's fields. */
  const fill = useCallback((value: DealValueState) => {
    setAmount(dealValueInputText(value.valueMinor));
    setCurrency(value.currency ?? DEFAULT_DEAL_VALUE_CURRENCY);
    setCloseOn(value.expectedCloseOn ?? '');
    setChance(value.probability?.toString() ?? '');
  }, []);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setLoadFailed(false);
    const got = await loadJson<{ value?: DealValueState }>(`/api/mentorship/${relationId}/value`);
    if (!isLatest()) return;
    setLoadFailed(got.state === 'failed');
    const value = got.state === 'ok' ? got.data.value : null;
    if (!value) return;
    setState(value);
    fill(value);
  }, [relationId, beginRequest, fill]);
  useEffect(() => { if (!initial) void load(); }, [initial, load]);

  if (!state) return loadFailed ? <LoadErrorLine onRetry={() => void load()} testId="deal-value-load-error" /> : null;

  const message = (code: DealValueInputError | DealForecastError | undefined) => (code ? d[code] : d.saveError);

  const save = async (next: string) => {
    setError('');
    const parsed = parseDealValueInput(next);
    if (!parsed.ok) {
      setError(message(parsed.error));
      return;
    }
    const probability = chance.trim() ? Number(chance) : null;
    if (parsed.valueMinor !== null && probability !== null && !isProbability(probability)) {
      setError(d.invalid_probability);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/mentorship/${relationId}/value`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valueMinor: parsed.valueMinor, currency, expectedCloseOn: closeOn || null, probability }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = data?.code as DealValueInputError | DealForecastError | undefined;
        if (res.status === 400 && code && code in d) {
          setError(message(code));
          return;
        }
        throw new Error();
      }
      setState(data.value);
      if (data.value) fill(data.value);
      returnFocus.current = parsed.valueMinor !== null;
      setEditing(false);
      toast(parsed.valueMinor === null ? d.cleared : d.saved);
      await onSaved?.();
    } catch {
      toast(d.saveError, 'error');
    } finally {
      setSaving(false);
    }
  };

  const hasValue = state.valueMinor != null && !!state.currency;
  const formOpen = !readOnly && (!hasValue || editing);
  const cancel = () => {
    fill(state);
    setError('');
    returnFocus.current = true;
    setEditing(false);
  };

  return (
    <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="deal-value-panel">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Coins className="h-4 w-4 text-gray-500 dark:text-gray-400" />
        <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{d.title}</p>
        <span className="text-sm text-gray-700 dark:text-gray-200" data-testid="deal-value-current">
          {hasValue ? formatMinorAmount(state.valueMinor!, state.currency!, locale) : d.none}
        </span>
        {state.source === 'IMPORT' && <span className="text-xs text-gray-500 dark:text-gray-400">{d.fromImport}</span>}
        {hasValue && !editing && !readOnly && (
          <span className="ml-auto flex items-center gap-1">
            <button
              ref={editRef}
              type="button"
              aria-label={d.editLabel}
              onClick={() => setEditing(true)}
              disabled={saving}
              data-testid="deal-value-edit"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-sm text-gray-600 hover:bg-gray-100 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-blue-300"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>{d.edit}</span>
            </button>
            <Button size="sm" variant="ghost" loading={saving} onClick={() => save('')} data-testid="deal-value-clear">
              {d.clear}
            </Button>
          </span>
        )}
      </div>
      {hasValue && !formOpen && (state.expectedCloseOn || state.probability !== null) && (
        <p className="text-sm text-gray-600 dark:text-gray-300" data-testid="deal-value-forecast">
          {[
            state.expectedCloseOn && d.closesOn.replace('{date}', formatDate(state.expectedCloseOn, locale, { timeZone: 'UTC' })),
            state.probability !== null && d.chance.replace('{n}', String(state.probability)),
          ].filter(Boolean).join(' · ')}
        </p>
      )}
      {formOpen && (
        <>
          <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{d.hint}</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-44">
              <Input
                id={`deal-value-amount-${relationId}`}
                label={d.amount}
                inputMode="decimal"
                placeholder="49,90"
                value={amount}
                disabled={saving}
                autoFocus={editing}
                onChange={(e) => setAmount(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && amount.trim()) void save(amount);
                  if (e.key === 'Escape' && editing) cancel();
                }}
                data-testid="deal-value-input"
              />
            </div>
            <div className="w-28">
              <Select
                id={`deal-value-currency-${relationId}`}
                label={d.currency}
                options={DEAL_VALUE_CURRENCIES.map((c) => ({ value: c, label: c }))}
                value={currency}
                disabled={saving}
                onChange={(e) => setCurrency(e.target.value)}
                data-testid="deal-value-currency"
              />
            </div>
            <div className="w-44">
              <Input
                id={`deal-value-close-${relationId}`}
                label={d.closeDate}
                type="date"
                value={closeOn}
                disabled={saving}
                onChange={(e) => setCloseOn(e.target.value)}
                data-testid="deal-value-close"
              />
            </div>
            <div className="w-32">
              <Input
                id={`deal-value-probability-${relationId}`}
                label={d.probability}
                inputMode="numeric"
                placeholder="50"
                value={chance}
                disabled={saving}
                onChange={(e) => setChance(e.target.value)}
                data-testid="deal-value-probability"
              />
            </div>
            <Button size="sm" loading={saving} disabled={!amount.trim()} onClick={() => save(amount)} data-testid="deal-value-save">
              {d.save}
            </Button>
            {editing && (
              <Button size="sm" variant="ghost" disabled={saving} onClick={cancel} data-testid="deal-value-cancel">
                {d.cancel}
              </Button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400" data-testid="deal-value-error">{error}</p>}
    </div>
  );
}
