import { test, expect } from '@playwright/test';
import { dictionaries } from '../src/i18n/dictionaries';
import { overlayEntries, applyVerticalOverlay } from '../src/i18n/verticalOverlays';

// Validates the vertical terminology overlays (#2354). A Playwright-run unit
// spec (like program-templates.unit) because verticalOverlays imports through
// the `@/` alias, which the plain node runner used by check:i18n cannot resolve.

function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(out, flatten(v as Record<string, unknown>, key));
    else out[key] = v;
  }
  return out;
}

test('INTERNSHIP overrides nothing — the no-op guarantee', () => {
  for (const { vertical, overlay } of overlayEntries()) {
    if (vertical === 'INTERNSHIP') {
      expect(Object.keys(overlay).length, 'INTERNSHIP overlay must stay empty').toBe(0);
    }
  }
  // And applying it returns the very same object (referential identity).
  for (const locale of ['en', 'tr', 'de'] as const) {
    const base = dictionaries[locale];
    expect(applyVerticalOverlay(base, locale, 'INTERNSHIP')).toBe(base);
    expect(applyVerticalOverlay(base, locale, null)).toBe(base);
  }
});

test('every overlay key already exists in the base dictionary — no key is added', () => {
  for (const { vertical, locale, overlay } of overlayEntries()) {
    const baseFlat = flatten(dictionaries[locale] as Record<string, unknown>);
    for (const key of Object.keys(flatten(overlay as Record<string, unknown>))) {
      expect(key in baseFlat, `${vertical}/${locale}: overlay key "${key}" does not exist in base — a typo is a silent no-op`).toBe(true);
    }
  }
});

test('overlays REPLACE leaves and leave everything else untouched', () => {
  const en = dictionaries.en;
  const merged = applyVerticalOverlay(en, 'en', 'MARKETING');
  // Replaced.
  expect((merged.candidates as { title: string }).title).toBe('Leads');
  expect((merged.nav as { candidates: string }).candidates).toBe('Leads');
  // Untouched sibling in the same namespace.
  expect((merged.candidates as { inactive: string }).inactive).toBe((en.candidates as { inactive: string }).inactive);
  // A whole other namespace is the same reference (deep-merge only copies the touched path).
  expect(merged.common).toBe(en.common);
  // Base is never mutated.
  expect((en.candidates as { title: string }).title).toBe('Candidates');
});

// The machine-checkable half of #2426/#2427's acceptance ("no mentorship word
// is left on /admin/companies or the board"). The e2e proves what the browser
// paints; this proves the same thing for every key of the namespaces those two
// screens own, in all three locales — including the ones only a dialog or a
// hover card renders, which no innerText assertion can reach while it is shut.
// A new key added to any of these namespaces is checked the day it lands.
const SCREEN_NAMESPACES = [
  // /admin/companies: the page, its create/edit dialog, its entitlements
  // dialog, its day-one empty state.
  'companiesPage',
  'companyForm',
  'entitlements',
  'emptyStates.companies',
  // The stage board: the page, and the person hover card on every card's
  // owner chip. `emptyStates.board.adminBody` by key, not namespace — its
  // sibling `mentorBody` belongs to /mentor/board, a surface these two issues
  // do not cover (it still reads "mentees", deliberately).
  'board',
  'adminBoard',
  'emptyStates.board.adminBody',
  'personCard',
];

const MENTORSHIP_WORDS = /mentee|mentor|internship|staj|praktik/i;

test('no MARKETING string on /admin/companies or the board reads like the internship product', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const merged = applyVerticalOverlay(dictionaries[locale], locale, 'MARKETING');
    const flat = flatten(merged as unknown as Record<string, unknown>);
    for (const ns of SCREEN_NAMESPACES) {
      const keys = Object.keys(flat).filter((k) => k === ns || k.startsWith(`${ns}.`));
      expect(keys.length, `${locale}: "${ns}" matched no key — the namespace was renamed or removed`).toBeGreaterThan(0);
      for (const key of keys) {
        expect(
          MENTORSHIP_WORDS.test(String(flat[key])),
          `${locale}: ${key} = "${String(flat[key])}" still names the internship product to a MARKETING tenant`
        ).toBe(false);
      }
    }
  }
});

