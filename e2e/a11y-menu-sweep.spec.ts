import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { prisma, seedUser, cleanupByEmail, uniqueEmail, acceptContributorTerms } from './helpers/db';
import { gotoSettled, signInAndSettle } from './helpers/auth';
import { PHONE, setLocale } from './helpers/layoutAudit';
import { navLinksForRole, visibleNavLinks, type NavRole } from '../src/lib/navLinks';
import { partnerNavLinks } from '../src/lib/partnerNavLinks';
import { verticalCapabilities } from '../src/lib/verticals';

// Three WCAG criteria a machine can decide, on every screen in the admin, mentor
// and mentee menu (#2864). The axe scan (a11y-scan.spec.ts) covers fewer screens.
//
//   1.4.12 Text Spacing  - with the criterion's own override no text starts
//                          being cut off or overlapping, and the page does not start scrolling sideways.
//   2.5.3 Label in Name  - axe `label-content-name-mismatch`.
//   3.2.1 On Focus       - focusing every control leaves the address, the window
//                          and the open dialogs as they were, and submits nothing.
//
// Deliberate truncation (`line-clamp`, `truncate`) cuts the text without the
// override too, so it is not a loss the spacing causes. German: longest strings.

const SPACING_CSS = `
  * { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
  p { margin-bottom: 2em !important; }
`;

type Seen = { clips: { key: string; text: string }[]; overlaps: { key: string; text: string }[]; sideways: boolean };

async function textState(page: Page): Promise<Seen> {
  return page.evaluate(() => {
    const clips: { key: string; text: string }[] = [];
    const keyOf = (el: Element) => {
      const parts: string[] = [];
      let node: Element | null = el;
      while (node && node !== document.body) {
        const parent: Element | null = node.parentElement;
        const tid = node.getAttribute('data-testid');
        const index = parent ? Array.from(parent.children).indexOf(node) + 1 : 1;
        parts.unshift(`${node.tagName.toLowerCase()}${tid ? `[data-testid="${tid}"]` : ''}:nth-child(${index})`);
        node = parent;
      }
      return parts.join(' > ');
    };
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
      const cs = getComputedStyle(el);
      if (!el.offsetParent && cs.position !== 'fixed') continue;
      // Visually hidden text is clipped by design and read by assistive technology.
      if (el.closest('.sr-only')) continue;
      const hides = (v: string) => v === 'hidden' || v === 'clip';
      if (!hides(cs.overflowX) && !hides(cs.overflowY)) continue;
      const clamp = cs.getPropertyValue('-webkit-line-clamp');
      if ((clamp && clamp !== 'none') || cs.textOverflow === 'ellipsis') continue;
      const text = (el.innerText || '').trim();
      if (!text) continue;
      const over =
        (hides(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) ||
        (hides(cs.overflowX) && el.scrollWidth > el.clientWidth + 1);
      if (over) clips.push({ key: keyOf(el), text: text.slice(0, 60) });
    }
    // Two texts of the normal flow painted over each other. What floats above the
    // page on purpose (a fixed or sticky bar, a badge on an icon) is left out.
    const boxes: { el: Element; r: DOMRect; text: string }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const el = node.parentElement;
      const text = (node.textContent ?? '').trim();
      if (!el || !text || el.closest('.sr-only, script, style, noscript, svg, option') || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      let floats = false;
      // Text scrolled out of its own scroll box is not painted over its neighbours.
      const view = { top: -Infinity, bottom: Infinity, left: -Infinity, right: Infinity };
      for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (['fixed', 'sticky', 'absolute'].includes(cs.position)) { floats = true; break; }
        const r = a.getBoundingClientRect();
        if (cs.overflowY !== 'visible') { view.top = Math.max(view.top, r.top); view.bottom = Math.min(view.bottom, r.bottom); }
        if (cs.overflowX !== 'visible') { view.left = Math.max(view.left, r.left); view.right = Math.min(view.right, r.right); }
      }
      if (floats) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const full of Array.from(range.getClientRects())) {
        const top = Math.max(full.top, view.top);
        const left = Math.max(full.left, view.left);
        const r = new DOMRect(left, top, Math.min(full.right, view.right) - left, Math.min(full.bottom, view.bottom) - top);
        if (r.width > 0 && r.height > 0) boxes.push({ el, r, text });
      }
    }
    boxes.sort((a, b) => a.r.top - b.r.top);
    const overlaps: { key: string; text: string }[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length && boxes[j].r.top < boxes[i].r.bottom; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.el === b.el) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        // A glyph box is taller than its letters: a few pixels are not an overlap.
        if (w > 3 && h > 0.35 * Math.min(a.r.height, b.r.height)) {
          overlaps.push({ key: `${keyOf(a.el)} / ${keyOf(b.el)}`, text: `${a.text.slice(0, 40)}" and "${b.text.slice(0, 40)}` });
        }
      }
    }
    return { clips, overlaps, sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
  });
}

