import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { signInPath } from '../src/lib/signInPath';

// The way back after signing in: a mail that points at a lead must end there.

test('the asked-for page and its query travel along', () => {
  expect(signInPath('/mentor/mentees/abc')).toBe('/auth/signin?callbackUrl=%2Fmentor%2Fmentees%2Fabc');
  const url = new URL(signInPath('/admin/candidates', '?stage=HIRED_660&q=a%26b&_rsc=1x'), 'http://x');
  expect(url.searchParams.get('callbackUrl')).toBe('/admin/candidates?stage=HIRED_660&q=a%26b');
});

test('a role home is where sign-in ends anyway, so it is not pinned', () => {
  for (const home of ['/', '/admin', '/mentor', '/portal', '/company', '/source', '/affiliate', '/sales']) {
    expect(signInPath(home)).toBe('/auth/signin');
    expect(signInPath(home, '?_rsc=1')).toBe('/auth/signin');
  }
});

test('nothing that is not a page of ours is passed on', () => {
  for (const bad of [null, undefined, '', 'https://evil.example', '//evil.example', '/auth/reset']) {
    expect(signInPath(bad)).toBe('/auth/signin');
  }
  expect(signInPath('/todos', `?x=${'a'.repeat(2000)}`)).toBe('/auth/signin?callbackUrl=%2Ftodos');
});

test('no page sends people to sign in without a way back', () => {
  // Both end somewhere of their own: the onboarding and the 2FA setup gate.
  const plain = ['src/app/onboarding/page.tsx', 'src/app/security-setup/page.tsx'];
  const files = ['src/app', 'src/components'].flatMap((dir) =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx')).map((f) => join(dir, f)),
  );
  const found = files.filter((f) => /redirect\(\s*['"]\/auth\/signin['"]\s*\)/.test(readFileSync(f, 'utf8')));
  expect(found.sort(), 'use redirect(await signInHere())').toEqual(plain);
});
