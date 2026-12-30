// Picking two records to merge by hand (#4566): the lists behind
// /admin/duplicates answer `?q=` (what was typed) or `?id=` (the record page the
// admin came from) with records instead of pairs.

/** One short list; more than that is a reason to type more. */
export const PICK_LIMIT = 8;

export interface RecordPick {
  q: string;
  id: string | null;
}

/** Null when the request asks for the pairs. */
export function recordPickOf(params: URLSearchParams): RecordPick | null {
  const id = params.get('id');
  const q = (params.get('q') ?? '').trim();
  return id || q ? { id, q } : null;
}
