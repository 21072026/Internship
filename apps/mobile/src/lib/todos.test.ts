import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { daysUntil, isLate, MAX_TITLE, newTitle, sections, todoTitle, withDone, type Todo } from './todos.ts';

const todo = (id: string, over: Partial<Todo> = {}): Todo => ({
  id, title: id, done: false, dueDate: null, project: null, author: null, template: null, canCheck: true, ...over,
});

test('a to-do due today is never late, one due yesterday is, a finished one never', () => {
  const evening = new Date(2026, 11, 29, 23, 30);
  assert.equal(daysUntil('2026-12-29T00:00:00.000Z', evening), 0);
  assert.equal(daysUntil('2026-12-31T00:00:00.000Z', evening), 2);
  assert.equal(isLate(todo('a', { dueDate: '2026-12-29T00:00:00.000Z' }), evening), false);
  assert.equal(isLate(todo('a', { dueDate: '2026-12-28T00:00:00.000Z' }), evening), true);
  assert.equal(isLate(todo('a', { dueDate: '2026-12-28T00:00:00.000Z', done: true }), evening), false);
  assert.equal(daysUntil(null), null);
  assert.equal(daysUntil('not a date'), null);
});

test('a shared to-do reads in the reader\'s language, then English, then as written', () => {
  const template = { title: 'Lebenslauf', translations: { en: 'CV', tr: 'Özgeçmiş' } };
  assert.equal(todoTitle(todo('a', { template }), 'tr'), 'Özgeçmiş');
  assert.equal(todoTitle(todo('a', { template }), 'de'), 'CV');
  assert.equal(todoTitle(todo('a', { template: { title: 'Lebenslauf', translations: {} } }), 'tr'), 'Lebenslauf');
  assert.equal(todoTitle(todo('own'), 'tr'), 'own');
});

test('a new to-do is trimmed, never empty, and within the server\'s limit', () => {
  assert.equal(newTitle('  buy milk '), 'buy milk');
  assert.equal(newTitle('   '), null);
  assert.equal(newTitle('x'.repeat(MAX_TITLE + 1)), null);
  const limits = readFileSync(new URL('../../../../src/lib/textLimits.ts', import.meta.url), 'utf8');
  assert.ok(limits.includes(`todoTitle: ${MAX_TITLE},`), 'the server\'s title limit moved');
});

test('ticking changes one row, and the finished ones form their own section', () => {
  const list = { todos: [todo('a'), todo('b')], open: [] };
  const next = withDone(list, 'a', true);
  assert.deepEqual(sections(next).active.map((t) => t.id), ['b']);
  assert.deepEqual(sections(next).done.map((t) => t.id), ['a']);
  assert.equal(list.todos[0].done, false);
});
