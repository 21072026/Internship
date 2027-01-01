'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { resultCountMessage, useFilterAnnouncement } from '@/hooks/useFilterAnnouncement';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';
import { matchesSearch } from '@/lib/searchText';

/** From this many names on the list has a search box. */
const SEARCH_FROM = 12;

/**
 * The active mentors and administrators, as a list to tick: who scores an
 * interview. `first` are people who stand above the list whatever it says
 * (already on the panel, perhaps no longer active); a `locked` one stays ticked.
 */
export function ColleagueChecklist({ legend, hint, chosen, onChange, first = [], testId }: {
  legend: string;
  hint?: string;
  chosen: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  first?: { id: string; name: string; locked?: boolean; note?: ReactNode }[];
  /** Each box is `<testId>-<person id>`. */
  testId: string;
}) {
  const t = useT();
  const P = t.interviewPanel;
  const [people, setPeople] = useState<{ id: string; fullName: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [term, setTerm] = useState('');

  const load = useCallback(async () => {
    const got = await loadJson<{ users?: { id: string; fullName: string }[] }>('/api/users?view=picker&for=interview');
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setPeople(got.data.users ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const onTop = new Set(first.map((p) => p.id));
  const rows: { id: string; name: string; locked?: boolean; note?: ReactNode }[] = [
    ...first,
    ...people.filter((u) => !onTop.has(u.id)).map((u) => ({ id: u.id, name: u.fullName })),
  ];
  const shown = rows.filter((r) => matchesSearch(term, [r.name]));
  useFilterAnnouncement(term.trim() ? resultCountMessage(t.a11y, shown.length) : null);

  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-medium text-gray-700 dark:text-gray-300">
        {legend}{chosen.size > 0 && <span className="text-gray-500 dark:text-gray-400"> ({chosen.size})</span>}
      </legend>
      {hint && <p className="mb-1.5 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
      {failed && <LoadErrorLine onRetry={() => void load()} testId={`${testId}-error`} />}
      {rows.length >= SEARCH_FROM && (
        <input
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          aria-label={P.findColleague}
          placeholder={P.findColleague}
          data-testid={`${testId}-search`}
          className="mb-1 w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-900"
        />
      )}
      <div className="max-h-56 overflow-y-auto" data-testid={testId}>
        {shown.map((r) => (
          <label key={r.id} className="flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-800">
            <input
              type="checkbox"
              className="h-6 w-6 shrink-0"
              checked={chosen.has(r.id)}
              disabled={r.locked}
              data-testid={`${testId}-${r.id}`}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(r.id);
                else next.delete(r.id);
                onChange(next);
              }}
            />
            <span className="min-w-0 break-words">{r.name}{r.note}</span>
          </label>
        ))}
        {term.trim() !== '' && shown.length === 0 && <p className="px-2 py-1.5 text-sm text-gray-500 dark:text-gray-400">{t.common.noMatches}</p>}
      </div>
    </fieldset>
  );
}
