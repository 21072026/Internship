/**
 * The cohorts a picker offers for NEW work: an archived one is over. `current`
 * is what the record already has, which stays on the list so that the picker
 * shows it. Filters and reports offer every cohort; they look back.
 */
export function runningCohorts<T extends { id: string; archivedAt?: string | null }>(cohorts: readonly T[], current?: string | null): T[] {
  return cohorts.filter((c) => !c.archivedAt || c.id === current);
}
