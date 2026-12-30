'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import type { DebtorRow, RepaymentRow } from '@/lib/affiliateDebt';
import { REPAYMENT_DAYS } from '@/lib/affiliateRefundRule';
import { interpolate } from '@/lib/interpolate';
import { formatMinorAmount, parseMinorUnits } from '@/lib/money';
import { formatDate } from '@/lib/relativeTime';
import { sendRequest } from '@/lib/sendRequest';

// What partners owe for refunded commissions (docs/affiliate-module.md § Refunds,
// #3475): payouts deduct it by themselves; here the admin asks for a transfer,
// records it, or gives the debt up. Nothing is shown while nobody owes anything
// and nobody ever repaid. A request is mailed, so the mail is shown before it goes.

type Kind = 'request' | 'repaid' | 'writeOff' | 'withdraw';
interface Preview {
  mail: { to: string; subject: string; lines: string[] } | null;
}
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function PartnerDebts({ version, onChanged }: { version: unknown; onChanged: () => void }) {
  const L = useT().affiliateDebts;
  const locale = useLocale();
  const [data, setData] = useState<{ debtors: DebtorRow[]; repayments: RepaymentRow[]; canWrite: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<{ kind: Kind; row: DebtorRow } | null>(null);

  const load = useCallback(async () => {
    const res = await sendRequest('/api/admin/affiliate/debts');
    setFailed(!res.ok);
    if (res.ok) setData(await res.json());
  }, []);
  // `version`: the payout list was loaded again, and a payout may have settled debt.
  useEffect(() => {
    void load();
  }, [load, version]);

  if (failed) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">{L.loadFailed}</p>
        <Button type="button" size="sm" variant="ghost" onClick={() => void load()}>{L.retry}</Button>
      </Card>
    );
  }
  if (!data || (data.debtors.length === 0 && data.repayments.length === 0)) return null;
  const day = (iso: string) => formatDate(iso, locale, { timeZone: 'UTC' });

  return (
    <Card id="debts" data-testid="affiliate-debts">
      <CardHeader>
        <CardTitle>{L.title}</CardTitle>
        <p className="text-sm text-gray-600 dark:text-gray-400">{L.hint}</p>
      </CardHeader>
      {data.debtors.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-400">{L.none}</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {data.debtors.map((r) => (
            <li key={r.partner.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`affiliate-debt-${r.partner.code}`}>
              <div className="text-sm">
                <p className="font-medium text-gray-900 dark:text-gray-100">
                  {r.partner.displayName} <span className="font-mono text-xs text-gray-500">{r.partner.code}</span>
                  {r.partner.status === 'TERMINATED' && <span className="ml-2 text-xs font-normal text-gray-500">{L.ended}</span>}
                </p>
                <p className="text-gray-700 dark:text-gray-300">{interpolate(L.owes, { amount: formatMinorAmount(r.openMinor, r.currency, locale) })}</p>
                {r.request && (
                  <p className="text-gray-600 dark:text-gray-400" data-testid="affiliate-debt-request">
                    {interpolate(L.requested, { amount: formatMinorAmount(r.request.openMinor, r.request.currency, locale), due: day(r.request.dueAt) })}
                    {r.request.overdue && <Badge variant="danger" className="ml-2">{L.overdue}</Badge>}
                  </p>
                )}
              </div>
              {data.canWrite && (
                <div className="flex flex-wrap gap-2">
                  {r.request ? (
                    <Button type="button" size="sm" variant="ghost" onClick={() => setOpen({ kind: 'withdraw', row: r })} data-testid="affiliate-debt-withdraw">{L.withdraw}</Button>
                  ) : (
                    <Button type="button" size="sm" variant="secondary" onClick={() => setOpen({ kind: 'request', row: r })} data-testid="affiliate-debt-ask">{L.request}</Button>
                  )}
                  <Button type="button" size="sm" variant="secondary" onClick={() => setOpen({ kind: 'repaid', row: r })} data-testid="affiliate-debt-repaid">{L.repaid}</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setOpen({ kind: 'writeOff', row: r })} data-testid="affiliate-debt-write-off">{L.writeOff}</Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {data.repayments.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-1 text-sm font-medium text-gray-900 dark:text-gray-100">{L.repayments}</h3>
          <ul className="space-y-1 text-sm text-gray-700 dark:text-gray-300" data-testid="affiliate-repayments">
            {data.repayments.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-x-3">
                <span>{day(r.receivedAt)}</span>
                <span>{r.partner.displayName}</span>
                <span className="font-medium">{formatMinorAmount(r.amountMinor, r.currency, locale)}</span>
                <span className="font-mono text-gray-500">{r.bankReference}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && (
        <DebtDialog
          key={`${open.kind}-${open.row.partner.id}`}
          kind={open.kind}
          row={open.row}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            void load();
            onChanged();
          }}
        />
      )}
    </Card>
  );
}