async function spacingFindings(page: Page, path: string): Promise<string[]> {
  const before = await textState(page);
  const style = await page.addStyleTag({ content: SPACING_CSS });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await textState(page);
  await style.evaluate((el) => (el as unknown as HTMLElement).remove());
  const known = new Set(before.clips.map((c) => c.key));
  const found = after.clips.filter((c) => !known.has(c.key)).map((c) => `${path}: 1.4.12 ${c.key} clips "${c.text}"`);
  const knownOverlaps = new Set(before.overlaps.map((o) => o.key));
  found.push(...after.overlaps.filter((o) => !knownOverlaps.has(o.key)).map((o) => `${path}: 1.4.12 "${o.text}" overlap`));
  if (after.sideways && !before.sideways) found.push(`${path}: 1.4.12 the page scrolls sideways`);
  return found;
}

async function labelFindings(page: Page, path: string): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).analyze();
  return violations.flatMap((v) => v.nodes.map((n) => `${path}: 2.5.3 ${n.html.slice(0, 200)}`));
}

async function focusFindings(page: Page, path: string): Promise<{ found: string[]; focused: number }> {
  const result = await page.evaluate(async () => {
    const found: string[] = [];
    const opened: string[] = [];
    const realOpen = window.open;
    window.open = ((url?: string | URL) => { opened.push(String(url)); return null; }) as typeof window.open;
    let submits = 0;
    const onSubmit = (e: Event) => { submits += 1; e.preventDefault(); };
    document.addEventListener('submit', onSubmit, true);
    const dialogs = () => document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]').length;
    const state = () => `${location.href} dialogs:${dialogs()} submits:${submits} windows:${opened.length}`;
    const controls = Array.from(
      document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary, [tabindex]'),
    ).filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !(el as HTMLButtonElement).disabled);
    let focused = 0;
    let last = state();
    for (const el of controls) {
      if (!el.isConnected) continue;
      el.focus();
      if (document.activeElement === el) focused += 1;
      await new Promise((r) => setTimeout(r, 0));
      const now = state();
      if (now !== last) found.push(`${el.outerHTML.slice(0, 160)} changed "${last}" to "${now}"`);
      last = now;
    }
    // A handler may act a moment later.
    await new Promise((r) => setTimeout(r, 400));
    if (state() !== last) found.push(`something changed after the last focus: "${last}" to "${state()}"`);
    document.removeEventListener('submit', onSubmit, true);
    window.open = realOpen;
    return { found, focused };
  });
  return { found: result.found.map((f) => `${path}: 3.2.1 ${f}`), focused: result.focused };
}

test('the three checks report what they are meant to catch', async ({ page }) => {
  await gotoSettled(page, '/accessibility');
  await page.evaluate(() => {
    document.body.innerHTML = `<main>
      <div data-testid="fixed" style="width:300px;height:22px;overflow:hidden;font:16px/1.2 sans-serif">Short line of text that fits</div>
      <div data-testid="clamped" style="width:300px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;font:16px/1.2 sans-serif">Short line of text that fits</div>
      <div style="height:0;font:16px/20px sans-serif;padding-bottom:20px;width:200px">Words that fit on a line</div>
      <div style="font:16px/20px sans-serif">The next block</div>
      <button aria-label="Delete">Save changes</button>
      <button id="quiet">Quiet</button>
      <input id="jumps" aria-label="Jumps" />
    </main>`;
    document.getElementById('jumps')!.addEventListener('focus', () => { location.hash = 'elsewhere'; });
  });
  expect(await spacingFindings(page, 'fixture')).toEqual([
    expect.stringContaining('data-testid="fixed"'),
    expect.stringContaining('The next block'),
  ]);
  expect(await labelFindings(page, 'fixture')).toEqual([expect.stringContaining('Save changes')]);
  const focus = await focusFindings(page, 'fixture');
  expect(focus.focused).toBe(3);
  expect(focus.found).toEqual([expect.stringContaining('id="jumps"')]);
});

