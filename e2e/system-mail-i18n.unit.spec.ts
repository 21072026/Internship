// The last English-only system mails, now written per recipient (#1720) — pure
// node, no browser, no database.
//
// Same reasoning as e2e/email-groups-footer.unit.spec.ts: the Playwright config
// blanks SMTP_USER, so sendEmail() short-circuits to a SKIPPED EmailLog row
// before it ever builds a MIME part, and EmailLog stores no body. Nothing in
// this repo can inspect a rendered e-mail end to end, so "does the invitation
// arrive in Turkish" is asserted against the dictionary blocks the senders read
// and against the fragments they build, exported through `__testable`.
//
// The second half of the file is a source scan. It is the part that actually
// prevents the regression: a new mail (or a re-edit of an old one) can quietly
// hardcode an English sentence and every runtime test still passes, because
// there is no runtime to fail. The scan names the string and the file instead.
//
// Playwright (not `node --test`) because it resolves the tsconfig `@/` paths.
import { test, expect } from '@playwright/test';
import { mailServiceSource } from './support/mailServiceSource';
import fs from 'node:fs';
import path from 'node:path';
import { __testable } from '@/services/emailService';
import { getDictionary } from '@/i18n/dictionaries';
import { dictionaryFor } from '@/i18n/emailDictionary';
import { locales, type Locale } from '@/i18n/config';
import { mailHtml } from '@/lib/mailText';

// unsubscribeFooterHtml (pulled in transitively) mints tokens with
// requireServerSecret(), which throws when NEXTAUTH_SECRET is unset (#870).
process.env.NEXTAUTH_SECRET ||= 'unit-test-secret';

const {
  resolveLocale,
  timeZoneNote,
  inMinutesText,
  organizerTimeLine,
  participantClocks,
  activityDigestTable,
  invitationBody,
  assignedEmailParts,
} = __testable;

const source = mailServiceSource();

/** The `notifications.<x>Email` blocks this issue introduced, per locale. */
const MAIL_BLOCKS = [
  'invitationEmail',
  'passwordResetEmail',
  'verificationEmail',
  'meetingInviteEmail',
  'meetingReminderEmail',
  'meetingSeriesReminderEmail',
  'mentorDigestEmail',
  'activityDigestEmail',
  'unreadDigestEmail',
  'emailTimes',
] as const;

type Flat = Record<string, string>;

function flatten(value: unknown, prefix = ''): Flat {
  const out: Flat = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') Object.assign(out, flatten(v, key));
    else out[key] = String(v);
  }
  return out;
}

function block(locale: Locale, name: (typeof MAIL_BLOCKS)[number]): Flat {
  return flatten(getDictionary(locale).notifications[name]);
}

/** Every `{token}` in a string, in document order. */
function placeholders(s: string): string[] {
  return [...s.matchAll(/\{[a-zA-Z]+\}/g)].map((m) => m[0]).sort();
}

