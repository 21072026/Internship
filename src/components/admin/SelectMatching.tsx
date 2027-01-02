'use client';

import { useState } from 'react';
import { useT } from '@/i18n/client';
import { useToast } from '@/components/ui/Toast';
import { interpolate } from '@/lib/interpolate';
import { loadJson } from '@/lib/loadJson';

/** The list route's largest page. */
const ROWS_A_READ = 100;

/**
 * Beside "select all": the page is ticked and the list goes on, so this ticks
 * the rest of it too, up to what one bulk action takes. Draws nothing until then.
 */
export function SelectMatching({ path, query, rows, ids, selected, total, max, onSelect }: {
  /** The list's own route, its filters and order, and the field its rows come in. */
  path: string;
  query: () => URLSearchParams;
  rows: string;
  /** What is on screen. */
  ids: readonly string[];
  selected: readonly string[];
  total: number;
  /** How many one bulk action takes. */
  max: number;
  onSelect: (ids: string[]) => void;
}) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const reach = Math.min(total, max);
  if (total <= ids.length || selected.length >= reach || !ids.every((id) => selected.includes(id))) return null;

  const pick = async () => {
    setBusy(true);
    try {
      const found: string[] = [];
      for (let page = 1; found.length < reach; page++) {
        const params = query();
        params.set('page', String(page));
        params.set('pageSize', String(ROWS_A_READ));
        const read = await loadJson<Record<string, { id: string }[]>>(`${path}?${params}`);
        if (read.state !== 'ok') { toast(t.common.error, 'error'); return; }
        const got = read.data[rows] ?? [];
        if (got.length === 0) break;
        found.push(...got.map((r) => r.id));
      }
      onSelect([...new Set(found)].slice(0, reach));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      data-testid="select-matching"
      disabled={busy}
      onClick={() => void pick()}
      className="min-h-11 text-sm font-medium text-blue-600 hover:underline disabled:opacity-50 dark:text-blue-400"
    >
      {interpolate(total > max ? t.common.selectFirst : t.common.selectMatching, { n: String(reach), total: String(total) })}
    </button>
  );
}
