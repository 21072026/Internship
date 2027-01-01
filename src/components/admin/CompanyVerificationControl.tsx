'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/Badge';
import { useT } from '@/i18n/client';
import { availableVerificationActions, type VerificationAction } from '@/lib/companyVerification';
import { useAskText } from '@/components/ui/ConfirmProvider';
import { sendRequest } from '@/lib/sendRequest';
import { May } from '@/lib/adminTierClient';

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'default'> = {
  VERIFIED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
};

/** The badge colour of a verification status. */
export const verificationVariant = (status: string) => STATUS_VARIANT[status] ?? 'default';

const NEEDS_REASON: ReadonlySet<VerificationAction> = new Set(['reject', 'suspend']);

/** One decision on a company, asked for its reason where the company is told one. */
export function useVerificationAct(companyId: string, onChanged: () => void | Promise<void>) {
  const v = useT().companiesPage.verification;
  const askText = useAskText();
  const [busy, setBusy] = useState(false);
  /** What went wrong, or null: done, or not answered. */
  const act = async (action: VerificationAction): Promise<string | null> => {
    let body: { action: VerificationAction; reason?: string } = { action };
    if (NEEDS_REASON.has(action)) {
      const typed = await askText({ label: v.reasonPrompt, confirmLabel: v.actions[action] });
      if (!typed) return null;
      body = { action, reason: typed };
    }
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/companies/${companyId}/verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        return data?.code === 'state_conflict' ? v.conflict : v.refused;
      }
      await onChanged();
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { act, busy };
}

// The employer-verification badge and the admin's decision buttons, on a company's
// card and its page (#1865). A VERIFIED company, the normal case, draws nothing:
// suspending it is in its menu (<CompanyActions>). Whether a move is allowed is
// decided by POST /api/admin/companies/[id]/verification; the buttons only offer
// the same list (`availableVerificationActions()`).
export function CompanyVerificationControl({
  companyId,
  status,
  reason,
  onChanged,
}: {
  companyId: string;
  status: string;
  reason?: string | null;
  /** Left out, the page is read again. */
  onChanged?: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const v = t.companiesPage.verification;
  const { act, busy } = useVerificationAct(companyId, onChanged ?? (() => router.refresh()));
  const [message, setMessage] = useState<string | null>(null);

  if (status === 'VERIFIED') return null;
  const actions = availableVerificationActions(status);
  return (
    <div className="mb-3 space-y-2" data-testid={`company-verification-${companyId}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={verificationVariant(status)} data-testid={`company-verification-status-${companyId}`}>
          {v.statuses[status as keyof typeof v.statuses] ?? status}
        </Badge>
        {actions.map((action) => (
          <May key={action} permission="company.write"><button
            type="button"
            disabled={busy}
            onClick={() => { setMessage(null); void act(action).then(setMessage); }}
            data-testid={`company-verification-${action}-${companyId}`}
            className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-100 disabled:opacity-50"
          >
            {v.actions[action]}
          </button></May>
        ))}
      </div>
      {reason && <p className="text-xs text-gray-500">{v.reasonLabel}: {reason}</p>}
      {message && <p role="alert" className="text-xs text-red-600">{message}</p>}
    </div>
  );
}
