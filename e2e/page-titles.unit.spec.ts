import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { dictionaries } from '../src/i18n/dictionaries';
import { pageTitleFor } from '../src/lib/pageTitles';

/**
 * WCAG 2.4.2 (#4356): every page says in its tab what it is. A page either
 * exports its own metadata or is known to `pageTitleFor()`; a new page that is
 * neither would show the product's home title and fails here.
 */
const APP = path.join(__dirname, '../src/app');

/** Pages that keep the product's title, each with its reason. */
const EXEMPT: Record<string, string> = {
  '/': 'the home page: the product title is its title',
  '/auth/resume': 'signs the browser back in and moves on, never read',
  '/embed': 'a frame on another site, titled by that site',
  '/embed/home': 'a frame on another site, titled by that site',
  '/m/[token]': 'the result of a mail button; the heading names what happened',
  '/mentor/e2e-error': 'test-only page',
  '/portal/e2e-error': 'test-only page',
};

function pages(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? pages(full) : e.name === 'page.tsx' ? [full] : [];
  });
}

const DECLARES = /export (const|async function|function) (metadata|generateMetadata)\b/;
/** `metadata = NO_INDEX` (or a spread of it) sets robots, not a title. */
const ROBOTS_ONLY = /export const metadata(: Metadata)? = (NO_INDEX;|\{ \.\.\.NO_INDEX(?!.*title).*\};)/;
/** A page whose whole job is to send the visitor elsewhere has no tab of its own. */
const ONLY_REDIRECTS = (src: string) => /^\s*(permanentRedirect|redirect)\(/m.test(src) && !/return\s*\(?\s*</.test(src);

test('every page names itself in the tab, in every language', { tag: '@smoke' }, () => {
  const nameless: string[] = [];
  for (const file of pages(APP)) {
    const src = fs.readFileSync(file, 'utf8');
    const route = '/' + path.relative(APP, path.dirname(file)).split(path.sep).filter((s) => s && !s.startsWith('(')).join('/');
    if (EXEMPT[route] || (DECLARES.test(src) && !ROBOTS_ONLY.test(src)) || ONLY_REDIRECTS(src)) continue;
    const url = route.replace(/\[[^\]]+\]/g, 'x1');
    for (const [locale, t] of Object.entries(dictionaries)) {
      if (!pageTitleFor(url, t)?.trim()) nameless.push(`${route} (${locale})`);
    }
  }
  expect(nameless, 'add the page to src/lib/pageTitles.ts or export metadata').toEqual([]);
});

test('a page is called what its menu calls it, and a detail page never shows a record', { tag: '@smoke' }, () => {
  const t = dictionaries.en;
  expect(pageTitleFor('/admin/candidates', t)).toBe(t.nav.candidates);
  expect(pageTitleFor('/admin/candidates/abc', t)).toBe(t.nav.candidates);
  expect(pageTitleFor('/admin/candidates/', t)).toBe(t.nav.candidates);
  // `exact` menu entries do not lend their name to everything below them.
  expect(pageTitleFor('/admin/no-such-page', t)).toBeNull();
  expect(pageTitleFor('/mentor/mentees/new', t)).toBe(t.mentor.newMentee);
  expect(pageTitleFor(null, t)).toBeNull();
});
