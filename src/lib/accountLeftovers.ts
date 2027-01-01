/** What stays with an account when it is switched off, in the order it is listed. Dependency-free. */
export const ACCOUNT_LEFTOVERS = ['meetings', 'sessions', 'projects', 'roles', 'accounts', 'tickets', 'reports', 'newLeads'] as const;
export type LeftoverKind = (typeof ACCOUNT_LEFTOVERS)[number];
export type AccountLeftovers = Record<LeftoverKind, number>;

/** One line per kind there is any of: `labels` carry `{n}`. */
export function leftoverLines(work: Partial<AccountLeftovers> | null | undefined, labels: Record<LeftoverKind, string>): string[] {
  return ACCOUNT_LEFTOVERS.filter((kind) => (work?.[kind] ?? 0) > 0).map((kind) => labels[kind].replace('{n}', String(work![kind])));
}
