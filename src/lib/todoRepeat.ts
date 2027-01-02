/** How often a to-do comes back (`ProjectTask.repeatEvery`). Client-safe. */
export const TODO_REPEATS = ['WEEK', 'MONTH', 'QUARTER', 'YEAR'] as const;
export type TodoRepeat = (typeof TODO_REPEATS)[number];

const MONTHS: Record<Exclude<TodoRepeat, 'WEEK'>, number> = { MONTH: 1, QUARTER: 3, YEAR: 12 };

/**
 * The day the next one is due: the finished one's day moved on by whole steps
 * until it lies after today, so a line ticked three weeks late does not come
 * back already late. Without a day of its own it counts from today. A month
 * without the day (the 31st) takes its last one. Days are UTC parts, as in
 * `taskDue.ts`.
 */
export function nextDueDay(due: Date | null, every: TodoRepeat, now: Date = new Date()): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const from = due ?? new Date(today);
  const [y, m, d] = [from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()];
  for (let step = 1; ; step++) {
    const next = every === 'WEEK'
      ? Date.UTC(y, m, d + 7 * step)
      : Date.UTC(y, m + MONTHS[every] * step, Math.min(d, new Date(Date.UTC(y, m + MONTHS[every] * step + 1, 0)).getUTCDate()));
    if (next > today) return new Date(next);
  }
}
