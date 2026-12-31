'use client';

import { useState } from 'react';
import { usePanelData } from '@/lib/usePanelData';
import { sendRequest } from '@/lib/sendRequest';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';

/**
 * "Ask for this feature": the way on from a locked feature that no listed plan
 * sells the reader (an add-on, or any feature in the product with its own price
 * list). Renders nothing for somebody who may not ask, or where nobody answers:
 * GET /api/org/feature-request decides both.
 */
export function AskForFeature({ feature, className = '' }: { feature: PremiumFeature; className?: string }) {
  const u = useT().upgrade;
  const { data } = usePanelData<{ available: boolean; open: boolean }>(`/api/org/feature-request?feature=${feature}`);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  if (!data?.available) return null;
  if (state === 'sent' || data.open) {
    return <p className={`text-sm text-green-700 dark:text-green-400 ${className}`} role="status" data-testid="ask-feature-sent">{u.featureRequested}</p>;
  }
  const ask = async () => {
    setState('sending');
    try {
      const res = await sendRequest('/api/org/feature-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feature }),
      });
      setState(res.ok ? 'sent' : 'failed');
    } catch {
      setState('failed');
    }
  };
  return (
    <div className={`space-y-2 ${className}`}>
      <p className="text-sm text-gray-600 dark:text-gray-300">{u.askForFeature}</p>
      <Button size="sm" onClick={ask} disabled={state === 'sending'} data-testid="ask-feature">
        {state === 'sending' ? u.requesting : u.requestFeature}
      </Button>
      {state === 'failed' && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{u.requestFailed}</p>}
    </div>
  );
}
