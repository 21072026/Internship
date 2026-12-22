// The shared field-type union and answer validator (#1800's shape, created by
// #1879 because the survey engine needs it first). CLIENT-SAFE: no Prisma, no
// `node:` import — the builder preview, the rendered form and the API handler
// all call the same validateResponse(), so a value the browser accepts is a
// value the server accepts. Do not write a second validator next to this one.

export const FORM_FIELD_TYPES = ['TEXT', 'LONG_TEXT', 'SELECT', 'MULTI_SELECT', 'NUMBER', 'BOOLEAN', 'DATE', 'SCALE'] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export function isFormFieldType(value: unknown): value is FormFieldType {
  return typeof value === 'string' && (FORM_FIELD_TYPES as readonly string[]).includes(value);
}

export interface LocalizedText {
  en?: string;
  tr?: string;
  de?: string;
}

export interface FormFieldOption {
  value: string;
  labels: LocalizedText;
}

export interface FormFieldDef {
  key: string;
  type: FormFieldType;
  required?: boolean;
  /** For SELECT / MULTI_SELECT. */
  options?: FormFieldOption[] | null;
  /** For SCALE; defaults to 1..5. */
  scale?: { min: number; max: number } | null;
}

/** A localisable error key — the screen translates it, the API returns it. */
export type ValidationErrorKey = 'required' | 'invalid_type' | 'too_long' | 'not_an_option' | 'out_of_range' | 'invalid_date';

export const TEXT_MAX = 500;
export const LONG_TEXT_MAX = 5000;
export const DEFAULT_SCALE = { min: 1, max: 5 } as const;

const isEmpty = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);

/**
 * The rule for one field's (non-empty) value, in plain code on purpose: this
 * file runs in the browser under every configurable form, and a schema library
 * here put 24 KB on the mentee portal (e2e/web-vitals-budget.spec.ts).
 */
function valueError(field: FormFieldDef, value: unknown): ValidationErrorKey | null {
  const options = new Set((field.options ?? []).map((o) => o.value));
  const scale = field.scale ?? DEFAULT_SCALE;
  switch (field.type) {
    case 'TEXT':
    case 'LONG_TEXT':
      if (typeof value !== 'string') return 'invalid_type';
      // Code points, not UTF-16 units: an emoji is one character of the limit.
      return [...value].length > (field.type === 'TEXT' ? TEXT_MAX : LONG_TEXT_MAX) ? 'too_long' : null;
    case 'SELECT':
      if (typeof value !== 'string') return 'invalid_type';
      return options.has(value) ? null : 'not_an_option';
    case 'MULTI_SELECT':
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return 'invalid_type';
      return value.every((v) => options.has(v)) && new Set(value).size === value.length ? null : 'not_an_option';
    case 'NUMBER':
      return Number.isFinite(value) ? null : 'invalid_type';
    case 'BOOLEAN':
      return typeof value === 'boolean' ? null : 'invalid_type';
    case 'DATE':
      if (typeof value !== 'string') return 'invalid_type';
      return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? null : 'invalid_date';
    case 'SCALE':
      if (!Number.isSafeInteger(value)) return 'invalid_type';
      return (value as number) < scale.min || (value as number) > scale.max ? 'out_of_range' : null;
    default:
      return 'invalid_type';
  }
}

/** null when the value is acceptable; otherwise the first error key. */
export function validateResponse(field: FormFieldDef, value: unknown): ValidationErrorKey | null {
  if (isEmpty(value)) return field.required ? 'required' : null;
  return valueError(field, value);
}

/**
 * Can this field feed the matching engine? Only bounded answers can be scored
 * fairly and explained; an unbounded string never can, and matching is an
 * input to an automated decision about a person.
 */
export function canBeMatchable(field: Pick<FormFieldDef, 'type'>): boolean {
  return field.type === 'SELECT' || field.type === 'MULTI_SELECT' || field.type === 'BOOLEAN' || field.type === 'SCALE' || field.type === 'NUMBER';
}
