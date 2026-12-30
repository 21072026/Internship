// Checks of the profile fields, for the form and for PUT /api/profile alike.

// The punctuation people write a number with ("030/123 45-67", "+49 (0)30 …"), and 7-15 digits.
/** The keys of `profileForm.errors`: what a form's schema carries as its message. */
export type ProfileFieldError = 'required' | 'phone' | 'url' | 'birthDate' | 'graduationYear' | 'invalid';

export function profileFieldErrorText(code: string | undefined, texts: Record<ProfileFieldError, string>): string | undefined {
  if (!code) return undefined;
  // Anything else is zod's own English sentence.
  return Object.hasOwn(texts, code) ? texts[code as ProfileFieldError] : texts.invalid;
}

export function isValidPhone(v: string): boolean {
  if (!/^[0-9+\s()/.-]+$/.test(v)) return false;
  const digitCount = (v.match(/\d/g) || []).length;
  return digitCount >= 7 && digitCount <= 15;
}

// Requires a real calendar date in YYYY-MM-DD format that is today or earlier.
export function isValidPastOrTodayDate(v: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() + 1 !== m || date.getUTCDate() !== d) return false;
  return v <= new Date().toISOString().slice(0, 10);
}
