// A form question that fills one of the organisation's own fields (`FormField.attributeKey`):
// which question can fill which field, and what an answer becomes there. Pure and client-safe;
// the writer is saveFormResponses() (./definitions.ts), the value rules are orgAttributesRule.ts.
import { normalizeValue } from '@/lib/orgAttributesRule';
import type { FormFieldOption } from './schema';

/** Question type → the field types its answer fits. Free long text, several choices and yes/no fit none. */
const FITS: Readonly<Record<string, readonly string[]>> = {
  TEXT: ['TEXT'],
  SELECT: ['SELECT', 'TEXT'],
  NUMBER: ['NUMBER'],
  SCALE: ['NUMBER'],
  DATE: ['DATE'],
};

export function canFill(fieldType: string, attributeType: string): boolean {
  return FITS[fieldType]?.includes(attributeType) ?? false;
}

interface Attribute { type: string; options?: unknown }

/** What the field stores for one option of a choice: the option of the same name, by its value or by what people read. */
function optionValue(option: FormFieldOption, attribute: Attribute): string | null {
  const { en, tr, de } = option.labels;
  const names = attribute.type === 'SELECT' ? [option.value, en, tr, de] : [en, tr, de, option.value];
  for (const name of names) {
    const got = normalizeValue(attribute, name);
    if (got.ok) return got.value;
  }
  return null;
}

/** The value an answer puts into the field, or null when the field cannot take it. */
export function attributeValueOf(field: { type: string; options?: unknown }, attribute: Attribute, answer: unknown): string | null {
  if (!canFill(field.type, attribute.type)) return null;
  if (field.type === 'SELECT') {
    const option = (Array.isArray(field.options) ? (field.options as FormFieldOption[]) : []).find((o) => o.value === answer);
    return option ? optionValue(option, attribute) : null;
  }
  const got = normalizeValue(attribute, answer);
  return got.ok ? got.value : null;
}

/** The options of a choice the field has no name for: picking one would leave the field as it is. */
export function optionsWithoutPlace(field: { type: string; options?: FormFieldOption[] | null }, attribute: Attribute): string[] {
  return field.type === 'SELECT' ? (field.options ?? []).filter((o) => optionValue(o, attribute) === null).map((o) => o.value) : [];
}