function DebtDialog({ kind, row, onClose, onSaved }: { kind: Kind; row: DebtorRow; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const L = t.affiliateDebts;
  const locale = useLocale();
  const toast = useToast();
  // A repayment usually brings what was asked for.
  const suggested = ((kind === 'repaid' ? (row.request?.openMinor ?? row.openMinor) : row.openMinor) / 100).toFixed(2);
  const today = localDay(new Date());
  const [form, setForm] = useState(() => ({
    amount: locale === 'en' ? suggested : suggested.replace('.', ','),
    day: kind === 'request' ? localDay(new Date(Date.now() + REPAYMENT_DAYS * 24 * 60 * 60 * 1000)) : today,
    text: '',
  }));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);

  const money = (minor: number) => formatMinorAmount(minor, row.currency, locale);
  const parsed = parseMinorUnits(form.amount);
  const amountMinor = parsed !== null && Number.isInteger(parsed) && parsed > 0 && parsed <= row.openMinor ? parsed : null;
  const name = row.partner.displayName;

  async function post(body: object) {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/debts/${row.partner.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const answer = await res.json().catch(() => ({}));
      if (res.ok) return answer;
      toast((L.errors as Record<string, string>)[answer.code] ?? adminFailure(res, answer, t, { fallback: L.failed }), 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (kind === 'request' && !preview) {
      const answer = await post({ action: 'preview', amountMinor, dueOn: form.day, instructions: form.text || null });
      if (answer) setPreview(answer);
      return;
    }
    const answer = await post(
      kind === 'request'
        ? { action: 'request', amountMinor, dueOn: form.day, instructions: form.text || null }
        : kind === 'repaid'
          ? { action: 'repaid', amountMinor, receivedOn: form.day, bankReference: form.text }
          : kind === 'writeOff'
            ? { action: 'writeOff', amountMinor: row.openMinor, reason: form.text }
            : { action: 'withdraw' },
    );
    if (!answer) return;
    toast({ request: L.requestSaved, repaid: L.repaidSaved, writeOff: L.writeOffSaved, withdraw: L.withdrawSaved }[kind]);
    onSaved();
  }

  const amountField = <Input label={L.amount} hint={interpolate(L.amountHint, { amount: money(row.openMinor) })} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} data-testid="affiliate-debt-amount" />;
  const message =
    kind === 'withdraw' ? (
      L.withdrawMessage
    ) : kind === 'writeOff' ? (
      <div className="space-y-3">
        <p>{interpolate(L.writeOffMessage, { amount: money(row.openMinor), name })}</p>
        <Input label={L.reason} hint={L.reasonHint} maxLength={500} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} data-testid="affiliate-debt-reason" />
      </div>
    ) : kind === 'repaid' ? (
      <div className="space-y-3">
        {amountField}
        <Input type="date" label={L.receivedOn} max={today} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} />
        <Input label={L.bankReference} maxLength={120} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} data-testid="affiliate-debt-reference" />
      </div>
    ) : preview ? (
      <div className="space-y-3" data-testid="affiliate-debt-preview">
        {preview.mail ? (
          <>
            <p>{interpolate(L.previewTo, { to: preview.mail.to })}</p>
            <div className="space-y-2 rounded-lg border border-gray-200 p-3 text-gray-900 dark:border-gray-700 dark:text-gray-100">
              <p className="font-medium">{preview.mail.subject}</p>
              {preview.mail.lines.map((l, i) => <p key={i} className="whitespace-pre-line">{l}</p>)}
            </div>
          </>
        ) : (
          <p>{L.previewNobody}</p>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={() => setPreview(null)}>{L.edit}</Button>
      </div>
    ) : (
      <div className="space-y-3">
        {amountField}
        <Input type="date" label={L.dueOn} min={today} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} />
        <Input label={L.instructions} hint={L.instructionsHint} maxLength={500} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} data-testid="affiliate-debt-instructions" />
      </div>
    );
  const ready = kind === 'withdraw' || (kind === 'writeOff' ? form.text.trim() !== '' : amountMinor !== null && form.day !== '' && (kind === 'request' || form.text.trim() !== ''));

  return (
    <ConfirmDialog
      open
      title={interpolate({ request: L.requestTitle, repaid: L.repaidTitle, writeOff: L.writeOffTitle, withdraw: L.withdrawTitle }[kind], { name })}
      message={message}
      confirmLabel={kind === 'request' ? (!preview ? L.next : preview.mail ? L.requestAndSend : L.requestOnly) : { repaid: L.repaidSave, writeOff: L.writeOffSave, withdraw: L.withdraw }[kind]}
      cancelLabel={L.cancel}
      loading={busy}
      confirmDisabled={!ready}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    />
  );
}
