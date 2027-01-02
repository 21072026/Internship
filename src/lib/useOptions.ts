'use client';

import { useMemo } from 'react';
import { usePanelData } from '@/lib/usePanelData';

export interface Options<T> {
  items: T[];
  /** Not read yet, for a screen that draws the items themselves. */
  loading: boolean;
  /** The list could not be read. Draw `<OptionsError>` beside the picker. */
  failed: boolean;
  reload: () => void;
}

/**
 * The choices of a picker (companies, cohorts, tags, …). A failed read used to
 * leave the picker empty, which looks exactly like "there are none". Pass
 * `null` while the picker is not on the screen: nothing is asked for.
 */
export function useOptions<T>(url: string | null, key: string): Options<T> {
  const { data, failed, reload } = usePanelData<Record<string, unknown>>(url);
  const items = useMemo(() => (Array.isArray(data?.[key]) ? (data[key] as T[]) : []), [data, key]);
  return { items, loading: url !== null && !data && !failed, failed, reload };
}

export interface StaffOption {
  id: string;
  fullName: string;
  role: string;
}

/** The active admins and mentors (or sales reps) of this organization, by name. */
export function useStaffOptions(enabled = true): Options<StaffOption> {
  const got = useOptions<StaffOption>(enabled ? '/api/users?view=picker&status=active&roles=ADMIN,MENTOR' : null, 'users');
  const items = useMemo(() => [...got.items].sort((a, b) => a.fullName.localeCompare(b.fullName)), [got.items]);
  return { ...got, items };
}
