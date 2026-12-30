'use client';

import { useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { refundableMinor, refundOutcome, type RefundEffect } from '@/lib/affiliateRefundRule';
import { interpolate } from '@/lib/interpolate';
import { formatMinorAmount, parseMinorUnits } from '@/lib/money';
import { sendRequest } from '@/lib/sendRequest';

// "Record a refund" on a payment row (docs/affiliate-module.md § Refunds, #3475).
// The dialog says what happens to the commission before anything is written, asked
// of the same pure rule the writer applies under its lock.

export interface RefundablePayment {
  id: string;
  amountMinor: number;
  currency: string;
  externalPaymentRef: string;
  receivedAt: string;
  commission: { amountMinor: number; grossAmountMinor: number | null; status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED' } | null;
  refunds: { amountMinor: number; refundedAt: string; effect: RefundEffect; commissionMinor: number; reason: string | null }[];
}

const REASON_MAX = 500;

export function RefundDialog({ payment, today, onClose, onSaved }: { payment: RefundablePayment; today: string; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const L = t.affiliatePayments;
  const locale = useLocale();
  const toast = useToast();
  const left = refundableMinor(payment.amountMinor, payment.refunds);
  const decimal = (left / 100).toFixed(2);
  const [form, setForm] = useState({ amount: locale === 'en' ? decimal : decimal.replace('.', ','), refundedOn: today, reference: '', keep: false, reason: '' });
  const [busy, setBusy] = useState(false);

  const money = (minor: number) => formatMinorAmount(minor, payment.currency, locale);
  const parsed = parseMinorUnits(form.amount);
  const amount = parsed !== null && Number.isInteger(parsed) && parsed > 0 && parsed <= left ? parsed : null;
  const outcome = amount === null ? null : refundOutcome({ paymentMinor: payment.amountMinor, refunds: payment.refunds, commission: payment.commission }, { amountMinor: amount, keepCommission: form.keep });
  const effect =
    outcome === null
      ? interpolate(L.refundAmountRange, { amount: money(left) })
      : outcome.effect === 'KEPT'
        ? L.refundEffectKept
        : outcome.effect === 'CLAWBACK'
          ? interpolate(L.refundEffectClawback, { amount: money(outcome.commissionMinor) })
          : outcome.commission === null
            ? L.refundEffectNone
            : outcome.commission.cancelled
              ? interpolate(L.refundEffectCancelled, { amount: money(outcome.commissionMinor) })
              : interpolate(L.refundEffectReduced, { amount: money(outcome.commissionMinor), left: money(outcome.commission.amountMinor) });

  async function save() {
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/affiliate/payments/${payment.id}/refunds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountMinor: amount, refundedOn: form.refundedOn, reference: form.reference || null, keepCommission: form.keep, reason: form.reason || null }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        toast(L.refundSaved);
        onSaved();
        return;
      }
      const known = L.refundErrors as Record<string, string>;
      toast(known[body.code] ?? adminFailure(res, body, t, { fallback: L.failed }), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title={interpolate(L.refundTitle, { ref: payment.externalPaymentRef })}
      message={
        <div className="space-y-3">
          <Input
            label={L.refundAmount}
            hint={interpolate(L.refundAmountHint, { left: money(left) })}
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            data-testid="affiliate-refund-amount"
          />
          <Input type="date" label={L.refundedOn} min={payment.receivedAt.slice(0, 10)} max={today} value={form.refundedOn} onChange={(e) => setForm({ ...form, refundedOn: e.target.value })} data-testid="affiliate-refund-date" />
          <Input label={L.refundRef} hint={L.refundRefHint} maxLength={120} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} data-testid="affiliate-refund-reference" />
          <Input label={form.keep ? L.refundReasonRequired : L.refundReason} maxLength={REASON_MAX} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} data-testid="affiliate-refund-reason" />
          <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input type="checkbox" className="mt-0.5" checked={form.keep} onChange={(e) => setForm({ ...form, keep: e.target.checked })} data-testid="affiliate-refund-keep" />
            <span>
              {L.refundKeep}
              <span className="block text-xs text-gray-500">{L.refundKeepHint}</span>
            </span>
          </label>
          <p className="font-medium text-gray-900 dark:text-gray-100" role="status" data-testid="affiliate-refund-effect">{effect}</p>
          <p className="text-xs text-gray-500">{L.refundFinal}</p>
        </div>
      }
      confirmLabel={L.refundSave}
      cancelLabel={L.confirmCancel}
      loading={busy}
      confirmDisabled={amount === null || !form.refundedOn || (form.keep && form.reason.trim() === '')}
      onConfirm={() => void save()}
      onCancel={onClose}
    />
  );
}
