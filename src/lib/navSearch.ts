// Which menu pages a typed text finds: by their name (or their row's), then by the
// other words people use for the same thing (`navWords` in the dictionary), so that
// "GDPR" finds Data retention and "invoice" finds Billing. Dependency-free but for
// the search rule; unit-tested in scripts/test/nav-search.test.mjs.
import { foldSearchText, matchesSearch } from './searchText';

/** Shorter than this, a text is only looked for in the names: "ap" is not yet "API key". */
const MIN_WORD_QUERY = 3;

/** Does the text start one of the page's other words? Comma-separated phrases. */
function startsOtherWord(query: string, words: string | undefined): boolean {
  const typed = foldSearchText(query).replace(/\s+/g, ' ');
  if (!words || typed.length < MIN_WORD_QUERY) return false;
  const text = ` ${foldSearchText(words).replace(/[\s,-]+/g, ' ')}`;
  return text.includes(` ${typed.replace(/-/g, ' ')}`);
}

/** The items the text finds, those found by name first; the order is kept otherwise. */
export function findNavLinks<T extends { key: string }>(
  items: readonly T[],
  query: string,
  namesOf: (item: T) => readonly (string | null | undefined)[],
  words?: Readonly<Record<string, string>>,
): T[] {
  const byName = items.filter((item) => matchesSearch(query, namesOf(item)));
  if (!query.trim()) return byName;
  return [...byName, ...items.filter((item) => !byName.includes(item) && startsOtherWord(query, words?.[item.key]))];
}
