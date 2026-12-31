import { test, expect } from '@playwright/test';
import { demoHandoff, mainSiteUrl } from '../src/lib/demoHandoff';
import { DEMO_ACCOUNTS, demoAccountsFor, demoBlockReason, liveDemoUrl } from '../src/lib/demoMode';
import { MARKETING_ADMIN, MARKETING_DEMO_OWNERS, MARKETING_DEMO_PARTNER } from '../prisma/seed-demo-marketing.mjs';

// What the public demo does not serve itself: its database is wiped twice a day,
// so an enquiry written there is lost (docs/DEMO.md).

test('the demo root opens the choice of role, in the language of the address', () => {
  expect(demoHandoff('/', '?utm_source=crm', undefined)).toBe('/demo?utm_source=crm');
  expect(demoHandoff('/de', '', undefined)).toBe('/de/demo');
  // `/for-companies` asks for the company side; the choice of role reads it.
  expect(demoHandoff('/tr', '?role=company', undefined)).toBe('/tr/demo?role=company');
});

test('every page with an enquiry or sign-up form leads to the main site', () => {
  for (const path of ['/signup', '/for-companies', '/for-companies/signup', '/apply-as-mentor', '/auth/register', '/signup/']) {
    const target = new URL(demoHandoff(path, '', undefined)!);
    expect(target.origin).toBe('https://interncrm.com');
    expect(target.pathname).toBe(path.replace(/\/$/, ''));
    expect(target.searchParams.get('utm_source')).toBe('demo');
  }
});

test('plan, campaign and language survive the way over', () => {
  const kept = new URL(demoHandoff('/signup', '?plan=program&utm_source=linkedin', 'tr')!);
  expect(kept.pathname).toBe('/tr/signup');
  expect(kept.searchParams.get('plan')).toBe('program');
  expect(kept.searchParams.get('utm_source')).toBe('linkedin');
  expect(kept.searchParams.get('utm_campaign')).toBeNull();
  // The address outranks the cookie, and a cookie nobody set correctly is ignored.
  expect(new URL(demoHandoff('/de/for-companies', '', 'tr')!).pathname).toBe('/de/for-companies');
  expect(new URL(demoHandoff('/signup', '', 'xx')!).pathname).toBe('/signup');
});

test('the product itself, and links made inside the demo, stay on the demo', () => {
  for (const path of ['/demo', '/auth/signin', '/admin', '/portal', '/pricing', '/apply/abc', '/api/health', '/signups']) {
    expect(demoHandoff(path, '', undefined)).toBeNull();
  }
  expect(demoHandoff('/auth/register', '?token=abc', undefined)).toBeNull();
  expect(demoHandoff('/auth/register', '?ref=abc', undefined)).toBeNull();
  // A demo record to come back to does not exist on the main site.
  const register = new URL(demoHandoff('/auth/register', '?callbackUrl=%2Fprojects%2Fdemo&utm_source=x', undefined)!);
  expect([...register.searchParams]).toEqual([['utm_source', 'x']]);
});

test('a link to the main site names the control it came from', () => {
  const url = new URL(mainSiteUrl('/signup', 'de', 'banner'));
  expect(url.pathname).toBe('/de/signup');
  expect(url.searchParams.get('utm_content')).toBe('banner');
});

test('the demo offers the company side, and refuses the files a company could upload', () => {
  expect(DEMO_ACCOUNTS.map((a) => a.role)).toEqual(['admin', 'mentor', 'mentee', 'company']);
  expect(demoBlockReason('/api/companies/abc/logo')).toBe('uploads a file');
  expect(demoBlockReason('/api/mentorship/abc/follow-up-images')).toBe('uploads a file');
  // A route that also takes plain text stays open; it refuses the file itself.
  expect(demoBlockReason('/api/messages')).toBeNull();
});

test('the marketing demo leads to its own main site, and nowhere while none is named', () => {
  const before = process.env.MARKETING_SITE_URL;
  try {
    delete process.env.MARKETING_SITE_URL;
    expect(demoHandoff('/', '', undefined, 'MARKETING')).toBe('/demo');
    expect(demoHandoff('/signup', '', undefined, 'MARKETING')).toBeNull();
    process.env.MARKETING_SITE_URL = 'https://acme-sales.example/';
    const form = new URL(demoHandoff('/signup', '?utm_source=x', 'de', 'MARKETING')!);
    expect(form.toString()).toBe('https://acme-sales.example/de?utm_source=x#demo');
    expect(new URL(demoHandoff('/auth/register', '', undefined, 'MARKETING')!).hash).toBe('#demo');
    expect(new URL(demoHandoff('/partner', '', undefined, 'MARKETING')!).pathname).toBe('/partner');
    expect(demoHandoff('/auth/register', '?token=abc', undefined, 'MARKETING')).toBeNull();
    expect(demoHandoff('/pricing', '', undefined, 'MARKETING')).toBeNull();
    // The internship demo next to it is unchanged.
    expect(new URL(demoHandoff('/signup', '', undefined)!).origin).toBe('https://interncrm.com');
  } finally {
    if (before === undefined) delete process.env.MARKETING_SITE_URL;
    else process.env.MARKETING_SITE_URL = before;
  }
});

test('the marketing site links to a live demo only where one is named', () => {
  const before = process.env.MARKETING_DEMO_URL;
  try {
    for (const none of [undefined, '', 'demo.acme-sales.example', 'javascript:alert(1)']) {
      if (none === undefined) delete process.env.MARKETING_DEMO_URL;
      else process.env.MARKETING_DEMO_URL = none;
      expect(liveDemoUrl(true, 'hero')).toBeNull();
    }
    process.env.MARKETING_DEMO_URL = 'https://demo.acme-sales.example';
    const url = new URL(liveDemoUrl(true, 'footer', 'tr')!);
    expect(url.origin + url.pathname).toBe('https://demo.acme-sales.example/tr');
    expect(url.searchParams.get('utm_content')).toBe('footer');
    expect(new URL(liveDemoUrl(false, 'footer')!).hostname).toBe('demo.interncrm.com');
  } finally {
    if (before === undefined) delete process.env.MARKETING_DEMO_URL;
    else process.env.MARKETING_DEMO_URL = before;
  }
});

test('the marketing demo offers people its seed creates', () => {
  const seeded = [MARKETING_ADMIN, MARKETING_DEMO_PARTNER, ...MARKETING_DEMO_OWNERS].map((p: { local: string }) => `${p.local}@demo.example.com`);
  for (const a of demoAccountsFor(true)) expect(seeded).toContain(a.email);
  expect(demoAccountsFor(false)).toBe(DEMO_ACCOUNTS);
});
