/** What stays with an account when it is switched off, in the order it is listed. Dependency-free. */
export const ACCOUNT_LEFTOVERS = ['meetings', 'sessions', 'projects', 'roles', 'accounts', 'companyTodos', 'tickets', 'reports', 'newLeads'] as const;
export type LeftoverKind = (typeof ACCOUNT_LEFTOVERS)[number];
export type AccountLeftovers = Record<LeftoverKind, number>;

/** One line per kind there is any of: `labels` carry `{n}`. */
export function leftoverLines(work: Partial<AccountLeftovers> | null | undefined, labels: Record<LeftoverKind, string>): string[] {
  return ACCOUNT_LEFTOVERS.filter((kind) => (work?.[kind] ?? 0) > 0).map((kind) => labels[kind].replace('{n}', String(work![kind])));
}

/** How many of each kind are listed by name. */
export const LEFTOVER_ITEMS = 20;
export type LeftoverItems = Partial<Record<LeftoverKind, { id: string; name: string; href: string }[]>>;

/** Where the kinds without a record of their own are changed. */
export const LEFTOVER_PAGES: Partial<Record<LeftoverKind, string>> = {
  reports: '/admin/reports/subscriptions',
  newLeads: '/admin/settings?tab=sales#default-lead-owner',
};
