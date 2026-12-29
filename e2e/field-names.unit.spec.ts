import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// #4228: every field has a name a screen reader can say: a label or an
// aria-label. A placeholder does not count: it is gone as soon as somebody types,
// and not every screen reader falls back to it. A source scan, so it sees
// fields no e2e run opens. It cannot see a name given by a wrapper elsewhere;
// give the field its own. No browser needed.

const root = join(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);

/** Line numbers of the fields in `source` that nothing names. */
export function namelessFields(source: string): number[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, ' '));
  const lines: number[] = [];
  for (const m of code.matchAll(/<(input|select|textarea|Input|Select|Textarea)(?=[\s/>])/g)) {
    let depth = 0;
    let end = m.index + m[0].length;
    for (; end < code.length; end++) {
      if (code[end] === '{') depth++;
      else if (code[end] === '}') depth--;
      else if (code[end] === '>' && depth === 0) break;
    }
    const tag = code.slice(m.index, end);
    if (/aria-label|aria-hidden|\blabel=|\bid=|type="(hidden|file|submit)"|name="website"/.test(tag)) continue;
    // A spread may carry the name; react-hook-form's register() never does.
    if (/\{\.\.\.(?!register\b)/.test(tag)) continue;
    const before = code.slice(0, m.index);
    if (before.lastIndexOf('<label') > before.lastIndexOf('</label')) continue;
    lines.push(before.split('\n').length);
  }
  return lines;
}

test('the scan tells a named field from a nameless one', { tag: '@smoke' }, () => {
  expect(namelessFields('<input\n value={a} onChange={(e) => set(e)} />')).toEqual([1]);
  expect(namelessFields('<label>Name <input value={a} /></label>')).toEqual([]);
  expect(namelessFields('<label>Name</label>\n<input value={a} />')).toEqual([2]);
  expect(namelessFields('<input placeholder={x} value={a} />')).toEqual([1]);
  expect(namelessFields("<Textarea {...register('a')} />")).toEqual([1]);
  expect(namelessFields('<input {...props} />')).toEqual([]);
  expect(namelessFields('<select aria-label={x} />{/* <input value /> */}')).toEqual([]);
});

test('no field is nameless', { tag: '@smoke' }, () => {
  const found = sources(join(root, 'src'))
    .map((file) => ({ file: relative(root, file).split('\\').join('/'), lines: namelessFields(readFileSync(file, 'utf8')) }))
    .flatMap(({ file, lines }) => lines.map((l) => `${file}:${l}`));
  expect(found).toEqual([]);
});
