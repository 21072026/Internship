import { matchesSearch } from '@/lib/searchText';

// The readable name of an ActivityLog / AuditLog code. Pure: the caller hands in
// `activityActions` of the reader's dictionary (server side), so the screens get
// a finished `label` next to the code and ship no dictionary for it.

type Labels = Readonly<Record<string, string>>;

/** 'user.merge' and 'USER_MERGE' are one action; so are 'skill.alias_added' and 'SKILL_ALIAS_ADDED'. */
const codeKey = (code: string) => code.toLowerCase().replace(/[._]/g, '');

const indexes = new WeakMap<Labels, Map<string, string>>();
function indexOf(labels: Labels): Map<string, string> {
  let index = indexes.get(labels);
  if (!index) {
    index = new Map(Object.entries(labels).map(([code, label]) => [codeKey(code), label]));
    indexes.set(labels, index);
  }
  return index;
}

/** The name of an action, or the code itself when nobody has named it yet. */
export function actionLabel(labels: Labels, code: string): string {
  return indexOf(labels).get(codeKey(code)) ?? code;
}

/** Every stored spelling of the actions whose name matches the typed text. */
export function actionCodesNamed(labels: Labels, typed: string): string[] {
  if (!typed.trim()) return [];
  return Object.entries(labels)
    .filter(([, label]) => matchesSearch(typed, [label]))
    .flatMap(([code]) => (code.includes('.') ? [code, code.replace(/\./g, '_').toUpperCase()] : [code]));
}

/** The action filter of both logs: a piece of the code, as before, or the name on the screen. */
export function actionFilter(labels: Labels, typed: string): { OR: ({ action: { contains: string } } | { action: { in: string[] } })[] } {
  const named = actionCodesNamed(labels, typed);
  return { OR: [{ action: { contains: typed } }, ...(named.length ? [{ action: { in: named } }] : [])] };
}
