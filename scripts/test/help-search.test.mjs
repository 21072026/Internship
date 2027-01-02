// The help search (src/lib/helpSearch.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));
const { searchHelp } = await import('../../src/lib/helpSearch.ts');

const entries = [
  { guide: 'a', anchor: 'people', title: 'People', screen: '/p', text: ['Who is here.', 'Import a list from Excel.', 'Undo an import within a day.'] },
  { guide: 'a', anchor: 'import', title: 'Import a list', screen: null, text: ['Choose a file.', 'Check the columns.'] },
];

test('every word must be there, a title comes first', () => {
  assert.deepEqual(searchHelp(entries, 'import').map((h) => h.anchor), ['import', 'people']);
  assert.deepEqual(searchHelp(entries, 'excel import').map((h) => h.anchor), ['people']);
  assert.deepEqual(searchHelp(entries, 'nothing like it'), []);
  assert.deepEqual(searchHelp(entries, '  '), []);
});

test('a hit shows the paragraphs about the words, in reading order', () => {
  const people = searchHelp(entries, 'import').find((h) => h.anchor === 'people');
  assert.deepEqual(people.lines, ['Import a list from Excel.', 'Undo an import within a day.']);
  // Found by its title alone: the opening line stands for it.
  assert.deepEqual(searchHelp(entries, 'import')[0].lines, ['Choose a file.']);
});
