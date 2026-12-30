'use client';
import { useCallback, useEffect, useState } from 'react';
import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';

export function SubscriberAction({ token, action }: { token: string; action: 'confirm' | 'unsubscribe' }) {
  const t = useT().interest;
  const confirming = action === 'confirm';
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>(confirming ? 'idle' : 'busy');
  const apply = useCallback(async () => {
    setState('busy');
    try {
      const res = await fetch(confirming ? '/api/subscribe/confirm' : `/api/subscribe/unsubscribe?t=${encodeURIComponent(token)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
      });
      setState(res.ok ? 'done' : 'failed');
    } catch { setState('failed'); }
  }, [confirming, token]);
  useEffect(() => {
    // Like /u/<token>: a human's browser applies opt-out, a GET scanner doesn't.
    if (!confirming) void apply();
  }, [confirming, apply]);

  const title = confirming ? t.confirmSubject : t.unsubscribe;
  const text = state === 'done' ? (confirming ? t.confirmDone : t.actionDone)
    : state === 'failed' ? t.failed
    : confirming ? t.confirmAsk : t.working;
  const link = 'inline-flex min-h-11 items-center text-blue-600 hover:underline dark:text-blue-400';
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{title}</h1>
      <p role="status" className="my-4 text-gray-600 dark:text-gray-300">{text}</p>
      {state === 'done' ? (
        <p className="flex flex-wrap justify-center gap-x-5 text-sm">
          <Link href="/" className={link}>{t.toHome}</Link>
          {confirming && <Link href="/features" className={link}>{t.toFeatures}</Link>}
        </p>
      ) : (confirming || state === 'failed') && (
        <Button size="lg" loading={state === 'busy'} onClick={() => void apply()}>{confirming ? t.confirmButton : t.unsubscribe}</Button>
      )}
    </div>
  );
}
