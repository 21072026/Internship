/**
 * What a form changed, compared with what it was opened with.
 *
 * An edit form that sends every field back writes the values it loaded over
 * whatever somebody else saved since, in fields its own user never touched.
 * Sending only the difference leaves those alone. `null`, `undefined` and `''`
 * are one value here: an empty column shown as an empty box is not a change.
 */
export function changedFields<T extends object>(next: T, opened: Partial<Record<keyof T, unknown>>): Partial<T> {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => !same(value, opened[key as keyof T])),
  ) as Partial<T>;
}