// The public statements every marketing footer links to (docs/worlds.md). The
// /ai task list is an array, which flatten() keeps as one leaf, so each
// namespace is checked as its serialized whole.
const PUBLIC_STATEMENT_NAMESPACES = ['ai', 'privacy'] as const;

test('the AI page and the privacy notice describe no mentorship feature to a MARKETING visitor', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const merged = applyVerticalOverlay(dictionaries[locale], locale, 'MARKETING');
    for (const ns of PUBLIC_STATEMENT_NAMESPACES) {
      const text = JSON.stringify(merged[ns]);
      expect(text.match(MENTORSHIP_WORDS)?.[0], `${locale}: "${ns}" still describes the internship product`).toBeUndefined();
    }
    expect(merged.publicProfile.mentor, `${locale}: a rep's profile badge`).not.toMatch(MENTORSHIP_WORDS);
  }
});

test('each locale that carries a MARKETING override localizes it, not a copy of English', () => {
  const tr = applyVerticalOverlay(dictionaries.tr, 'tr', 'MARKETING');
  // "Fırsat" is reserved for the deal/pipeline concept (#2498); the person list is
  // "Müşteri Adayları", not a literal translation of the English "Leads" override.
  expect((tr.candidates as { title: string }).title).toBe('Müşteri Adayları');
});

// The bell rows a sales org produces (a rep assignment, bulk or single, a rep
// change, the registration/duplicate checks, a role convert) are rendered from
// `notifications.events` — they must speak sales there too. `{mentorName}` /
// `{menteeName}` are the template's parameter NAMES, not words a reader sees,
// so they are stripped before the check.
const MARKETING_EVENTS = [
  'mentorship_request.mentorAssigned',
  'mentorship_request.menteeAssigned',
  'mentorship.mentorChanged',
  'mentorship.reassignedAway',
  'mentorship.assignmentCorrected',
  'mentorship.bulkAssigned',
  'mentorship.bulkReassignedAway',
  'mentorship.autoLinkUnavailable',
  'mentorship.autoLinkSkipped',
  'duplicate.suspected',
  'role_changed.toMentor',
  'role_changed.toMentee',
];

test('the notification rows a MARKETING org triggers do not read like the internship product', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const merged = applyVerticalOverlay(dictionaries[locale], locale, 'MARKETING');
    const events = (merged.notifications as { events: Record<string, string> }).events;
    for (const key of MARKETING_EVENTS) {
      const text = events[key].replace(/\{\w+\}/g, '');
      expect(MENTORSHIP_WORDS.test(text), `${locale}: notifications.events.${key} = "${events[key]}"`).toBe(false);
    }
  }
});

// The product name is never written in an overlay (#2936): a sentence that
// names the product carries `{product}`, filled by applyVerticalOverlay() from
// the caller's brand. Fictional names only — the fill must not care what it is.
type Leaf = { locale: 'en' | 'tr' | 'de'; key: string; value: string };
function marketingOverlayLeaves(): Leaf[] {
  const out: Leaf[] = [];
  for (const { vertical, locale, overlay } of overlayEntries()) {
    if (vertical !== 'MARKETING') continue;
    for (const [key, value] of Object.entries(flatten(overlay as Record<string, unknown>))) {
      out.push({ locale: locale as Leaf['locale'], key, value: JSON.stringify(value) });
    }
  }
  return out;
}

test('a MARKETING overlay names the product in the same sentences in every locale', () => {
  const named = marketingOverlayLeaves().filter((l) => l.value.includes('{product}'));
  const keysOf = (loc: string) => named.filter((l) => l.locale === loc).map((l) => l.key).sort();
  expect(keysOf('en').length).toBeGreaterThan(0);
  expect(keysOf('tr')).toEqual(keysOf('en'));
  expect(keysOf('de')).toEqual(keysOf('en'));
});