test.describe('every system mail exists in all three languages', () => {
  for (const name of MAIL_BLOCKS) {
    test(`${name} is complete in en, tr and de`, { tag: '@smoke' }, () => {
      const en = block('en', name);
      const keys = Object.keys(en);
      expect(keys.length, `${name} has no keys`).toBeGreaterThan(0);

      for (const locale of locales) {
        const dict = block(locale, name);
        // Key parity is also enforced by scripts/check-i18n.ts; asserted here so
        // a failure names the mail rather than a flattened dotted path.
        expect(Object.keys(dict).sort(), `${locale}.${name} keys`).toEqual(keys.slice().sort());
        for (const key of keys) {
          expect(dict[key].trim(), `${locale}.${name}.${key} is empty`).not.toBe('');
        }
      }
    });

    test(`${name} interpolates the same tokens in every language`, () => {
      const en = block('en', name);
      for (const locale of locales.filter((l) => l !== 'en')) {
        const dict = block(locale, name);
        for (const key of Object.keys(en)) {
          // The senders interpolate by NAME, so a translation that drops (or
          // invents) a token renders a mail with a literal "{name}" in it — or
          // silently loses the value entirely.
          expect(placeholders(dict[key]), `${locale}.${name}.${key} placeholders`).toEqual(placeholders(en[key]));
        }
      }
    });

    test(`${name} is actually translated, not copied from English`, () => {
      const en = block('en', name);
      // A few one-word labels legitimately coincide across languages ("Mentee",
      // "Login", "Mentor"). What must not happen is a whole block sitting in
      // English under a Turkish or German key, so the assertion is on the bulk
      // of the block rather than on every single string.
      for (const locale of locales.filter((l) => l !== 'en')) {
        const dict = block(locale, name);
        const keys = Object.keys(en);
        const identical = keys.filter((k) => dict[k] === en[k]).length;
        expect(identical, `${locale}.${name}: ${identical}/${keys.length} strings are still the English ones`).toBeLessThan(
          Math.ceil(keys.length / 2),
        );
      }
    });
  }
});

test.describe('a recipient with no preference still gets a working mail', () => {
  test('resolveLocale falls back to the default locale, never to nothing', { tag: '@smoke' }, () => {
    expect(resolveLocale(null)).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale('')).toBe('en');
    expect(resolveLocale('fr')).toBe('en');
    expect(resolveLocale('tr')).toBe('tr');
    expect(resolveLocale('de')).toBe('de');
  });
});

