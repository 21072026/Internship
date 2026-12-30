// The one rule for "does this text match what somebody typed" (docs/search.md).
//
// Two halves of the same rule, because a list is filtered either in the browser
// (rows already loaded) or in the database (paged):
//   - `matchesSearch()` for loaded rows;
//   - `searchWhere()` for a Prisma `where`.
// Both split the query into words and ask for EVERY word, in any order and in
// any of the fields: "müller acme" finds the Müller at Acme, "Yılmaz Ayşe" the
// person stored as "Ayşe Yılmaz".
//
// WHY THE DATABASE HALF NEEDS SPELLINGS
//   The tables are `utf8mb4_unicode_ci`, which already reads ü as u, ş as s and
//   İ as i. It does not read ı as i, nor (inside a LIKE) ß as ss, and it knows
//   nothing of "Mueller" for "Müller". So a word is asked for in the few
//   spellings that differ there, never by dropping a letter to a wildcard.
//
// Dependency-free and client-safe; unit-tested in scripts/test/search-text.test.mjs.

/** Words beyond this are ignored: a pasted paragraph is not a search. */
const MAX_WORDS = 6;
/** Spellings asked of the database per word. */
const MAX_SPELLINGS = 8;

/**
 * Lowercase, and strip the accents people do not always type.
 *
 * NFD plus dropping the combining marks handles ş/ç/ö/ü/ğ/ä. Dotless ı, ß, ø
 * and ł do not decompose, so they are mapped by hand. (Dotted capital İ needs no
 * special case: `toLowerCase()` turns it into i + U+0307, which is then dropped.)
 */
export function foldSearchText(value: string): string {
  return value
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** "mueller" and "muller" become the same word; applied to both sides. */
const foldDigraphs = (folded: string) => folded.replace(/([aou])e/g, '$1');

/** One key for a value typed by different people: "İstanbul", "istanbul" and "ISTANBUL", "Köln" and "Koeln". */
export function plainTextKey(value: string | null | undefined): string {
  return foldDigraphs(foldSearchText(value ?? '')).replace(/\s+/g, ' ');
}

/** The words of a query, as typed. */
export function searchWords(query: string): string[] {
  return query.trim().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);
}

/** Is every word of the query somewhere in these fields? An empty query matches everything. */
export function matchesSearch(query: string, fields: readonly (string | null | undefined)[]): boolean {
  const words = searchWords(foldSearchText(query));
  if (words.length === 0) return true;
  const texts = fields.filter((f): f is string => !!f).map(foldSearchText);
  return words.every((word) => {
    const loose = foldDigraphs(word);
    return texts.some((text) => text.includes(word) || foldDigraphs(text).includes(loose));
  });
}

/** Text for a Prisma `contains`: MySQL would read a typed % or _ as a wildcard. */
export function likeLiteral(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** The spellings of one word that the column collation tells apart; the typed one first. */
export function searchSpellings(word: string): string[] {
  const out = new Set([word]);
  const add = (change: (s: string) => string) => {
    for (const s of [...out]) out.add(change(s));
  };
  // ß does not equal ss inside a LIKE, in either direction.
  add((s) => s.replace(/ß/g, 'ss'));
  add((s) => s.replace(/ss/gi, 'ß'));
  // Mueller ↔ Müller. The collation already reads ü as u, so u stands for both.
  add((s) => s.replace(/([aou])e/gi, '$1'));
  add((s) => s.replace(/ä/gi, 'ae').replace(/ö/gi, 'oe').replace(/ü/gi, 'ue'));
  // ı ↔ i. Within one Turkish word they rarely mix, so all of one or all of the
  // other; a word with two gets the two mixed forms as well.
  const dotless = /[ıI]/;
  const anyI = /[iıİI]/g;
  for (const s of [...out]) {
    const count = s.match(anyI)?.length ?? 0;
    if (count === 0) continue;
    out.add(s.replace(anyI, 'ı'));
    if (dotless.test(s)) out.add(s.replace(anyI, 'i'));
    if (count === 2) {
      for (const [a, b] of [['i', 'ı'], ['ı', 'i']]) {
        let n = 0;
        out.add(s.replace(anyI, () => (n++ === 0 ? a : b)));
      }
    }
  }
  return [...out].slice(0, MAX_SPELLINGS);
}

/**
 * The query as a Prisma `where`: every word, in any of the fields. `fields`
 * builds the conditions for one text filter, so a column on a related row is
 * written where it lives:
 *
 *   searchWhere<Prisma.UserWhereInput>(q, (text) => [{ fullName: text }, { email: text }])
 *
 * An empty query is `{}`. Add it as its own `AND` conjunct, so it cannot
 * replace another filter's `AND`/`OR`.
 */
export function searchWhere<W extends object>(query: string, fields: (text: { contains: string }) => W[]): { AND?: { OR: W[] }[] } {
  const words = searchWords(query);
  if (words.length === 0) return {};
  return { AND: words.map((word) => ({ OR: searchSpellings(word).flatMap((s) => fields({ contains: likeLiteral(s) })) })) };
}

/**
 * How well a title answers the query, lowest first: the whole title, its
 * beginning, the beginning of a word in it, anywhere, and last not at all (the
 * row matched on another field, such as an e-mail address).
 */
export function searchRank(query: string, title: string): number {
  const q = foldDigraphs(foldSearchText(query)).replace(/\s+/g, ' ');
  const text = foldDigraphs(foldSearchText(title)).replace(/\s+/g, ' ');
  if (text === q) return 0;
  if (text.startsWith(q)) return 1;
  const words = searchWords(q);
  if (words.every((w) => ` ${text}`.includes(` ${w}`))) return 2;
  return words.every((w) => text.includes(w)) ? 3 : 4;
}
