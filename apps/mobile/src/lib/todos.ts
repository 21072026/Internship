// Native to-dos (#2775): the shape of GET /api/todos and the small rules of the
// screen. Dependency-free so `npm test` pins it.

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  /** Names a day, not a moment. */
  dueDate: string | null;
  project: { id: string; name: string } | null;
  /** Who put it on the list, unless that is its owner. */
  author: { id: string; fullName: string } | null;
  /** Set when the wording comes from the shared pool, in several languages. */
  template: { title: string; translations: Record<string, string> } | null;
  canCheck: boolean;
}

export interface TodoList {
  todos: Todo[];
  /** Goals on the person's projects that nobody has taken. */
  open: Todo[];
}

/** The server's own limit (TEXT_LIMITS.todoTitle, src/lib/textLimits.ts). */
export const MAX_TITLE = 191;

export function newTitle(input: string): string | null {
  const title = input.trim();
  return title && title.length <= MAX_TITLE ? title : null;
}

/** The wording for this reader: the web's resolveTemplateTitle (src/lib/goalTemplates.ts). */
export function todoTitle(todo: Pick<Todo, 'title' | 'template'>, locale: string): string {
  if (!todo.template) return todo.title;
  return todo.template.translations[locale] || todo.template.translations.en || todo.template.title;
}

const DAY_MS = 86_400_000;

/**
 * Whole days from today to the due day; negative is late. The web's rule
 * (src/lib/taskDue.ts): the stored value names a day in its UTC parts, while
 * "today" is the reader's own day, so a to-do due today is never late.
 */
export function daysUntil(dueDate: string | null, now: Date = new Date()): number | null {
  if (!dueDate) return null;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return null;
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()) - today) / DAY_MS);
}

export function isLate(todo: Pick<Todo, 'done' | 'dueDate'>, now: Date = new Date()): boolean {
  return !todo.done && (daysUntil(todo.dueDate, now) ?? 0) < 0;
}

/** Tick or untick in place. The row stays where the finger is until the next load. */
export function withDone(list: TodoList, id: string, done: boolean): TodoList {
  return { ...list, todos: list.todos.map((t) => (t.id === id ? { ...t, done } : t)) };
}

/** What is still to do, and what is finished, each in the server's order. */
export function sections(list: TodoList): { active: Todo[]; done: Todo[] } {
  return { active: list.todos.filter((t) => !t.done), done: list.todos.filter((t) => t.done) };
}
