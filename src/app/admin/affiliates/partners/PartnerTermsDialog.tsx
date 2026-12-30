'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { interpolate } from '@/lib/interpolate';
import { HelpTip } from '@/components/guidance/HelpTip';
import { affiliateGuideHref } from '@/lib/affiliateGuide';
import { formatRate } from '@/lib/money';
import { sendRequest } from '@/lib/sendRequest';
import { useConfirm } from '@/components/ui/ConfirmProvider';

// A partner's dated commission terms (#4075): the list, and adding / removing a
// period. The rules (who may start when, what a period changes) are the server's
// (src/lib/affiliatePartnerTermsRule.ts); this dialog only shows its answers.

type Kind = 'STANDARD' | 'SPECIAL';
type Counter = 'CONTINUE' | 'RESTART' | 'RESUME';
interface TermsRow {
  id: string;
  effectiveFrom: string;
  kind: Kind;
  percentBps: number | null;
  switchAtCustomer: number | null;
  windowMonths: number | null;
  counter: Counter;
  removable: boolean;
}
interface TermsList {
  rows: TermsRow[];
  earliestFrom: string | null;
  plan: { percentBps: number; switchAtCustomer: number | null; windowMonths: number | null } | null;
}

const percentText = (bps: number, locale: string) => {
  const s = String(bps / 100);
  return locale === 'en' ? s : s.replace('.', ',');
};
function parsePercentBps(text: string): number | null | typeof NaN {
  const v = text.trim();
  if (v === '') return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}
function parseOptionalInt(text: string): number | null | typeof NaN {
  const v = text.trim();
  if (v === '') return null;
  return /^\d+$/.test(v) ? Number(v) : NaN;
}

