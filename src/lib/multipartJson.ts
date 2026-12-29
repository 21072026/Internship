/** A multipart field carrying JSON; an unparseable one is dropped, not thrown. */
export function safeJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== 'string') return undefined;
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}
