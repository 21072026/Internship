'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { DuplicatePairCard, type QueueKind, type QueueRecord } from './DuplicateQueue';

/**
 * Two records the admin knows to be one although the scan did not find them
 * (#4566): search, choose two, then the same comparison and the same
 * confirmation as for a found pair.
 */
export function ManualPair<R extends QueueRecord, P extends { id: string }>({ kind, withId, onMerged }: {
  kind: QueueKind<R, P>;
  /** Already chosen: the record whose page led here. */
  withId: string | null;
  onMerged: (absorbedId: string, movedCount: number) => void;
}) {
  const t = useT();
  const copy = t.duplicates.pick;
  const [picked, setPicked] = useState<R[]>([]);
  const [term, setTerm] = useState('');
  /** Null until something was asked. */
  const [found, setFound] = useState<R[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!withId) return;
    let current = true;
    void loadJson<{ records?: R[] }>(`${kind.api}?id=${encodeURIComponent(withId)}`).then((res) => {
      const record = res.state === 'ok' ? res.data.records?.[0] : undefined;
      if (current && record) setPicked([record]);
    });
    return () => { current = false; };
  }, [withId, kind.api]);

  useEffect(() => {
    const q = term.trim();
    if (!q) {
      setFound(null);
      setFailed(false);
      return;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const res = await loadJson<{ records?: R[] }>(`${kind.api}?q=${encodeURIComponent(q)}`);
      if (!current) return;
      setFailed(res.state !== 'ok');
      setFound(res.state === 'ok' ? res.data.records ?? [] : null);
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term, kind.api, attempt]);

  const offered = found?.filter((r) => !picked.some((p) => p.id === r.id)) ?? null;
  useFilterAnnouncement(offered ? resultCountMessage(t.a11y, offered.length) : null);

  const choose = (record: R) => {
    setPicked((prev) => [...prev, record]);
    setTerm('');
  };
  const remove = (id: string) => setPicked((prev) => prev.filter((p) => p.id !== id));

  if (picked.length === 2) {
    const [a, b] = picked;
    return (
      <div className="mb-6 space-y-2" data-testid="manual-pair">
        <DuplicatePairCard
          key={`${a.id}:${b.id}`}
          kind={kind}
          pair={{ a, b, signals: [], score: 0 }}
          onMerged={(absorbedId, moved) => {
            setPicked([]);
            onMerged(absorbedId, moved);
          }}
        />
        <div className="flex flex-wrap gap-2">
          {picked.map((r) => (
            <Button key={r.id} variant="ghost" size="sm" onClick={() => remove(r.id)}>
              {copy.remove}: {kind.nameOf(r)}
            </Button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Card className="mb-6" data-testid="manual-pair">
      <p className="mb-4 text-sm text-gray-600 dark:text-gray-300">{copy.hint}</p>
      {picked.map((r) => (
        <div key={r.id} className="mb-4 max-w-xl" data-testid="manual-pair-picked">
          <kind.Summary record={r} />
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => remove(r.id)}>{copy.remove}</Button>
        </div>
      ))}
      <div className="max-w-xl">
        <Input type="search" label={copy.search} value={term} onChange={(e) => setTerm(e.target.value)} data-testid="manual-pair-search" />
        {failed && <LoadErrorLine onRetry={() => setAttempt((n) => n + 1)} />}
        {offered?.length === 0 && <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{copy.none}</p>}
        {offered && offered.length > 0 && (
          <ul className="mt-3 space-y-2">
            {offered.map((r) => (
              <li key={r.id} className="flex items-start gap-2" data-testid={`manual-pair-option-${r.id}`}>
                <div className="min-w-0 flex-1"><kind.Summary record={r} /></div>
                <Button variant="outline" size="sm" onClick={() => choose(r)} aria-label={`${copy.choose}: ${kind.nameOf(r)}`}>{copy.choose}</Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
