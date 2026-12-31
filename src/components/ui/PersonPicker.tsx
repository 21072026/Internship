'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '@/i18n/client';
import { Combobox } from '@/components/ui/Combobox';
import { fillTemplate } from '@/components/ui/fillTemplate';
import type { PickerRole } from '@/lib/userPickerQuery';

export interface PickedPerson {
  id: string;
  fullName: string;
  role: string;
}

/** One page of a searchable picker: never more than this many rows on the wire. */
export const PERSON_PAGE = 20;

/**
 * One bounded, server-side search over the people a mentorship picker may
 * offer (#1437). `enabled: false` sends nothing — a closed dropdown has no
 * reason to download anyone. Every response is checked against the term it was
 * asked for, so a slow answer to an old keystroke never overwrites a newer one.
 */
export function usePeopleSearch(
  term: string,
  { roles, limit = PERSON_PAGE, enabled = true }: { roles: readonly PickerRole[]; limit?: number; enabled?: boolean },
) {
  const [state, setState] = useState<{ people: PickedPerson[]; total: number; loading: boolean; failed: boolean }>({
    people: [],
    total: 0,
    loading: false,
    failed: false,
  });
  const rolesKey = roles.join(',');

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, failed: false }));
    // Debounced: one request per pause in typing, not one per keystroke.
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ view: 'mentorAvailability', roles: rolesKey, limit: String(limit) });
      if (term.trim()) params.set('search', term.trim());
      fetch(`/api/users?${params}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d: { users?: PickedPerson[]; total?: number }) => {
          const people = (d.users ?? []).map((u) => ({ id: u.id, fullName: u.fullName, role: u.role }));
          setState({ people, total: d.total ?? people.length, loading: false, failed: false });
        })
        .catch((e: unknown) => {
          if ((e as { name?: string })?.name === 'AbortError') return;
          setState({ people: [], total: 0, loading: false, failed: true });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, rolesKey, limit, enabled]);

  return state;
}

/**
 * The searchable people picker (#1437) — a `Combobox` over
 * `usePeopleSearch`. It replaced a native `<select>` that needed the tenant's
 * whole user list to open: a thousand options, no search, unusable by keyboard
 * or on a phone. Typing asks the server for one page that matches; arrows move,
 * Enter picks, Escape closes, and the line under the list says when there are
 * more people than shown, so a truncated page never reads as "that is everyone".
 *
 * Controlled by id: `value` is the picked id ('' for none), `selectedName` its
 * label. Typing over a picked person clears the pick (`onChange(null)`), so the
 * field never shows one name while holding another person's id.
 */
export function PersonPicker({
  label,
  value,
  selectedName,
  onChange,
  roles,
  preferRole,
  excludeIds = [],
  placeholder,
  required,
  disabled,
  describe,
  testId,
}: {
  label: string;
  value: string;
  selectedName?: string | null;
  onChange: (person: PickedPerson | null) => void;
  roles: readonly PickerRole[];
  /** Rows of this role lead the page (a mentor can be mentored too, #1141 — the usual case reads first). */
  preferRole?: PickerRole;
  excludeIds?: string[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** Extra text after the name, e.g. a role suffix. */
  describe?: (person: PickedPerson) => string;
  testId: string;
}) {
  const copy = useT().personPicker;
  const [query, setQuery] = useState({ term: '', open: false });
  const { people, total, loading, failed } = usePeopleSearch(query.term, { roles, enabled: query.open });
  const excluded = new Set(excludeIds);
  const offered = people
    .filter((p) => !excluded.has(p.id))
    .sort((a, b) => (preferRole ? Number(b.role === preferRole) - Number(a.role === preferRole) : 0));

  let status: ReactNode = '';
  if (!loading && failed) status = copy.failed;
  else if (!loading && offered.length === 0) status = copy.noMatches;
  else if (total > people.length) status = fillTemplate(copy.more, { shown: String(people.length), total: String(total) });

  return (
    <Combobox
      label={label}
      testId={testId}
      value={value}
      selectedName={selectedName}
      options={offered.map((p) => ({ id: p.id, label: p.fullName, text: <>{p.fullName}{describe?.(p)}</> }))}
      onPick={(id) => onChange(offered.find((p) => p.id === id) ?? null)}
      onQuery={(term, open) => setQuery({ term, open })}
      status={status}
      placeholder={placeholder ?? copy.placeholder}
      required={required}
      disabled={disabled}
    />
  );
}