test('{product} is filled while merging, in the overlay strings only', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const base = dictionaries[locale];
    const baseFlat = flatten(base as unknown as Record<string, unknown>);
    const merged = applyVerticalOverlay(base, locale, 'MARKETING', { product: 'Acme Pipeline' });
    const flat = flatten(merged as unknown as Record<string, unknown>);
    // The overlay's own sentences carry the name and no token.
    expect(flat['auth.signinSubtitle']).toContain('Acme Pipeline');
    expect(flat['publicProfile.poweredBy']).toBe('Acme Pipeline');
    expect(JSON.stringify(merged.messages)).not.toContain('{product}');
    // A BASE string's {product} is the renderer's to fill, and stays as written.
    expect(flat['auth.wrongWorld']).toBe(baseFlat['auth.wrongWorld']);
    expect(flat['auth.wrongWorld']).toContain('{product}');
    // The base is never mutated.
    expect(JSON.stringify(base)).not.toContain('Acme Pipeline');
  }
});

test('no overlay string keeps a {product} token once a name is given', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const merged = applyVerticalOverlay(dictionaries[locale], locale, 'MARKETING', { product: 'Northwind' });
    const flat = flatten(merged as unknown as Record<string, unknown>);
    for (const { key } of marketingOverlayLeaves().filter((l) => l.locale === locale)) {
      expect(JSON.stringify(flat[key]), `${locale}: ${key}`).not.toContain('{product}');
    }
  }
});

test('two names never bleed into each other (the filled overlay is cached per name)', () => {
  const a = applyVerticalOverlay(dictionaries.de, 'de', 'MARKETING', { product: 'Acme' });
  const b = applyVerticalOverlay(dictionaries.de, 'de', 'MARKETING', { product: 'Northwind' });
  expect((a.publicProfile as { poweredBy: string }).poweredBy).toBe('Acme');
  expect((b.publicProfile as { poweredBy: string }).poweredBy).toBe('Northwind');
});

test('the fill is literal — a name with replacement patterns prints as written', () => {
  const merged = applyVerticalOverlay(dictionaries.en, 'en', 'MARKETING', { product: 'A$&B' });
  expect((merged.publicProfile as { poweredBy: string }).poweredBy).toBe('A$&B');
});

test('a name changes nothing about the INTERNSHIP no-op', () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const base = dictionaries[locale];
    expect(applyVerticalOverlay(base, locale, 'INTERNSHIP', { product: 'Acme' })).toBe(base);
    expect(applyVerticalOverlay(base, locale, null, { product: 'Acme' })).toBe(base);
  }
});

test('without a name the token is left as written (the 3-argument form)', () => {
  const merged = applyVerticalOverlay(dictionaries.en, 'en', 'MARKETING');
  expect((merged.publicProfile as { poweredBy: string }).poweredBy).toBe('{product}');
});

// #3872: a MARKETING rep whose lead an admin (or the dispatcher) moved hears only
// that it was taken — never "assigned to you by mistake" (it rarely was), and
// never who has it now. Both modes of the transfer read the same sentence.
test('MARKETING: the previous owner is told the record was taken, naming no one', () => {
  const expected = {
    en: 'An admin took the {menteeName} record from you.',
    tr: 'Yönetici {menteeName} kaydını senden aldı.',
    de: 'Ein Admin hat dir den Datensatz {menteeName} abgenommen.',
  } as const;
  for (const locale of ['en', 'tr', 'de'] as const) {
    const flat = flatten(applyVerticalOverlay(dictionaries[locale], locale, 'MARKETING') as Record<string, unknown>);
    for (const key of ['mentorship.assignmentCorrected', 'mentorship.reassignedAway']) {
      const hit = Object.entries(flat).find(([k]) => k.endsWith(`events.${key}`));
      expect(hit?.[1], `${locale} ${key}`).toBe(expected[locale]);
    }
  }
});
