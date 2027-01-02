import { test, expect } from '@playwright/test';
import { firstText, keyFrom } from '@/lib/technicalKey';

test('a technical name comes from the text, in every alphabet we write, and is never used twice', { tag: '@smoke' }, async () => {
  expect(keyFrom('Doğum yılın?')).toBe('dogum_yilin');
  expect(keyFrom('Öffnung & Übung')).toBe('offnung_ubung');
  expect(keyFrom('2. Which track?')).toBe('which_track');
  expect(keyFrom('Track', ['track', 'track_2'])).toBe('track_3');
  expect(keyFrom('???')).toBe('');
  expect(keyFrom('a'.repeat(200)).length).toBeLessThanOrEqual(80);
  expect(firstText({ en: ' ', tr: 'Alan' })).toBe('Alan');
});
