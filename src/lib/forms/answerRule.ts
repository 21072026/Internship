// How a form's answers are read back: as text in the reader's language, and
// counted per question. Pure, so the screen, the file and the unit test share it.

import type { FormFieldType, LocalizedText } from '@/lib/forms/schema';

export interface AnswerField {
  key: string;
  type: FormFieldType;
  labels: LocalizedText;
  options?: { value: string; labels: LocalizedText }[] | null;
}

export interface YesNo {
  yes: string;
  no: string;
}

/** A form text in the reader's language, or in the first one it was written in. */
export function localized(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  const t = text as Record<string, string | undefined>;
  return (t[locale] || t.en || t.tr || t.de || '').trim();
}

export const questionText = (field: Pick<AnswerField, 'key' | 'labels'>, locale: string) => localized(field.labels, locale) || field.key;

export const isNoAnswer = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** An answer as a person reads it: an option by its label, never its stored value. Empty when there is none. */
export function answerText(field: AnswerField, value: unknown, locale: string, words: YesNo): string {
  if (isNoAnswer(value)) return '';
  const option = (v: unknown) => localized(field.options?.find((o) => o.value === v)?.labels, locale) || String(v);
  if (Array.isArray(value)) return value.map(option).join(', ');
  if (field.type === 'SELECT') return option(value);
  if (typeof value === 'boolean') return value ? words.yes : words.no;
  return String(value);
}

/** Questions whose answers can be counted: a closed set of values. */
const COUNTED: readonly FormFieldType[] = ['SELECT', 'MULTI_SELECT', 'BOOLEAN', 'SCALE'];

/** One bar per possible answer, in the order the form offers them; null for a question with free answers. */
export function answerCounts(field: AnswerField, values: readonly unknown[]): { value: string; count: number }[] | null {
  if (!COUNTED.includes(field.type)) return null;
  const given = values.filter((v) => !isNoAnswer(v)).flatMap((v) => (Array.isArray(v) ? v.map(String) : [String(v)]));
  const offered =
    field.type === 'BOOLEAN' ? ['true', 'false'] : field.type === 'SCALE' ? ['1', '2', '3', '4', '5'] : (field.options ?? []).map((o) => o.value);
  // An option that was taken out of the form since keeps its answers.
  const all = [...new Set([...offered, ...given])];
  return all.map((value) => ({ value, count: given.filter((g) => g === value).length }));
}

/** Whether `value` is, or contains, the answer a bar stands for. */
export const answeredWith = (value: unknown, wanted: string) => (Array.isArray(value) ? value.map(String).includes(wanted) : !isNoAnswer(value) && String(value) === wanted);

/** The address of one bar, `<question>:<answer>`, and back. A question key never holds a colon. */
export const answerFilter = (key: string, value: string) => `${key}:${value}`;
export function parseAnswerFilter(raw: string): { key: string; value: string } | null {
  const at = raw.indexOf(':');
  return at > 0 && at < raw.length - 1 ? { key: raw.slice(0, at), value: raw.slice(at + 1) } : null;
}

export interface AnsweredPerson {
  id: string;
  fullName: string;
  role: string;
  answeredAt: string;
  answers: Record<string, unknown>;
}

/**
 * Whether somebody still owes answers to the questions asked now: a required one
 * without an answer, or, when the form insists on nothing, no answer at all.
 */
export function owesAnswers(asked: readonly { key: string; required: boolean }[], answers: Readonly<Record<string, unknown>>): boolean {
  if (asked.length === 0) return false;
  const open = (f: { key: string }) => isNoAnswer(answers[f.key]);
  const required = asked.filter((f) => f.required);
  return required.length > 0 ? required.some(open) : asked.every(open);
}
