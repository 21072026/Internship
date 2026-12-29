// Unit tests for the MARKETING sales surface rule (#2580).
//
// Who works on /sales is one function, and three ways it could go wrong would
// all pass a glance:
//   • an INTERNSHIP mentor getting it — INTERNSHIP must stay byte-identical, and
//     the mentor shell's redirect to /sales must never fire for it;
//   • a MARKETING lead (MENTEE) or customer login (COMPANY) getting it — they are
//     records/customers, not operators, and keep /account;
//   • opening it by granting `mentorship` to MARKETING, which would switch on the
//     whole mentor shell and every #2352-gated write.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hasSalesSurface,
  mentorlessShellTarget,
  landsOnSalesAfterSignIn,
  SALES_ATTENTION_REASONS,
  SALES_HOME,
  NEUTRAL_HOME,
  salesRecordLink,
  salesLeadHref,
  interactionReminderApplies,
  dormantCheckInApplies,
} from '../../src/lib/salesSurface.ts';
import { verticalCapabilities } from '../../src/lib/verticals.ts';
import { SALES_NAV_LINKS, visibleNavLinks } from '../../src/lib/navLinks.ts';

const INTERNSHIP = verticalCapabilities('INTERNSHIP');
const MARKETING = verticalCapabilities('MARKETING');

test('MARKETING does not carry mentorship — the surface is opened by pipeline', () => {
  assert.ok(!MARKETING.includes('mentorship'));
  assert.ok(MARKETING.includes('pipeline'));
});

test('a MARKETING MENTOR — and an ADMIN who also sells — has the sales surface', () => {
  assert.equal(hasSalesSurface('MENTOR', MARKETING), true);
  assert.equal(hasSalesSurface('ADMIN', MARKETING), true);
  for (const role of ['MENTEE', 'COMPANY', 'SOURCE', undefined, null]) {
    assert.equal(hasSalesSurface(role, MARKETING), false, `${role} in MARKETING`);
  }
  for (const role of ['ADMIN', 'MENTOR', 'MENTEE', 'COMPANY', 'SOURCE']) {
    assert.equal(hasSalesSurface(role, INTERNSHIP), false, `${role} in INTERNSHIP`);
  }
});

test('a vertical without a pipeline has no sales surface either', () => {
  assert.equal(hasSalesSurface('MENTOR', ['companies', 'messaging']), false);
});

test('the mentor shell sends a MARKETING MENTOR or ADMIN to /sales and everyone else to /account', () => {
  assert.equal(mentorlessShellTarget('MENTOR', MARKETING), SALES_HOME);
  assert.equal(mentorlessShellTarget('ADMIN', MARKETING), SALES_HOME);
  assert.equal(mentorlessShellTarget('MENTEE', MARKETING), NEUTRAL_HOME);
  assert.equal(SALES_HOME, '/sales');
  assert.equal(NEUTRAL_HOME, '/account');
});

test('the sales queue keeps the sales reasons and none of the mentorship ones', () => {
  assert.deepEqual([...SALES_ATTENTION_REASONS].sort(), ['cancellation_pending', 'close_date_passed', 'decision_window_closing', 'free_quota_exceeded', 'next_action_due', 'overdue', 'trial_expired', 'trial_inactive', 'trial_no_end_date', 'usage_drop']);
  for (const mentorship of ['inactive', 'unanswered_question', 'pending_meeting', 'no_open_goal', 'missing_weekly_reports']) {
    assert.ok(!SALES_ATTENTION_REASONS.includes(mentorship), mentorship);
  }
});

// The shared pages a rep reaches from the sales menu. RoleShell wears the SALES
// menu on /messages and /todos for a rep (no palette, no global search), and
// /notifications' back link goes to /sales, so none of them leads into a
// /mentor page that would only bounce back to /sales.
const SHARED_SALES_PAGES = ['/messages', '/todos', '/notifications'];

test('MARKETING keeps every sales link, and every one stays inside /sales or a shared page in the sales menu', () => {
  const shown = visibleNavLinks(SALES_NAV_LINKS, MARKETING);
  assert.equal(shown.length, SALES_NAV_LINKS.length);
  for (const link of SALES_NAV_LINKS) {
    if (SHARED_SALES_PAGES.includes(link.href)) continue;
    assert.ok(link.href === '/sales' || link.href.startsWith('/sales/'), link.href);
    assert.ok(link.capability && MARKETING.includes(link.capability), `${link.href} is tagged with a MARKETING capability`);
  }
  for (const page of SHARED_SALES_PAGES) {
    assert.ok(SALES_NAV_LINKS.some((l) => l.href === page), `${page} is in the sales menu`);
    assert.ok(!page.startsWith('/mentor'), page);
  }
});

test('a sales rep\'s record reminders deep-link to the lead page, everyone else keeps their link', () => {
  assert.equal(salesRecordLink('MENTOR', MARKETING, 'rel_1'), '/sales/leads/rel_1');
  assert.equal(salesLeadHref('rel_1'), '/sales/leads/rel_1');
  assert.equal(salesRecordLink('MENTOR', MARKETING, null), SALES_HOME);
  // INTERNSHIP mentors keep /mentor/mentees/<id> (null = caller's own link).
  assert.equal(salesRecordLink('MENTOR', INTERNSHIP, 'rel_1'), null);
  for (const role of ['ADMIN', 'MENTEE', 'COMPANY', 'SOURCE']) {
    assert.equal(salesRecordLink(role, MARKETING, 'rel_1'), null, `${role} in MARKETING`);
  }
});

test('the "no contact in N days" reminder is mentorship work — none for a MARKETING book', () => {
  assert.equal(interactionReminderApplies(INTERNSHIP), true);
  assert.equal(interactionReminderApplies(MARKETING), false);
  // The same line the sales queue draws.
  assert.ok(!SALES_ATTENTION_REASONS.includes('inactive'));
});

test('the dormant check-in is an internship mail — a MARKETING lead never gets it (#2970)', () => {
  assert.equal(dormantCheckInApplies(INTERNSHIP), true);
  assert.equal(dormantCheckInApplies(MARKETING), false);
  // Every vertical without mentorship is out, whatever else it carries.
  for (const v of ['INTERNSHIP', 'MARKETING']) {
    const caps = verticalCapabilities(v);
    assert.equal(dormantCheckInApplies(caps), caps.includes('mentorship'), v);
  }
});

test('after sign-in only a sales rep lands on /sales; everyone else keeps roleHome (#3647)', () => {
  const marketing = verticalCapabilities('MARKETING');
  const internship = verticalCapabilities('INTERNSHIP');
  assert.equal(landsOnSalesAfterSignIn('MENTOR', marketing), true);
  // An ADMIN keeps the admin shell as home; INTERNSHIP is untouched.
  assert.equal(landsOnSalesAfterSignIn('ADMIN', marketing), false);
  assert.equal(landsOnSalesAfterSignIn('MENTOR', internship), false);
  // A lead, a customer login and a partner are not operators.
  for (const role of ['MENTEE', 'COMPANY', 'AFFILIATE', undefined]) assert.equal(landsOnSalesAfterSignIn(role, marketing), false);
});
