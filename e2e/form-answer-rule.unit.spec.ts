import { test, expect } from '@playwright/test';
import { answerCounts, answeredWith, answerText, owesAnswers, parseAnswerFilter } from '../src/lib/forms/answerRule';

// How a form's answers are counted and read back (src/lib/forms/answerRule.ts).

const L = (en: string, tr = en) => ({ en, tr, de: en });
const words = { yes: 'Evet', no: 'Hayır' };
const track = { key: 'track', type: 'MULTI_SELECT' as const, labels: L('Track'), options: [{ value: 'web', labels: L('Web') }, { value: 'data', labels: L('Data', 'Veri') }] };

test('a bar per offered answer, in the form\'s order, and one for an option taken out since', { tag: '@smoke' }, () => {
  expect(answerCounts(track, [['data', 'web'], ['data'], [], null, ['old']])).toEqual([
    { value: 'web', count: 1 },
    { value: 'data', count: 2 },
    { value: 'old', count: 1 },
  ]);
  expect(answerCounts({ key: 'b', type: 'BOOLEAN', labels: L('B') }, [false, true, false])).toEqual([{ value: 'true', count: 1 }, { value: 'false', count: 2 }]);
  expect(answerCounts({ key: 't', type: 'TEXT', labels: L('T') }, ['x'])).toBeNull();
});

test('an answer reads as its label; "no" is an answer and nothing is not', { tag: '@smoke' }, () => {
  expect(answerText(track, ['data', 'old'], 'tr', words)).toBe('Veri, old');
  expect(answerText({ key: 'b', type: 'BOOLEAN', labels: L('B') }, false, 'tr', words)).toBe('Hayır');
  expect(answerText(track, [], 'tr', words)).toBe('');
  expect(answeredWith(false, 'false')).toBe(true);
  expect(answeredWith(undefined, 'undefined')).toBe(false);
  expect(parseAnswerFilter('track:a:b')).toEqual({ key: 'track', value: 'a:b' });
  expect(parseAnswerFilter('track:')).toBeNull();
});

test('who still owes an answer: a required question open, or nothing said at all', { tag: '@smoke' }, () => {
  const asked = [{ key: 'a', required: true }, { key: 'b', required: false }];
  expect(owesAnswers(asked, { b: 'x' })).toBe(true);
  expect(owesAnswers(asked, { a: false })).toBe(false);
  expect(owesAnswers([{ key: 'b', required: false }], {})).toBe(true);
  expect(owesAnswers([{ key: 'b', required: false }, { key: 'c', required: false }], { c: 1 })).toBe(false);
  expect(owesAnswers([], {})).toBe(false);
});
