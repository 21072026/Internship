import { test, expect } from '@playwright/test';
import { EMAIL_GROUP_IDS, groupForCategory } from '../src/lib/emailGroups';
import { EVENT_MAIL_CATEGORY } from '../src/lib/notifications/eventMailRule';
import { EDITABLE_EVENTS, checkTemplateDraft, editableEvent, eventsByGroup, eventApplies, mergeTagsFor, samplePayload } from '../src/lib/notifications/templateAdmin';
import { CATALOGUE_MAIL_EVENTS, PLAIN_MAIL_EVENTS } from '../src/lib/notifications/templateEvents';
import { NOTIFICATION_EVENTS } from '../src/lib/notifications/catalog';
import { verticalCapabilities } from '../src/lib/verticals';
import { OUTBOUND_CATEGORIES } from '../src/lib/outboundApprovalRule';

// The template editor's rules (#1719) and the event mail's category — no browser, no database.

test('every e-mail group sends event mail under a category of its own group', { tag: '@smoke' }, () => {
  for (const g of EMAIL_GROUP_IDS) {
    expect(groupForCategory(EVENT_MAIL_CATEGORY[g]), g).toBe(g);
    // A category outbound approval does not know is HELD — every one here must be listed.
    expect(Object.keys(OUTBOUND_CATEGORIES)).toContain(EVENT_MAIL_CATEGORY[g]);
  }
});

test('the editor lists exactly the events whose mail a template changes, grouped by their group', { tag: '@smoke' }, () => {
  const listed = [...CATALOGUE_MAIL_EVENTS, ...PLAIN_MAIL_EVENTS] as string[];
  expect(EDITABLE_EVENTS.map((e) => e.key as string).sort()).toEqual([...listed].sort());
  expect(eventsByGroup().flatMap((g) => g.events.map((e) => e.key as string)).sort()).toEqual([...listed].sort());
  for (const e of EDITABLE_EVENTS) expect(e.defaultChannels as readonly string[], e.key).toContain('email');
  // A batched catalogue mail is deferred to a digest that does not exist: its template would never be read.
  for (const key of CATALOGUE_MAIL_EVENTS) expect(NOTIFICATION_EVENTS.find((e) => e.key === key)?.delivery, key).toBe('immediate');
  for (const { group, events } of eventsByGroup()) for (const e of events) expect(e.emailGroup).toBe(group);
  // The mail of a message, an appointment or a digest is its content: nothing to edit.
  for (const key of ['message.new', 'digest.activity', 'meeting_request.new', 'offer_sent.new', 'project.joinRequested', 'contract.endsToday']) expect(editableEvent(key), key).toBeNull();
});

test('an event with a stored text stays listed even when no template changes its mail', { tag: '@smoke' }, () => {
  const keys = (stored?: Set<string>) => eventsByGroup(verticalCapabilities('MARKETING'), stored).flatMap((g) => g.events.map((e) => e.key as string));
  expect(keys()).not.toContain('stage.changed');
  expect(keys(new Set(['stage.changed']))).toContain('stage.changed');
});

test('the editor lists only what the org’s product sends', { tag: '@smoke' }, () => {
  const keys = (vertical: string) => eventsByGroup(verticalCapabilities(vertical)).flatMap((g) => g.events.map((e) => e.key));
  const sales = keys('MARKETING');
  const mentoring = keys('INTERNSHIP');
  for (const key of ['weekly_report_reminder.due', 'mentorship_request.approved', 'offer_accepted.admin', 'company.verification.approved']) {
    expect(sales, key).not.toContain(key);
    expect(mentoring, key).toContain(key);
  }
  for (const key of ['trial.endingSoon']) {
    expect(sales, key).toContain(key);
    expect(mentoring, key).not.toContain(key);
  }
  // Both products assign a record to its owner, invite people and tell them about their codes.
  for (const key of ['mentorship_request.menteeAssigned', 'account.invitation', 'security.recoveryCodeUsed']) {
    expect(sales, key).toContain(key);
    expect(mentoring, key).toContain(key);
  }
  // Every event belongs to at least one product.
  for (const e of EDITABLE_EVENTS) expect(['MARKETING', 'INTERNSHIP'].some((v) => eventApplies(e.key, verticalCapabilities(v))), e.key).toBe(true);
});

test('the merge-tag helper lists exactly the event params plus the brand tags', { tag: '@smoke' }, () => {
  const def = editableEvent('security.recoveryCodeUsed')!;
  expect(mergeTagsFor(def)).toEqual(['remaining', 'brand.name', 'brand.url', 'recipient.firstName']);
  expect(samplePayload(def)).toEqual({ remaining: '[remaining]' });
});

test('a draft that would fall back at send time is refused at save time', { tag: '@smoke' }, () => {
  const def = editableEvent('security.recoveryCodeUsed')!;
  expect(checkTemplateDraft(def, { subject: '{{remaining}} codes left', body: '<p>Hi {{recipient.firstName}}</p>' })).toBeNull();
  expect(checkTemplateDraft(def, { subject: '   ', body: '<p>x</p>' })).toBe('empty_subject');
  expect(checkTemplateDraft(def, { subject: 'About {{offerAmount}}', body: '<p>x</p>' })).toBe('unknown_subject_tag');
  expect(checkTemplateDraft(def, { subject: 'Hi', body: '<script>alert(1)</script>' })).toBe('empty_body');
  expect(checkTemplateDraft(def, { subject: 'x'.repeat(256), body: '<p>x</p>' })).toBe('too_long');
});
