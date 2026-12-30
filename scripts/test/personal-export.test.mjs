// "Download my data" promises the person's own data (#4547). The export was
// written when the application had four kinds of record and stayed there while
// thirty more arrived. The erasure sweep did keep up, because a check makes every
// free-text column name a decision; this test ties the export to that list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DECISIONS } from '../check-erasure-coverage.mjs';

const source = ['src/lib/personalExport.ts', 'src/app/api/account/export/route.ts']
  .map((f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'))
  .join('\n');

// Erased with the person, and not in their file. The reason is the decision.
const NOT_EXPORTED = {
  Subscriber: 'a newsletter address without an account; its referrer is a tracking value',
  CompanyInquiry: 'an enquiry to a company account, written before there was a person account',
  AiArtifact: 'drafts staff generated; read by staff only',
  RequisitionFit: 'a staff-side match explanation',
  ProfileDigest: 'a staff-side machine summary of the profile that is in the file',
  CompanyInterest: 'a company\'s note, shown to that company and to admins',
  CandidateOutreach: 'a company\'s message; the reply is in the messages',
  SessionNoteRevision: 'earlier versions of the minutes that are in the file',
  StatusChange: 'the reason is kept from the person it is about (#1801)',
  RelationLifecycleEvent: 'the reason is kept from the person it is about (#1801)',
  TrustedDevice: 'a sign-in secret\'s row; the devices are listed on the account page',
  SignInDevice: 'a security record',
  NewsletterSend: 'delivery log',
  EmailLog: 'delivery log',
  ExternalProfileLink: 'a contact of the organization, synced from its own system',
  ExternalEvent: 'a contact of the organization, synced from its own system',
  OutboundDraft: 'an unsent mail waiting for a colleague\'s approval',
  InterviewRequest: 'a company\'s request to the organization; the person gets the meeting',
  ApplicationEvent: 'the reason is kept from the person it is about (#1801)',
  MatchFeedback: 'staff feedback on a suggestion',
  Placement: 'the organization\'s billing record',
  MatchProposal: 'staff planning before a match exists',
  MatchDecision: 'staff planning before a match exists',
  RosterRowResult: 'import log',
  GoogleCalendarConnection: 'an access token',
  CalendarConnection: 'an access token',
  DocumentReview: 'a note on somebody else\'s document; the reviews of their own documents show on the document',
  PostCampaignRecipient: 'a letter to a company account, not to a person account',
};

const model = (column) => column.split('.')[0];
const lc = (name) => name[0].toLowerCase() + name.slice(1);
// Read through a parent row rather than by a query of its own.
const NESTED = { InteractionLog: 'interactions: {', Meeting: 'meetings: {', SessionAgendaItem: 'items: {', SurveyAnswer: 'answers: {' };
const exported = (name) => source.includes(NESTED[name] ?? `prisma.${lc(name)}.`);

test('every record the erasure covers is in the personal export or has a reason not to be', () => {
  const erased = new Set([...DECISIONS].filter(([, v]) => v === 'ERASED').map(([column]) => model(column)));
  const undecided = [...erased].filter((m) => !exported(m) && !NOT_EXPORTED[m]);
  assert.deepEqual(undecided, [], 'add it to src/lib/personalExport.ts, or to NOT_EXPORTED with the reason');
  const stale = Object.keys(NOT_EXPORTED).filter((m) => !erased.has(m) || exported(m));
  assert.deepEqual(stale, [], 'NOT_EXPORTED names a record that is exported or no longer erased');
});

test('the export refuses an impersonated session', () => {
  assert.match(source, /impersonatorId[\s\S]{0,200}status: 403/);
});
