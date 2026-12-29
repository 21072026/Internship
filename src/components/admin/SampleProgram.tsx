'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Dictionary } from '@/i18n/dictionaries';

/**
 * The starter pack's sample programme (#2066) where a new admin needs it: the
 * offer inside the first-run panel, and — while sample rows exist — a strip on
 * the dashboard that says so and takes them off again. Same two routes as the
 * settings card (StarterPackCard); the server decides who may.
 */
export function SampleProgram({ t, orgId, loaded }: { t: Dictionary['firstRun']; orgId: string; loaded: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(false);
    const base = `/api/admin/organizations/${encodeURIComponent(orgId)}`;
    try {
      const res = loaded
        ? await fetch(`${base}/sample-data`, { method: 'DELETE' })
        : await fetch(`${base}/starter-pack`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sampleProgram: true }),
          });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
      // The strip that says so (and takes it off again) is at the top of the page.
      if (!loaded) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const failed = error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{t.sampleError}</p>;

  if (loaded) {
    return (
      <div
        data-testid="sample-data-strip"
        className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
      >
        <FlaskConical className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          {t.sampleLoaded}
          {failed}
        </div>
        <Button variant="outline" size="sm" onClick={run} loading={busy} data-testid="sample-data-remove">{t.sampleRemove}</Button>
      </div>
    );
  }
  return (
    <div data-testid="first-run-sample">
      <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{t.sampleTitle}</h3>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">{t.sampleBody}</p>
      <Button variant="outline" size="sm" className="mt-2" onClick={run} loading={busy} data-testid="first-run-load-sample">{t.sampleCta}</Button>
      {failed}
    </div>
  );
}
