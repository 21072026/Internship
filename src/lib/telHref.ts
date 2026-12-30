// What a phone number typed by a person becomes in a link.

/** The digits to dial, with a leading +. The (0) of "+49 (0)30 …" is not dialled after a country code. */
export function dialNumber(phone: string): string {
  const typed = phone.trim();
  const national = typed.startsWith('+') || typed.startsWith('00') ? typed.replace(/\(\s*0\s*\)/, '') : typed;
  return national.replace(/(?!^\+)[^\d]/g, '');
}

/** A `tel:` target from a phone as people type it. */
export function telHref(phone: string): string | undefined {
  const digits = dialNumber(phone);
  return /^\+?\d{3,}$/.test(digits) ? `tel:${digits}` : undefined;
}

/**
 * The number wa.me needs: country code first, no + and no zeros. Null when the
 * number has no country code and does not show which country it is from:
 * a guess would open a stranger's chat.
 */
export function whatsAppNumber(phone: string, locale: string): string | null {
  const digits = dialNumber(phone);
  const international = /^(?:\+|00)([1-9]\d{6,14})$/.exec(digits)?.[1];
  if (international) return international;
  // German mobiles start with 015, 016 or 017; no Turkish number starts with 01.
  if (/^01[567]\d{8,9}$/.test(digits)) return `49${digits.slice(1)}`;
  // A Turkish mobile, 05xx + 7 digits. German area codes look the same (0531, 0551).
  if (locale === 'tr' && /^0?5\d{9}$/.test(digits)) return `90${digits.replace(/^0/, '')}`;
  // The country code typed without its +.
  return /^(?:905\d{9}|491[567]\d{8,9})$/.test(digits) ? digits : null;
}
