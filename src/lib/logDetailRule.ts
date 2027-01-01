// What a row of the activity log or the audit trail says about itself, read back
// from the stored `detail` (#4877). The writers store three shapes: a refusal
// ("user.read denied (no_scope) for ADMIN/PROGRAM_ADMIN"), a JSON object of facts,
// and a plain line. The stored text never changes (exports and the audit stream
// carry it); only the screen turns it into words. Pure, unit-tested in
// scripts/test/log-detail.test.mjs.

import type { DenialReason } from '@/lib/authzRule';

/** The fact names the screens have a word for (`logDetail.keys` in the dictionary). */
export const LOG_DETAIL_KEYS = [
  'amount', 'code', 'cohort', 'company', 'count', 'counts', 'currency', 'deducted', 'emailed', 'endDate', 'events',
  'failed', 'key', 'kind', 'label', 'month', 'name', 'note', 'platform', 'project', 'reason', 'recipients', 'reminded', 'requested', 'rows', 'scheduledAt',
  'sent', 'skipped', 'title', 'total', 'version', 'withdrawn',
] as const;
export type LogDetailKey = (typeof LOG_DETAIL_KEYS)[number];

export const DENIAL_CODES = [
  'unknown_permission', 'platform_only', 'impersonating', 'no_tier', 'not_in_tier', 'cross_tenant', 'no_scope',
  'unscoped_subject', 'outside_scope',
] as const satisfies readonly DenialReason[];
export type DenialCode = (typeof DENIAL_CODES)[number];

export type LogValue =
  | { kind: 'text'; text: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'date'; iso: string }
  | { kind: 'money'; minor: number; currency: string }
  | { kind: 'hidden' }
  | { kind: 'none' };

export interface LogFact {
  /** A known name, or null when `name` is all there is. */
  key: LogDetailKey | null;
  /** The name the writer stored, by which the reader's own word for it is found. */
  field: string;
  /** The field's own name in readable form ("brandColor" → "brand color"). */
  name: string;
  /** Set for a change; absent for a plain fact. */
  from?: LogValue;
  value: LogValue;
}

export type LogDetail =
  | { kind: 'text'; text: string }
  | { kind: 'denied'; permission: string; code: DenialCode; tier: string | null }
  /** A move from one thing to another, why, and what the person wrote about it. */
  | { kind: 'move'; from: string; to: string; reason: string | null; note: string | null }
  | { kind: 'facts'; facts: LogFact[] };

/** A record a line names by id, as it is called now. */
export interface LogName { name: string; href: string | null }

const RECORD_ID = /\bc[a-z0-9]{24}\b/g;
/** The record ids inside a stored line. */
export const idsInLog = (line: string | null | undefined): string[] => line?.match(RECORD_ID) ?? [];
const CODE = /\b[A-Z][A-Z0-9_]{2,}\b/g;
/** The codes inside a stored line: stages, statuses, and the reason a writer gave. */
export const codesInLog = (line: string | null | undefined): string[] =>
  line ? [...(line.match(CODE) ?? []), ...[...line.matchAll(/\breason[ =](\w+)/g)].map((m) => m[1])] : [];
/** The same line with the names of the records and the words of the codes that have one. */
export const nameIdsIn = (line: string, names: Record<string, LogName> = {}): string =>
  line.replace(CODE, (code) => (Object.hasOwn(names, code) ? names[code].name : code)).replace(RECORD_ID, (id) => names[id]?.name ?? id);

/** The writers' names for the same thing. */
const ALIASES: Record<string, LogDetailKey> = {
  amountMinor: 'amount',
  deductedMinor: 'deducted',
  planVersion: 'version',
  invoiceRef: 'code',
};

const DENIED = /^(\S+) denied \((\w+)\) for \w+\/(.+)$/;
/** `src/lib/mentorTransfer.ts` */
const HANDED_OVER = /^mentee \S+ · (\S+) → (\S+) · reason (\w+)(?: · (?:replaced relation \S+|in place))?(?: · ([\s\S]+))?$/;
/** An application's move: the ids and the way it came about are for the stored line. */
const STAGE_MOVE = /^(?:\w+; application=\w+; )?(new|[A-Z][A-Z0-9_]+) -> ([A-Z][A-Z0-9_]+);(?:.*?\breason=(\w+))?.*$/;
/** The new stages of a pipeline: what there are, not how many were written. */
const STAGES_REPLACED = /^\d+ stage\(s\): (.+)$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** Record ids tell a reader nothing; the whole stored line stays one click away. */
const isId = (key: string) => key === 'id' || /Ids?$/.test(key);

