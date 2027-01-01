/**
 * The cohorts or companies a picker offers for NEW work: an archived one is
 * over. `current` is what the record already has, which stays on the list so
 * that the picker shows it. Filters and reports offer every one; they look back.
 */
export function notArchived<T extends { id: string; archivedAt?: string | null }>(rows: readonly T[], current?: string | null): T[] {
  return rows.filter((c) => !c.archivedAt || c.id === current);
}
