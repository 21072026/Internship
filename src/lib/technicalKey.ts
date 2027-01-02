import { locales } from '@/i18n/config';
import { transliterate } from '@/lib/transliterate';

// The technical name behind something an admin writes (a form, a question, an
// option, a criterion, a document requirement), so nobody has to invent one.

const KEY_LENGTH = 60;

/**
 * "Doğum yılın?" → `dogum_yilin`: lower snake case, starting with a letter.
 * `taken` are the names in use beside it. Empty when the text has no letter to start with.
 */
export function keyFrom(text: string, taken: readonly string[] = []): string {
  const plain = transliterate(text).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+/, '').slice(0, KEY_LENGTH).replace(/_+$/, '');
  if (!plain) return '';
  let key = plain;
  for (let n = 2; taken.includes(key); n++) key = `${plain}_${n}`;
  return key;
}

/** The first text written, in the order of the product's languages. */
export const firstText = (labels: object | null | undefined) => locales.map((l) => (labels as Record<string, string | undefined> | null | undefined)?.[l]?.trim()).find(Boolean) ?? '';
