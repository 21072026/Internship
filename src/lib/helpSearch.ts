// Search over the in-app help (#4287): every guide the reader may open, sections and
// questions alike. Runs on the server, where the words are; the browser gets only the
// hits. Dependency-free but for the search rule (docs/search.md); unit-tested in
// scripts/test/help-search.test.mjs.
import { matchesSearch, searchWords } from './searchText';

export interface HelpEntry {
  guide: string | null;
  /** The anchor on the guide page. */
  anchor: string;
  title: string;
  text: readonly string[];
  /** The screen it explains, or null. */
  screen: string | null;
}

export interface HelpHit extends Omit<HelpEntry, 'text'> {
  /** The paragraphs that say the most about the words looked for, in reading order. */
  lines: string[];
}

/** How many paragraphs of a section a hit shows. */
const MAX_LINES = 2;

/** Entries that hold every word, those with the words in the title first. */
export function searchHelp(entries: readonly HelpEntry[], query: string): HelpHit[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const hits = entries
    .filter((e) => matchesSearch(query, [e.title, ...e.text]))
    .map(({ text, ...rest }) => {
      const weight = (line: string) => words.filter((w) => matchesSearch(w, [line])).length;
      const best = text
        .map((line, i) => ({ line, i, n: weight(line) }))
        .sort((a, b) => b.n - a.n || a.i - b.i)
        .slice(0, MAX_LINES)
        .filter((x, i) => i === 0 || x.n > 0)
        .sort((a, b) => a.i - b.i);
      return { ...rest, lines: best.map((x) => x.line) };
    });
  const inTitle = (hit: HelpHit) => matchesSearch(query, [hit.title]);
  return [...hits.filter(inTitle), ...hits.filter((hit) => !inTitle(hit))];
}
