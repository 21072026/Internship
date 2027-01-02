'use client';

import { SaveMessage, type SaveResult } from '@/components/ui/SaveMessage';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useT } from '@/i18n/client';
import { sendRequest } from '@/lib/sendRequest';
import { useRefusal } from '@/hooks/useRefusal';

// An organization's impersonation policy (#1586) on /admin/organizations.
// Reads and writes /api/admin/organizations/[id]/impersonation-policy; the
// enforcement is server-side (the start route and one middleware refusal),
// this card only sets the value.

const POLICIES = ['full', 'read_only', 'off'] as const;

export function ImpersonationPolicyCard({ orgId }: { orgId: string }) {
  const t = useT();
  const o = t.organizations;
  const [policy, setPolicy] = useState<string>('full');
  const [msg, setMsg] = useState<SaveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const refusal = useRefusal();
  const api = `/api/admin/organizations/${encodeURIComponent(orgId)}/impersonation-policy`;

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await sendRequest(api);
    if (res.ok) setPolicy((await res.json()).policy);
  }, [api, orgId]);
  useEffect(() => {
    setMsg(null);
    load();
  }, [load]);

  const save = async (next: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await sendRequest(api, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ policy: next }) });
      if (res.ok) {
        setPolicy(next);
        setMsg({ ok: true, text: o.impersonationSaved });
      } else setMsg({ ok: false, text: await refusal(res, o.impersonationSaveFailed) });
    } finally {
      setBusy(false);
    }
  };

  const label = (p: string) => (p === 'full' ? o.impersonationFull : p === 'read_only' ? o.impersonationReadOnly : o.impersonationOff);
  const hint = (p: string) => (p === 'full' ? o.impersonationFullHint : p === 'read_only' ? o.impersonationReadOnlyHint : o.impersonationOffHint);

  return (
    <Card className="mb-6 max-w-2xl" data-testid="impersonation-policy-card">
      <CardHeader><CardTitle>{o.impersonationTitle}</CardTitle></CardHeader>
      <p className="mb-3 text-sm text-gray-500">{o.impersonationHint}</p>
      <div className="space-y-2 text-sm" role="radiogroup" aria-label={o.impersonationTitle}>
        {POLICIES.map((p) => (
          <label key={p} className="flex items-start gap-2">
            <input type="radio" name="impersonation-policy" data-testid={`impersonation-policy-${p}`} className="mt-1" checked={policy === p} disabled={busy} onChange={() => save(p)} />
            <span>
              {label(p)}
              <span className="block text-xs text-gray-500">{hint(p)}</span>
            </span>
          </label>
        ))}
      </div>
      <SaveMessage result={msg} />
    </Card>
  );
}
