import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// WCAG 4.1.3: a form's error appears somewhere the reader is not looking — above
// the form, while focus is still on the button. `role="alert"` is what makes a
// screen reader say it. A hundred screens had the red box and not the role.
// Field errors are the exception: <Input>/<Select> tie them to their field with
// aria-describedby, which reads them when focus lands there. No browser needed.

const root = join(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);

/** Opening tags of `{someError && <p className="… text-red-600">` that carry no role. */
function silentErrors(source: string): string[] {
  const shown = /\{(?:\w*[eE]rror\w*|\w*[eE]rr)(?:\.\w+)?(?: && [^({<]{0,60})? && \(?\s*(<(?:p|div|span)[^>]*>)/g;
  return [...source.matchAll(shown)].map((m) => m[1]).filter((tag) => /text-red-/.test(tag) && !/\brole=/.test(tag));
}

test('the detector tells an announced error from a silent one', { tag: '@smoke' }, () => {
  expect(silentErrors('{error && <p className="text-red-600">{error}</p>}')).toHaveLength(1);
  expect(silentErrors('{formError && (\n  <div className="bg-red-50 text-red-700">')).toHaveLength(1);
  expect(silentErrors('{error && <p role="alert" className="text-red-600">{error}</p>}')).toHaveLength(0);
});

test('every error message on a screen is announced', { tag: '@smoke' }, () => {
  const silent = sources(join(root, 'src'))
    .filter((f) => !relative(root, f).startsWith('src/components/ui/'))
    .flatMap((f) => silentErrors(readFileSync(f, 'utf8')).map((tag) => `${relative(root, f)}: ${tag.slice(0, 90)}`));
  expect(silent, 'add role="alert" (or use LoadErrorLine / a toast)').toEqual([]);
});
