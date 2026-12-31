'use client';

import { useCallback, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { interpolate } from '@/lib/interpolate';
import { loadJson } from '@/lib/loadJson';
import type { DeleteImpact } from '@/lib/deleteImpact';

interface ImpactState {
  counts: DeleteImpact | null;
  failed: boolean;
}
const NONE: ImpactState = { counts: null, failed: false };

/**
 * The counts a delete dialog shows. Open A, cancel, open B: A's slower answer
 * must not land in B's dialog, one click before a delete that cannot be undone.
 * Every answer belongs to the address it was asked at, and a late one is dropped.
 */
export function useDeleteImpact() {
  const askedAt = useRef<string | null>(null);
  const [state, setState] = useState<ImpactState>(NONE);

  const ask = useCallback(async (url: string) => {
    askedAt.current = url;
    setState(NONE);
    const got = await loadJson<{ impact?: Partial<DeleteImpact> }>(url);
    if (askedAt.current !== url) return;
    if (got.state === 'ok' && got.data.impact) {
      setState({ counts: { cascade: got.data.impact.cascade ?? {}, detach: got.data.impact.detach ?? {} }, failed: false });
    } else {
      setState({ counts: null, failed: true });
    }
  }, []);
  const drop = useCallback(() => {
    askedAt.current = null;
  }, []);

  return { ...state, ask, drop };
}

/** What goes with the record and what stays, under the dialog's question. */
export function DeleteImpactLines({ impact, testId, labels: own }: { impact: ImpactState; testId: string; labels?: Record<string, string> }) {
  const d = useT().deleteImpact;
  // Say that the counts are missing; an empty dialog would read as "nothing is linked".
  if (impact.failed) return <p className="mt-2" data-testid={`${testId}-impact-failed`}>{d.failed}</p>;
  if (!impact.counts) return null;
  const labels: Record<string, string> = { ...d.labels, ...own };
  const items = (counts: Record<string, number>) =>
    Object.entries(counts).map(([key, count]) => interpolate(d.item, { count, label: labels[key] ?? key })).join(', ');
  const cascade = items(impact.counts.cascade);
  const detach = items(impact.counts.detach);
  if (!cascade && !detach) return <p className="mt-2" data-testid={`${testId}-nothing-else`}>{d.nothingElse}</p>;
  return (
    <>
      {cascade && <p className="mt-2" data-testid={`${testId}-cascade`}>{interpolate(d.cascade, { items: cascade })}</p>}
      {detach && <p className="mt-2" data-testid={`${testId}-detach`}>{interpolate(d.detach, { items: detach })}</p>}
    </>
  );
}
