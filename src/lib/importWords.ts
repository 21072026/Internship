import { transliterate } from '@/lib/transliterate';

// The words a person writes into a list, read the same way by every import
// that asks for a role (the migration and the bulk invitation).

/** Header and cell words are compared without case, accents, spaces or signs: AKTİF, Aktif and aktif are one word. */
export const norm = (s: string) => transliterate(s).toLowerCase().replace(/[^a-z0-9]/g, '');
export const wordList = <T,>(groups: [T, string[]][]): Record<string, T> => Object.assign(Object.create(null), Object.fromEntries(groups.flatMap(([to, words]) => words.map((w) => [norm(w), to]))));

const ROLE_WORDS = wordList<'MENTOR' | 'MENTEE'>([
  ['MENTOR', ['mentor', 'mentorin', 'mentor/in', 'supervisor', 'betreuer', 'betreuerin', 'betreuer/in', 'danışman']],
  ['MENTEE', ['mentee', 'intern', 'student', 'participant', 'stajyer', 'öğrenci', 'katılımcı', 'praktikant', 'praktikantin', 'praktikant/in', 'studentin', 'student/in', 'teilnehmer', 'teilnehmerin', 'teilnehmer/in']],
]);

const LANGUAGE_WORDS = wordList<string>([
  ['de', ['de-DE', 'de-AT', 'de-CH', 'deutsch', 'german', 'almanca']],
  ['en', ['en-US', 'en-GB', 'englisch', 'english', 'ingilizce']],
  ['tr', ['tr-TR', 'türkisch', 'turkish', 'türkçe']],
]);

/** "Deutsch", "German" or "de-DE" is `de`; any other word stays what it is. */
export const languageOf = (cell: string): string => LANGUAGE_WORDS[norm(cell)] ?? cell.toLowerCase();

/** The role a cell names, in English, German or Turkish; undefined for any other word. */
export const personRoleOf = (cell: string): 'MENTOR' | 'MENTEE' | undefined => ROLE_WORDS[norm(cell)];

/** What people type into a cell they have nothing for. Not "NA": that is Namibia. */
const EMPTY_MARK = /^(?:[-–—?.]+|n\s?\/\s?a|n\.\s?a\.|k\.\s?a\.|keine?r?|none|null|yok|unbekannt|unknown|bilinmiyor)$/i;

/** A cell that says "nothing" (`-`, `n/a`, `keine`, `yok`) is an empty one. */
export const withoutEmptyMark = (cell: string): string => (EMPTY_MARK.test(cell.trim()) ? '' : cell);