export function readableName(field: string): string {
  return field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function toValue(v: unknown): LogValue {
  if (v === null || v === undefined || v === '') return { kind: 'none' };
  if (typeof v === 'boolean') return { kind: 'bool', value: v };
  // A setting is stored as text, a switch included.
  if (v === 'true' || v === 'false') return { kind: 'bool', value: v === 'true' };
  if (v === '[redacted]') return { kind: 'hidden' };
  if (typeof v === 'string') {
    if (ISO.test(v)) return { kind: 'date', iso: v };
    // The diff stores a list as its JSON text.
    if (v.startsWith('[')) {
      try {
        const list: unknown = JSON.parse(v);
        if (Array.isArray(list)) return toValue(list);
      } catch {
        // A line that only starts like a list is a line.
      }
    }
    return { kind: 'text', text: v };
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return { kind: 'none' };
    if (v.some((x) => typeof x === 'object')) return { kind: 'text', text: String(v.length) };
    return { kind: 'text', text: v.join(', ') };
  }
  if (isRecord(v)) {
    const parts = Object.entries(v).filter(([k, x]) => !isId(k) && x !== null && typeof x !== 'object');
    return parts.length === 0 ? { kind: 'none' } : { kind: 'text', text: parts.map(([k, x]) => `${readableName(k)} ${String(x)}`).join(', ') };
  }
  return { kind: 'text', text: String(v) };
}

function fact(field: string, value: LogValue, from?: LogValue): LogFact {
  const known = ALIASES[field] ?? field;
  const key = (LOG_DETAIL_KEYS as readonly string[]).includes(known) ? (known as LogDetailKey) : null;
  return { key, field, name: readableName(field), value, ...(from ? { from } : {}) };
}

export function readLogDetail(detail: string | null | undefined): LogDetail | null {
  const line = detail?.trim();
  if (!line) return null;

  const denied = DENIED.exec(line);
  if (denied && (DENIAL_CODES as readonly string[]).includes(denied[2])) {
    return { kind: 'denied', permission: denied[1], code: denied[2] as DenialCode, tier: denied[3] === 'no tier' ? null : denied[3] };
  }

  const handed = HANDED_OVER.exec(line);
  if (handed) return { kind: 'move', from: handed[1], to: handed[2], reason: handed[3], note: handed[4] ?? null };
  const moved = STAGE_MOVE.exec(line);
  if (moved) return { kind: 'move', from: moved[1] === 'new' ? '' : moved[1], to: moved[2], reason: moved[3] ?? null, note: null };

  const stages = STAGES_REPLACED.exec(line);
  if (stages) return { kind: 'text', text: stages[1] };

  if (!line.startsWith('{')) return { kind: 'text', text: line };
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    // Some writers cut a long line, which leaves half an object.
    return { kind: 'text', text: line };
  }
  if (!isRecord(data)) return { kind: 'text', text: line };

  const facts: LogFact[] = [];
  const changes = Array.isArray(data.changes) ? data.changes.filter(isRecord) : [];
  for (const c of changes) {
    if (typeof c.field === 'string') facts.push(fact(c.field, toValue(c.to), toValue(c.from)));
  }
  const currency = typeof data.currency === 'string' ? data.currency : null;
  for (const [field, raw] of Object.entries(data)) {
    if (field === 'changes' && changes.length > 0) continue;
    // Said by the change itself, or by the pair below.
    if (changes.length > 0 && ['key', 'scope', 'events'].includes(field)) continue;
    if (field === 'to' && 'from' in data) continue;
    if (isId(field)) continue;
    if (field === 'from' && 'to' in data) {
      facts.push({ key: null, field: '', name: '', from: toValue(raw), value: toValue(data.to) });
      continue;
    }
    if (field.endsWith('Minor') && typeof raw === 'number' && currency) {
      facts.push(fact(field, { kind: 'money', minor: raw, currency }));
      continue;
    }
    if (field === 'currency' && Object.keys(data).some((k) => k.endsWith('Minor'))) continue;
    const value = toValue(raw);
    if (value.kind !== 'none') facts.push(fact(field, value));
  }
  return { kind: 'facts', facts };
}
