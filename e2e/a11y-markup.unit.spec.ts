import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// Three markup mistakes the accessibility sweep kept finding on screens the
// scheduled axe scan does not open. A source scan, so it sees all of them.
// No browser needed.

const root = join(__dirname, '..');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);

function find(pattern: RegExp): string[] {
  return sources(join(root, 'src')).flatMap((file) => {
    const code = readFileSync(file, 'utf8');
    return [...code.matchAll(pattern)].map((m) => `${relative(root, file).split('\\').join('/')}:${code.slice(0, m.index).split('\n').length}`);
  });
}

test('a column without a title is an empty <td>, not an empty <th>', { tag: '@smoke' }, () => {
  expect(find(/<th(?:\s[^>]*)?(?:\/>|>\s*<\/th>)/g)).toEqual([]);
});

test('an icon button is not drawn in gray-300 (1.5:1 on white)', { tag: '@smoke' }, () => {
  expect(find(/(?<![\w:-])text-gray-300 hover:text-(?:gray|red|blue)-/g)).toEqual([]);
});

test('a control shown on hover is also shown on keyboard focus', { tag: '@smoke' }, () => {
  const hidden = find(/className="[^"]*\bopacity-0\b(?![^"]*focus)[^"]*group-hover:opacity-100(?![^"]*focus)[^"]*"/g);
  expect(hidden).toEqual([]);
});

// WCAG 1.3.5: a field for the person's own e-mail, phone or password names its
// purpose, so the browser can fill it in. A field about someone else says "off",
// or the browser offers the wrong person's address.
test('every e-mail, phone and password field states its autocomplete purpose', { tag: '@smoke' }, () => {
  const missing = sources(join(root, 'src')).filter((file) => !/[\\/]admin[\\/]/.test(file)).flatMap((file) => {
    const code = readFileSync(file, 'utf8');
    return [...code.matchAll(/<(?:[Ii]nput|EmailInput)\b/g)].flatMap((m) => {
      let depth = 0;
      let end = m.index!;
      while (end < code.length && !(code[end] === '>' && depth === 0)) {
        if (code[end] === '{') depth++;
        if (code[end] === '}') depth--;
        end++;
      }
      const tag = code.slice(m.index, end);
      return /^<EmailInput|\btype="(?:email|tel|password)"/.test(tag) && !/\bautoComplete=/.test(tag)
        ? [`${relative(root, file).split('\\').join('/')}:${code.slice(0, m.index).split('\n').length}`]
        : [];
    });
  });
  expect(missing).toEqual([]);
});

// `sr-only` is position:absolute. In a scrolling table its containing block is the
// page, so the hidden text sits off to the right and the whole page scrolls sideways.
test('a hidden column title is contained by its own cell', { tag: '@smoke' }, () => {
  expect(find(/<t[hd](?![^>]*\b(?:relative|sticky)\b)[^>]*>\s*<span className="sr-only/g)).toEqual([]);
});