test.describe('the fragments every meeting mail shares follow the body', () => {
  test('the timezone footer is written in the mail\'s language', { tag: '@smoke' }, () => {
    const en = timeZoneNote('Europe/Berlin', 'en');
    const tr = timeZoneNote('Europe/Berlin', 'tr');
    const de = timeZoneNote('Europe/Berlin', 'de');
    for (const html of [en, tr, de]) {
      expect(html).toContain('Europe/Berlin');
      expect(html).toContain('/account#timezone');
      // No unresolved token ever reaches a recipient.
      expect(html).not.toMatch(/\{[a-zA-Z]+\}/);
    }
    expect(tr).not.toBe(en);
    expect(de).not.toBe(en);
    // Omitting the locale keeps the pre-#1720 behaviour for the templates that
    // are still English — a translated footer under an English body is the bug
    // this used to guard against, and it still is.
    expect(timeZoneNote('Europe/Berlin')).toBe(en);
  });

  test('"in about N minutes" has a real singular in each language', () => {
    for (const locale of locales) {
      const one = inMinutesText(1, locale);
      const many = inMinutesText(7, locale);
      expect(one).not.toContain('{n}');
      expect(many).toContain('7');
      expect(one).not.toBe(many);
    }
    expect(inMinutesText(7, 'tr')).not.toBe(inMinutesText(7, 'en'));
    expect(inMinutesText(7, 'de')).not.toBe(inMinutesText(7, 'en'));
  });

  test('the organizer-clock line names the organizer in the reader\'s language', () => {
    const at = new Date('2026-09-10T09:00:00Z');
    const named = organizerTimeLine(at, 'Europe/Istanbul', 'America/New_York', 'Ayşe', 'tr');
    expect(named).toContain('Ayşe');
    expect(named).not.toMatch(/\{[a-zA-Z]+\}/);
    expect(named).not.toBe(organizerTimeLine(at, 'Europe/Istanbul', 'America/New_York', 'Ayşe', 'en'));
    // …and the DATE follows too. `formatInTimeZone` takes a locale and defaults
    // to en-GB when it is not given, so a translated label sitting on top of
    // "10 Sept 2026" is the exact half-translated shape this issue exists to
    // end — and it is invisible to an assertion that only reads the label.
    expect(named).toContain('Eyl');
    expect(named).not.toContain('Sept');
    // Same clock on both sides → still silent, in every language.
    expect(organizerTimeLine(at, 'Europe/Berlin', 'Europe/Berlin', 'Ayşe', 'de')).toBe('');
  });

  test('the other-participants list is headed in the reader\'s language', () => {
    const at = new Date('2026-09-10T09:00:00Z');
    const others = [{ name: 'Jonas', timezone: 'Asia/Tokyo' }];
    const de = participantClocks(at, 'Europe/Berlin', others, 'de');
    expect(de).toContain('Jonas');
    expect(de).toContain(getDictionary('de').notifications.emailTimes.others);
    expect(de).not.toBe(participantClocks(at, 'Europe/Berlin', others, 'en'));
    // The rows under the heading are built by `readingsByZone`, which takes its
    // own locale argument — forget it and a Turkish "Diğerleri için:" sits
    // directly on top of "Thu, 10 Sept, 23:00". German is no use as a probe
    // here (its short month is "Sept." too), so Turkish is the one that tells
    // the two apart.
    const tr = participantClocks(at, 'Europe/Berlin', others, 'tr');
    expect(tr).toContain('Eyl');
    expect(tr).not.toContain('Sept');
  });

  test('the activity digest table headers and login column are translated', () => {
    const items = [
      {
        menteeId: 'm1',
        menteeName: 'Deniz',
        daysSinceLogin: null,
        timeOnSiteSec: 0,
        pageViews: 0,
        goalsCompleted: 0,
        interactions: 0,
        meetings: 0,
        pipelineChanges: 0,
        messagesSent: 0,
        messagesReceived: 0,
      },
      {
        menteeId: 'm2',
        menteeName: 'Lena',
        daysSinceLogin: 3,
        timeOnSiteSec: 120,
        pageViews: 4,
        goalsCompleted: 1,
        interactions: 2,
        meetings: 1,
        pipelineChanges: 0,
        messagesSent: 3,
        messagesReceived: 2,
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any;

    for (const locale of locales) {
      const A = getDictionary(locale).notifications.activityDigestEmail;
      const html = activityDigestTable(items, locale);
      expect(html).toContain(A.columns.mentee);
      expect(html).toContain(A.columns.onSite);
      // "never" for a mentee who has not signed in yet.
      expect(html).toContain(A.loginNever);
      expect(html).toContain(A.loginDaysAgo.replace('{n}', '3'));
      // The On-site cell is part of the same row and used to be the one thing
      // left in English in it ("2h 5m"), and the page-view suffix was a bare "p".
      expect(html).toContain(A.onSiteMinutes.replace('{m}', '2'));
      expect(html).toContain(A.onSitePages.replace('{n}', '4'));
      expect(html).not.toMatch(/\{[a-zA-Z]+\}/);
    }
    expect(activityDigestTable(items, 'tr')).not.toBe(activityDigestTable(items, 'en'));
  });

  test('the activity table has two columns, so the mail stays as wide as a phone', () => {
    const row = { menteeId: 'm1', relationId: 'r1', menteeName: 'Mia', lastLoginAt: null, lastSeenAt: null, daysSinceLogin: 0, timeOnSiteSec: 0, pageViews: 0, topPages: [], goalsCompleted: 11, goalsOpen: 0, active: true, interactions: 12, meetings: 13, pipelineChanges: 14, messagesSent: 15, messagesReceived: 16 };
    for (const locale of locales) {
      const C = getDictionary(locale).notifications.activityDigestEmail.columns;
      const html = activityDigestTable([row], locale);
      for (const tr of html.split('</tr>')) expect((tr.match(/<t[dh][ >]/g) ?? []).length).toBeLessThanOrEqual(2);
      for (const [label, value] of [[C.goals, '11'], [C.interactions, '12'], [C.meetings, '13'], [C.stage, '14'], [C.messages, '15/16']]) expect(html).toContain(`${label}: <strong>${value}</strong>`);
    }
  });

  test('a long activity table names 25 people and counts the rest', () => {
    const row = { menteeId: 'm', relationId: 'r1', menteeName: '', lastLoginAt: null, lastSeenAt: null, daysSinceLogin: 0, timeOnSiteSec: 0, pageViews: 0, topPages: [], goalsCompleted: 0, goalsOpen: 0, active: true, interactions: 0, meetings: 0, pipelineChanges: 0, messagesSent: 0, messagesReceived: 0 };
    const people = Array.from({ length: 40 }, (_, i) => ({ ...row, menteeName: `Person-${i}.`, active: i < 30 }));
    const html = activityDigestTable(people, 'en');
    expect(html).toContain('Person-24.');
    expect(html).not.toContain('Person-25.');
    expect(html).toContain('and 15 more in the full report. Without activity: 10 in all.');
    expect(activityDigestTable(people.slice(0, 25), 'en')).not.toContain('more in the full report');
  });

  test('a mentee name in the activity table is text, never markup', () => {
    const row = { menteeName: '<a href="https://evil.example">Mia</a>', daysSinceLogin: 0, timeOnSiteSec: 0, pageViews: 0, goalsCompleted: 0, interactions: 0, meetings: 0, pipelineChanges: 0, messagesSent: 0, messagesReceived: 0 };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const html = activityDigestTable([row] as any, 'en');
    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).toContain('&lt;a href=');
  });

  test('a name in the activity table opens the recipient\'s own page for that person, when there is one', () => {
    const row = { menteeId: 'm1', relationId: 'r1', menteeName: 'Mia', lastLoginAt: null, lastSeenAt: null, daysSinceLogin: 0, timeOnSiteSec: 0, pageViews: 0, topPages: [], goalsCompleted: 0, goalsOpen: 0, active: true, interactions: 0, meetings: 0, pipelineChanges: 0, messagesSent: 0, messagesReceived: 0 };
    expect(activityDigestTable([row], 'en', undefined, (i) => `https://app.example/mentor/mentees/${i.relationId}`)).toContain('<a href="https://app.example/mentor/mentees/r1"');
    expect(activityDigestTable([row], 'en', undefined, () => null)).not.toContain('<a ');
  });
});

test.describe('no localisable string is left hardcoded in these mails', () => {
  // The exact sentences these mails used to ship. Any of them reappearing in
  // the source means a body (or a subject) went back to being English-only.
  const RETIRED_ENGLISH = [
    'You have been invited to ${brand.name}',
    'Welcome to ${brand.name}',
    'Accept Invitation',
    'Click the button below to complete your registration',
    'Set your password',
    'Reset your password',
    'We received a request to reset your password',
    'Confirm your email',
    'Verify email',
    'Please confirm your email address',
    'Meeting invitation: ${title}',
    "You're invited to a meeting",
    'Can you make it?',
    "Yes, I'll attend",
    "Can't attend",
    'Open the invitation',
    'Reminder: ${m.title} starts soon',
    'Upcoming meeting',
    "'Recurring project meeting'",
    'Open the project',
    'Open the app',
    'Your weekly mentoring summary',
    'Weekly summary',
    'Open dashboard',
    'Daily mentee activity',
    'Open full report',
    'Unread messages',
    'Mark this conversation as read',
    'Times in this email are shown in',
    'For the others:',
    'Your mentorship request was approved',
    'New mentorship request',
    'New meeting request',
    'Your meeting is confirmed',
    'Someone contacted you',
    'Someone wants to join your project',
    'Interaction Reminder',
    'since the last contact',
    'Do you want to keep your data with us?',
    'Shall we talk again?',
  ];

  test('none of the retired English sentences is back in emailService.ts', { tag: '@smoke' }, () => {
    const found = RETIRED_ENGLISH.filter((s) => source.includes(s));
    expect(
      found,
      `These strings must come from src/i18n/dictionaries.ts (notifications.*Email), not from the template:\n  ${found.join('\n  ')}`,
    ).toEqual([]);
  });

  test('every sender that was localised also passes `locale` to sendEmail', { tag: '@smoke' }, () => {
    // The footer and the List-* headers are rendered from sendEmail's own
    // `locale`, so a body translated without it ships a Turkish mail under an
    // English unsubscribe line — half-translated, which #1720 exists to end.
    const CATEGORIES = [
      'invitation',
      'password-reset',
      'verification',
      'meeting-invite',
      'meeting-guest-invite',
      'meeting-reminder',
      'meeting-guest-reminder',
      'meeting-series-reminder',
      'mentor-digest',
      'activity-digest',
      'unread-digest',
      'meeting-request',
      'meeting-request-decision',
      'public-contact',
      'project-join-request',
      'interaction-reminder',
      'retention-reminder',
      're-engagement',
    ];
    for (const category of CATEGORIES) {
      // Each send is an object literal; `locale:` sits within a few lines of the
      // `category:` that names it.
      const at = source.indexOf(`category: '${category}'`);
      expect(at, `no send with category '${category}'`).toBeGreaterThan(-1);
      const window = source.slice(at, at + 900);
      expect(window, `the '${category}' send does not pass a locale to sendEmail`).toMatch(/\blocale[:,]/);
    }
  });

  test('the three digests select preferredLanguage for their recipients', { tag: '@smoke' }, () => {
    // The real bug behind "the digest is always English": these queries never
    // fetched the column, so there was nothing to resolve even after the
    // templates were translated.
    for (const fn of ['sendWeeklyMentorDigests', 'sendDailyActivityDigests', 'sendUnreadMessageDigests']) {
      const at = source.indexOf(`export async function ${fn}(`);
      expect(at, `${fn} not found`).toBeGreaterThan(-1);
      const next = source.indexOf('\nexport async function ', at + 1);
      const body = source.slice(at, next === -1 ? undefined : next);
      expect(body, `${fn} does not select preferredLanguage`).toContain('preferredLanguage: true');
    }
  });

  test('an invitation has somewhere to remember its language', { tag: '@smoke' }, () => {
    // The invitee is the one recipient with no account, so the language cannot
    // be looked up at send time — it is stored on the row and replayed on every
    // resend. Only the COLUMN is asserted here, because that is the one fact a
    // source scan can establish honestly; that the value is actually written,
    // and actually reused by the resend, is driven against a real database in
    // e2e/system-mail-language.spec.ts. Substring-matching the two call sites
    // (as this test first did) went red on a harmless refactor and stayed green
    // on a dropped `select` — the opposite of what a guard is for.
    const schema = fs.readFileSync(path.join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    const model = schema.slice(schema.indexOf('model InvitationToken {'));
    expect(model.slice(0, model.indexOf('\n}'))).toMatch(/^\s*locale\s+String\?/m);
  });
});

// #2558 — the vertical reaches the mail. A MARKETING admin's invitation, and the
// mails a sales rep receives, are written from the recipient org's overlaid
// dictionary (src/i18n/emailDictionary.ts), the same overlay the pages read.
// INTERNSHIP is the no-op: its dictionary is the base object itself, so every
// mail today's product sends is unchanged by construction.
test.describe('a MARKETING recipient reads sales words, an INTERNSHIP one the same mail as before', () => {
  /** The words a MARKETING mail must not contain, per locale — as in scripts/check-i18n.ts. */
  const LEAK: Record<Locale, RegExp> = {
    en: /mentor|mentee|intern(?!al)/i,
    de: /mentor|mentee|praktik|internship/i,
    tr: /mentor|mentör|mentee|staj|internship/i,
  };
  /** What a reader sees: placeholders are slots, not words. */
  const visible = (s: string) => s.replace(/\{[a-zA-Z]+\}/g, '');

  test('the MARKETING invitation says "sales rep" / "lead", never "mentor"', { tag: '@smoke' }, () => {
    for (const locale of locales) {
      const I = dictionaryFor(locale, 'MARKETING').notifications.invitationEmail;
      for (const role of ['MENTOR', 'MENTEE', 'ADMIN', 'COMPANY']) {
        const { roleLabel, bodyBefore, bodyAfter } = invitationBody(I, role);
        const mail = [I.subject, I.heading, bodyBefore, roleLabel, bodyAfter, I.ctaIntro, I.cta, I.expiry, I.copyLink]
          .map(visible)
          .join(' ');
        expect(mail, `${locale} invitation as ${role}`).not.toMatch(LEAK[locale]);
      }
    }
    expect(invitationBody(dictionaryFor('en', 'MARKETING').notifications.invitationEmail, 'MENTOR').roleLabel).toBe('a sales rep');
    expect(invitationBody(dictionaryFor('en', 'MARKETING').notifications.invitationEmail, 'MENTEE').roleLabel).toBe('a lead');
  });

  test('the mails a MARKETING rep receives carry no internship word', () => {
    for (const locale of locales) {
      const d = dictionaryFor(locale, 'MARKETING');
      const blocks = {
        roleChangeEmail: d.roleChangeEmail,
        deadlineEmail: d.notifications.deadlineEmail,
        nextActionEmail: d.notifications.nextActionEmail,
        mentorDigestEmail: d.notifications.mentorDigestEmail,
        activityDigestEmail: d.notifications.activityDigestEmail,
        menteeAssignedEmail: d.notifications.menteeAssignedEmail,
      };
      for (const [name, block] of Object.entries(blocks)) {
        for (const [key, value] of Object.entries(flatten(block))) {
          expect(visible(value), `${locale}.${name}.${key}`).not.toMatch(LEAK[locale]);
        }
      }
      // The table the digest builds from the block its caller resolved.
      const html = activityDigestTable([], locale, d.notifications.activityDigestEmail);
      expect(html).toContain(d.notifications.activityDigestEmail.columns.mentee);
      expect(html).not.toMatch(LEAK[locale]);
    }
  });

  test('the assignment mails: a rep gets a new lead, the lead a contact person', () => {
    for (const locale of locales) {
      const n = dictionaryFor(locale, 'MARKETING').notifications;
      const rep = assignedEmailParts(n.menteeAssignedEmail, { self: 'Robin', other: 'Dana', selfKey: 'mentor', otherKey: 'mentee' });
      const lead = assignedEmailParts(n.mentorAssignedEmail, { self: 'Dana', other: 'Robin', selfKey: 'mentee', otherKey: 'mentor' });
      for (const [who, parts] of Object.entries({ rep, lead })) {
        const mail = Object.values(parts).join(' ');
        expect(mail, `${locale} ${who} assignment mail`).not.toMatch(LEAK[locale]);
        expect(mail, `${locale} ${who}: no placeholder left`).not.toMatch(/\{[a-zA-Z]+\}/);
      }
      expect(rep.body).toContain('<strong>Dana</strong>');
      expect(lead.body).toContain('<strong>Robin</strong>');
    }
    // INTERNSHIP English is what the hardcoded copy said before #2558.
    const base = getDictionary('en').notifications;
    const rep = assignedEmailParts(base.menteeAssignedEmail, { self: 'Robin', other: 'Dana', selfKey: 'mentor', otherKey: 'mentee' });
    expect(rep.subject).toBe('New mentee assigned: Dana');
    expect(rep.heading).toBe('You have a new mentee');
    expect(rep.greeting).toBe('<p>Hi Robin,</p>');
    const lead = assignedEmailParts(base.mentorAssignedEmail, { self: null, other: 'Robin', selfKey: 'mentee', otherKey: 'mentor' });
    expect(lead.subject).toBe('You have a mentor: Robin');
    expect(lead.greeting).toBe('');
    expect(lead.body).toBe('<p><strong>Robin</strong> is now your mentor. Open your portal to say hi and get the mentorship started.</p>');
  });

  test('an INTERNSHIP (or org-less) mail is byte-identical to the base dictionary', () => {
    for (const locale of locales) {
      // Referentially the same object: nothing is merged, so nothing can drift.
      expect(dictionaryFor(locale, 'INTERNSHIP')).toBe(getDictionary(locale));
      expect(dictionaryFor(locale, null)).toBe(getDictionary(locale));
    }
    expect(invitationBody(getDictionary('en').notifications.invitationEmail, 'MENTOR').roleLabel).toBe('a mentor');
  });

  test('the senders that reach a MARKETING recipient read their copy through emailDictionary', { tag: '@smoke' }, () => {
    // A bare getDictionary() in one of these is how the vertical silently
    // stops reaching the mail again: every runtime test still passes, because
    // SMTP never runs in a test env.
    for (const fn of [
      'renderInvitation',
      'sendRoleChangeEmail',
      'checkStageDeadlineReminders',
      'checkNextActionReminders',
      'sendWeeklyMentorDigests',
      'sendDailyActivityDigests',
      'sendMenteeAssignedEmail',
      'sendMentorAssignedEmail',
    ]) {
      const at = source.indexOf(`export async function ${fn}(`);
      expect(at, `${fn} not found`).toBeGreaterThan(-1);
      // The function itself, up to its closing brace at column 0 — not up to
      // the next export, which would take in the helpers declared between.
      const end = source.indexOf('\n}\n', at);
      const body = source.slice(at, end === -1 ? undefined : end);
      expect(body, `${fn} must resolve its copy with emailDictionary(Memo)`).toMatch(/\bemailDictionary\(|\bdictionaryOf\(/);
      expect(body, `${fn} reads a bare getDictionary()`).not.toContain('getDictionary(');
    }
  });
});

test.describe('mails about one person or one request', () => {
  const placeholders = (v: string) => (v.match(/\{\w+\}/g) ?? []).sort();

  for (const ns of ['personMail', 'mentorshipMail'] as const) {
    test(`${ns} is translated and keeps its placeholders`, () => {
      const en = flatten(getDictionary('en')[ns]);
      for (const locale of ['tr', 'de'] as const) {
        const other = flatten(getDictionary(locale)[ns]);
        expect(Object.keys(other)).toEqual(Object.keys(en));
        for (const [key, value] of Object.entries(en)) {
          expect(placeholders(other[key]), `${locale} ${ns}.${key}`).toEqual(placeholders(value));
          expect(other[key], `${locale} ${ns}.${key}`).not.toBe(value);
        }
      }
    });
  }

  test('mailHtml escapes names and never expands a placeholder inside one', () => {
    const html = mailHtml('{name} asked: {topic}', { name: '<img src=x>{topic}', topic: "A & B $&" }, ['name']);
    expect(html).toBe('<strong>&lt;img src=x&gt;{topic}</strong> asked: A &amp; B $&amp;');
  });

  test('a new message, an application and an instant call read their copy from the dictionary', () => {
    for (const [file, retired] of [
      ['src/app/api/messages/route.ts', 'sent you a message'],
      ['src/app/api/apply/route.ts', 'applied to be your mentee'],
      ['src/app/api/meetings/instant/route.ts', 'started a meeting'],
    ]) {
      const text = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect(text, file).toContain('emailDictionary(');
      expect(text, file).not.toContain(retired);
    }
  });

  test('the retention notice of a MARKETING lead names no CV', () => {
    for (const locale of locales) {
      const body = dictionaryFor(locale, 'MARKETING').personMail.retention.body;
      expect(body).not.toMatch(/\bCV\b|Lebenslauf/);
      expect(body).toContain('{months}');
    }
  });
});
