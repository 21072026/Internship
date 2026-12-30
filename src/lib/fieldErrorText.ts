/** The keys of `common.fieldErrors`: what a browser form's schema carries as its message. */
export type FieldErrorCode = 'required' | 'email' | 'mismatch' | 'number' | 'tooLong' | 'invalid';

/**
 * The sentence under a field, in the reader's language. A schema names a CODE;
 * anything else is zod's own English sentence, which nobody should read.
 */
export function fieldErrorText(code: string | undefined, texts: Record<FieldErrorCode, string>): string | undefined {
  if (!code) return undefined;
  return Object.hasOwn(texts, code) ? texts[code as FieldErrorCode] : texts.invalid;
}