const DESKTOP = { width: 1280, height: 720 };

async function sweep(page: Page, paths: string[]): Promise<string[]> {
  const found: string[] = [];
  for (const path of paths) {
    await gotoSettled(page, path);
    await expect(page.getByRole('heading', { level: 1 }).first(), path).toBeVisible();
    // A client-fetched list is a skeleton first, and a skeleton has no text to lose.
    await expect(page.locator('main .animate-pulse:visible'), `${path} still loading`).toHaveCount(0, { timeout: 15_000 });
    // A redirect would mean another screen was measured under this name.
    expect(new URL(page.url()).pathname, 'the screen that opened').toBe(path.split('?')[0]);
    found.push(...(await spacingFindings(page, path)), ...(await labelFindings(page, path)));
    await page.setViewportSize(PHONE);
    found.push(...(await spacingFindings(page, `${path} (phone)`)));
    await page.setViewportSize(DESKTOP);
    const focus = await focusFindings(page, path);
    expect(focus.focused, `${path}: controls focused`).toBeGreaterThan(5);
    found.push(...focus.found);
  }
  return found;
}

const LANDING: Record<NavRole, string> = { ADMIN: '/admin', MENTOR: '/mentor', MENTEE: '/portal' };

for (const role of ['ADMIN', 'MENTOR', 'MENTEE'] as const) {
  test(`every screen in the ${role.toLowerCase()} menu: text spacing, label in name, focus`, async ({ page }) => {
    test.setTimeout(600_000);
    const pw = 'MenuSweep123!';
    const email = uniqueEmail(`sweep-${role.toLowerCase()}`);
    const otherEmail = uniqueEmail(`sweep-other-${role.toLowerCase()}`);
    const thirdEmail = uniqueEmail(`sweep-mentee-${role.toLowerCase()}`);
    const me = await seedUser(email, pw, role, `Sweep ${role}`);
    const mentor = role === 'MENTOR' ? me : await seedUser(otherEmail, pw, 'MENTOR', 'Sweep Mentor');
    const mentee = role === 'MENTEE' ? me : await seedUser(thirdEmail, pw, 'MENTEE', 'Sweep Mentee');
    await acceptContributorTerms(me.id);
    // A relation, so boards and lists show a row and not only their empty state.
    const relation = await prisma.mentorshipRelation.create({ data: { mentorId: mentor.id, menteeId: mentee.id } });
    try {
      await setLocale(page, 'de');
      await signInAndSettle(page, email, pw, LANDING[role]);
      const paths = [...new Set(
        visibleNavLinks(navLinksForRole(role), verticalCapabilities('INTERNSHIP')).map((l) => l.href.split('#')[0]),
      )];
      expect(paths.length).toBeGreaterThan(5);
      expect(await sweep(page, paths)).toEqual([]);
    } finally {
      await prisma.mentorshipRelation.deleteMany({ where: { id: relation.id } });
      for (const e of [email, otherEmail, thirdEmail]) await cleanupByEmail(e);
    }
  });
}

test('every screen in the company menu: text spacing, label in name, focus', async ({ page }) => {
  test.setTimeout(300_000);
  const pw = 'MenuSweep123!';
  const email = uniqueEmail('sweep-company');
  const user = await seedUser(email, pw, 'COMPANY', 'Sweep Company User');
  const org = await prisma.organization.findFirstOrThrow({ where: { slug: 'default' } });
  const company = await prisma.company.create({ data: { name: `Sweep Company ${Date.now()}`, orgId: org.id } });
  await prisma.user.update({ where: { id: user.id }, data: { companyId: company.id, orgId: org.id } });
  try {
    await setLocale(page, 'de');
    await signInAndSettle(page, email, pw, '/company');
    const paths = partnerNavLinks('COMPANY', verticalCapabilities('INTERNSHIP'), { talentPool: false }).map((l) => l.href);
    expect(await sweep(page, paths)).toEqual([]);
  } finally {
    await cleanupByEmail(email);
    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
  }
});

const PUBLIC_PAGES = [
  '/', '/features', '/release-notes', '/accessibility', '/terms', '/trust', '/ai',
  '/auth/signin', '/auth/forgot-password', '/for-companies', '/for-companies/signup',
];

test('public pages: text spacing, label in name, focus', async ({ page }) => {
  test.setTimeout(300_000);
  await setLocale(page, 'de');
  expect(await sweep(page, PUBLIC_PAGES)).toEqual([]);
});