export function PartnerTermsDialog({ partnerId, partnerName, canWrite, onClose }: { partnerId: string; partnerName: string; canWrite: boolean; onClose: () => void }) {
  const t = useT();
  const confirm = useConfirm();
  const L = t.affiliatePartners;
  const locale = useLocale();
  const toast = useToast();
  const ref = useModalFocus<HTMLDivElement>(true, onClose);
  const [list, setList] = useState<TermsList | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issues, setIssues] = useState<Set<string>>(new Set());
  const [form, setForm] = useState({ effectiveFrom: '', kind: 'SPECIAL' as Kind, percent: '', switchAt: '', windowMonths: '', counter: 'CONTINUE' as Counter });

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/affiliate/partners/${partnerId}/terms`).catch(() => null);
    if (!res?.ok) {
      setFailed(true);
      return;
    }
    const body = (await res.json()) as TermsList;
    setList(body);
    setForm((f) => (f.effectiveFrom === '' && body.earliestFrom ? { ...f, effectiveFrom: body.earliestFrom } : f));
  }, [partnerId]);
  useEffect(() => {
    void load();
  }, [load]);

  const plan = list?.plan ?? null;
  const day = (ymd: string) => formatDate(`${ymd}T12:00:00Z`, locale, { timeZone: 'UTC' });
  const values = (r: Pick<TermsRow, 'kind' | 'percentBps' | 'switchAtCustomer' | 'windowMonths'>) => {
    const bps = r.kind === 'SPECIAL' ? (r.percentBps ?? plan?.percentBps ?? 0) : (plan?.percentBps ?? 0);
    const n = r.kind === 'SPECIAL' ? (r.switchAtCustomer ?? plan?.switchAtCustomer ?? null) : (plan?.switchAtCustomer ?? null);
    const w = r.kind === 'SPECIAL' ? (r.windowMonths ?? plan?.windowMonths ?? null) : (plan?.windowMonths ?? null);
    if (n === null || bps <= 0) return L.termsNoPercent;
    return interpolate(L.termsValues, {
      percent: percentText(bps, locale),
      n: String(n),
      window: w === null ? L.termsWindowNone : interpolate(L.termsWindowMonths, { n: String(w) }),
    });
  };

  async function add() {
    const percentBps = form.kind === 'SPECIAL' ? parsePercentBps(form.percent) : null;
    const switchAtCustomer = form.kind === 'SPECIAL' ? parseOptionalInt(form.switchAt) : null;
    const windowMonths = form.kind === 'SPECIAL' ? parseOptionalInt(form.windowMonths) : null;
    const local = new Set<string>();
    if (Number.isNaN(percentBps)) local.add('percentBps');
    if (Number.isNaN(switchAtCustomer)) local.add('switchAtCustomer');
    if (Number.isNaN(windowMonths)) local.add('windowMonths');
    if (local.size > 0) {
      setIssues(local);
      return;
    }
    setBusy(true);
    setIssues(new Set());
    try {
      const res = await sendRequest(`/api/admin/affiliate/partners/${partnerId}/terms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ effectiveFrom: form.effectiveFrom, kind: form.kind, counter: form.counter, percentBps, switchAtCustomer, windowMonths }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(L.termsAdded);
        setForm({ ...form, percent: '', switchAt: '', windowMonths: '' });
        await load();
        return;
      }
      if (body.code === 'busy') {
        toast(L.termsErrBusy, 'error');
        return;
      }
      const codes: { field: string; code: string }[] = body.issues ?? [];
      setIssues(new Set(codes.map((i) => i.field)));
      const first = codes[0]?.code;
      toast(first === 'past' ? L.termsErrPast : first === 'duplicate' ? L.termsErrDuplicate : first === 'combination' ? L.termsErrCombination : first === 'changes_past' ? L.termsErrChangesPast : L.invalid, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string, from: string) {
    if (!(await confirm({ message: interpolate(L.termsRemoveConfirm, { date: day(from) }), confirmLabel: L.termsRemove, danger: true }))) return;
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/partners/${partnerId}/terms/${id}`, { method: 'DELETE' });
      const body = res.ok ? null : await res.json().catch(() => ({}));
      if (res.ok) toast(L.termsRemoved);
      else toast(body?.code === 'not_removable' ? L.termsErrLocked : body?.code === 'busy' ? L.termsErrBusy : L.invalid, 'error');
      await load();
    } finally {
      setBusy(false);
    }
  }

  const err = (field: string) => (issues.has(field) ? L.invalid : undefined);

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="affiliate-terms-title"
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
        data-testid="affiliate-terms-dialog"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="affiliate-terms-title" className="flex items-center gap-1 text-base font-semibold text-gray-900 dark:text-gray-100">
            {interpolate(L.termsTitle, { partner: partnerName })}
            <HelpTip helpKey="affiliateTerms" moreHref={affiliateGuideHref('terms')} />
          </h2>
          <Button type="button" size="sm" variant="ghost" onClick={onClose} data-testid="affiliate-terms-close">
            {L.cancel}
          </Button>
        </div>
        <p className="mb-3 text-sm text-gray-600 dark:text-gray-400">{L.termsHint}</p>

        {failed && <p className="text-sm text-red-600" role="alert">{L.invalid}</p>}
        {list && (
          <ul className="mb-4 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700" data-testid="affiliate-terms-list">
            <li className="px-3 py-2 text-gray-600 dark:text-gray-400">
              <span className="font-medium text-gray-900 dark:text-gray-100">{L.termsBefore}</span> {values({ kind: 'STANDARD', percentBps: null, switchAtCustomer: null, windowMonths: null })}
            </li>
            {list.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" data-testid="affiliate-terms-row">
                <span className="text-gray-700 dark:text-gray-300">
                  <span className="font-medium text-gray-900 dark:text-gray-100">{interpolate(L.termsFrom, { date: day(r.effectiveFrom) })}</span>{' '}
                  {L[`termsKind${r.kind}`]}: {values(r)} <span className="text-gray-500">{L[`termsCounter${r.counter}`]}</span>
                </span>
                {canWrite && r.removable && (
                  <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void remove(r.id, r.effectiveFrom)} data-testid="affiliate-terms-remove">
                    {L.termsRemove}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {canWrite && list && (
          <div className="space-y-3 rounded-lg border border-violet-200 bg-violet-50 p-4 dark:border-violet-800" data-testid="affiliate-terms-form">
            <p className="text-sm font-medium text-violet-900 dark:text-violet-200">{L.termsAddTitle}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                type="date"
                label={L.termsEffectiveFrom}
                hint={list.earliestFrom ? interpolate(L.termsEarliest, { date: day(list.earliestFrom) }) : undefined}
                value={form.effectiveFrom}
                min={list.earliestFrom ?? undefined}
                error={err('effectiveFrom')}
                onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
                data-testid="affiliate-terms-from"
              />
              <Select
                label={L.termsKind}
                labelAside={<HelpTip helpKey="affiliateTermsKind" moreHref={affiliateGuideHref('terms')} />}
                value={form.kind}
                onChange={(e) => {
                  const kind = e.target.value as Kind;
                  // RESUME resumes the programme count: a special period cannot carry it.
                  setForm({ ...form, kind, counter: kind === 'SPECIAL' && form.counter === 'RESUME' ? 'CONTINUE' : form.counter });
                }}
                options={[
                  { value: 'SPECIAL', label: L.termsKindSPECIAL },
                  { value: 'STANDARD', label: L.termsKindSTANDARD },
                ]}
                data-testid="affiliate-terms-kind"
              />
              <Select
                label={L.termsCounter}
                labelAside={<HelpTip helpKey="affiliateTermsCounter" align="right" moreHref={affiliateGuideHref('terms')} />}
                value={form.counter}
                onChange={(e) => setForm({ ...form, counter: e.target.value as Counter })}
                options={[
                  { value: 'CONTINUE', label: L.termsCounterCONTINUE },
                  { value: 'RESTART', label: L.termsCounterRESTART },
                  ...(form.kind === 'STANDARD' ? [{ value: 'RESUME', label: L.termsCounterRESUME }] : []),
                ]}
                data-testid="affiliate-terms-counter"
              />
            </div>
            {form.kind === 'SPECIAL' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  label={L.termsPercent}
                  labelAside={<HelpTip helpKey="affiliateTermsPercent" moreHref={affiliateGuideHref('terms')} />}
                  inputMode="decimal"
                  hint={plan ? interpolate(L.termsInherit, { value: formatRate(plan.percentBps / 100, locale, 2) }) : undefined}
                  value={form.percent}
                  error={err('percentBps')}
                  onChange={(e) => setForm({ ...form, percent: e.target.value })}
                  data-testid="affiliate-terms-percent"
                />
                <Input
                  label={L.termsSwitchAt}
                  labelAside={<HelpTip helpKey="affiliateTermsSwitch" moreHref={affiliateGuideHref('terms')} />}
                  inputMode="numeric"
                  hint={plan?.switchAtCustomer ? interpolate(L.termsInherit, { value: String(plan.switchAtCustomer) }) : undefined}
                  value={form.switchAt}
                  error={err('switchAtCustomer')}
                  onChange={(e) => setForm({ ...form, switchAt: e.target.value })}
                  data-testid="affiliate-terms-switch"
                />
                <Input
                  label={L.termsWindow}
                  labelAside={<HelpTip helpKey="affiliateTermsWindow" align="right" moreHref={affiliateGuideHref('terms')} />}
                  inputMode="numeric"
                  hint={plan ? interpolate(L.termsInherit, { value: plan.windowMonths === null ? L.termsWindowNone : String(plan.windowMonths) }) : undefined}
                  value={form.windowMonths}
                  error={err('windowMonths')}
                  onChange={(e) => setForm({ ...form, windowMonths: e.target.value })}
                  data-testid="affiliate-terms-window"
                />
              </div>
            )}
            <p className="text-xs text-violet-800 dark:text-violet-300">{L[`termsCounterHint${form.counter}`]}</p>
            <Button type="button" disabled={busy || form.effectiveFrom === ''} onClick={() => void add()} data-testid="affiliate-terms-add">
              {L.termsAdd}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
