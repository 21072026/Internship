// When a repeating to-do comes back (src/lib/todoRepeat.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextDueDay } from '../../src/lib/todoRepeat.ts';

const day = (d) => new Date(`${d}T00:00:00.000Z`);
const next = (due, every, now) => nextDueDay(due && day(due), every, new Date(`${now}T15:00:00.000Z`)).toISOString().slice(0, 10);

test('one step on from its own day, also when it is ticked early', () => {
  assert.equal(next('2036-03-10', 'WEEK', '2036-03-10'), '2036-03-17');
  assert.equal(next('2036-03-10', 'WEEK', '2036-03-08'), '2036-03-17');
  assert.equal(next('2036-03-10', 'MONTH', '2036-03-10'), '2036-04-10');
  assert.equal(next('2036-11-10', 'QUARTER', '2036-11-10'), '2037-02-10');
  assert.equal(next('2036-03-10', 'YEAR', '2036-03-10'), '2037-03-10');
});

test('ticked late, it keeps its rhythm and never comes back late or due today', () => {
  assert.equal(next('2036-03-03', 'WEEK', '2036-03-24'), '2036-03-31');
  assert.equal(next('2036-01-15', 'MONTH', '2036-04-15'), '2036-05-15');
});

test('a month without the day takes its last one', () => {
  assert.equal(next('2037-01-31', 'MONTH', '2037-01-31'), '2037-02-28');
  assert.equal(next('2037-01-31', 'MONTH', '2037-03-05'), '2037-03-31');
  assert.equal(next('2036-02-29', 'YEAR', '2036-02-29'), '2037-02-28');
});

test('without a day it counts from today', () => {
  assert.equal(next(null, 'WEEK', '2036-03-10'), '2036-03-17');
});
