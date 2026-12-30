// READ-ONLY counter: what earlier erasures and withdrawn consents left behind.
//
// #4572 and #4575 fixed the erasure and the withdrawal from that day on. People
// erased before it, and consents turned off before it, may still have rows. This
// says how many, so somebody can decide what to do. It never writes, it prints
// numbers only (no name, address, id or organisation), and no deploy runs it.
//
//   node prisma/count-erasure-leftovers.mjs
//
// How it knows an erased person:
//   - an ANONYMISED account still has its row, on an @erased.local address;
//   - a DELETED account is gone, but the activity log kept its id and, for as
//     long as the log is kept, the address it signed in with. That address is
//     compared inside its own organisation, and skipped when a living account
//     there holds it today (the person came back). It is never printed.
// So the address section is a LOWER bound: someone whose log entries have aged
// out, or who never signed in, cannot be found. That is what erasure means.
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const TAG = 'erasure-leftovers';
const SENTINEL = '!erased-no-login';
const CHUNK = 500;

/** The consent and what exists only because of it (src/lib/ai/tasks.ts; the unit test compares). */
export const CONSENT_TASKS = {
  AI_CV_PARSING: ['cv_extract', 'cv_feedback', 'profile_enrich', 'profile_digest'],
  AI_INTERACTION_SUMMARY: ['interaction_summary', 'thread_summary', 'suggested_reply', 'outreach_draft', 'next_step_suggest', 'agenda_personalize'],
};

async function anonymised() {
  const user = { email: { endsWith: '@erased.local' } };
  const asSubject = { relation: { mentee: user } };
  const ids = (await prisma.user.findMany({ where: { email: { endsWith: '@erased.local' } }, select: { id: true } })).map((u) => u.id);
  const byId = async (count) => {
    let n = 0;
    for (let i = 0; i < ids.length; i += CHUNK) n += await count({ in: ids.slice(i, i + CHUNK) });
    return n;
  };
  return {
    'anonymised accounts': ids.length,
    'accounts with a live calendar link': await byId((id) => prisma.user.count({ where: { id, icsFeedToken: { not: null } } })),
    'accounts with a password hash': await byId((id) => prisma.user.count({ where: { id, password: { not: SENTINEL } } })),
    'accounts with a two-factor secret': await byId((id) => prisma.user.count({ where: { id, twoFactorSecret: { not: null } } })),
    'accounts with a personal meeting room': await byId((id) => prisma.user.count({ where: { id, personalMeetingUrl: { not: null } } })),
    'form answers': await prisma.formResponse.count({ where: { user } }),
    'custom field values': await prisma.userAttributeValue.count({ where: { user } }),
    'practice interviews': await prisma.practiceSession.count({ where: { user } }),
    'page views': await prisma.pageView.count({ where: { user } }),
    'push devices': (await prisma.pushSubscription.count({ where: { user } })) + (await prisma.nativePushToken.count({ where: { user } })),
    'sign-in links and recovery codes':
      (await prisma.loginLinkToken.count({ where: { user } })) + (await prisma.twoFactorRecoveryCode.count({ where: { user } })),
    'survey invitations with an address': await byId((userId) => prisma.surveyInvitation.count({ where: { userId, email: { not: { endsWith: '@erased.local' } } } })),
    'sign-in counters': await byId((userId) => prisma.accountLockout.count({ where: { userId } })),
    'goal titles': await prisma.goal.count({ where: { ...asSubject, title: { not: '—' } } }),
    'follow-up notes': await prisma.mentorshipRelation.count({ where: { mentee: user, nextActionNote: { not: null } } }),
    'session to-dos': await prisma.sessionNoteActionItem.count({ where: { note: asSubject, text: { not: '' } } }),
    'own to-dos': await prisma.projectTask.count({ where: { projectId: null, OR: [{ assignee: user }, { assigneeId: null, author: user }] } }),
    'attendance notes': await prisma.meetingAttendance.count({ where: { user, note: { not: null } } }),
    'screening answers': await prisma.application.count({ where: { mentee: user, screeningAnswers: { not: Prisma.AnyNull } } }),
    'interview panel titles': await byId((subjectId) => prisma.interviewPanel.count({ where: { subjectId, title: { not: null } } })),
  };
}

/** Addresses of erased people the activity log still knows, per organisation. */
async function loggedAddresses() {
  const erased = new Set((await prisma.user.findMany({ where: { email: { endsWith: '@erased.local' } }, select: { id: true } })).map((u) => u.id));
  for (const l of await prisma.activityLog.findMany({ where: { action: 'account.delete' }, select: { actorId: true } })) if (l.actorId) erased.add(l.actorId);
  for (const l of await prisma.activityLog.findMany({ where: { action: { in: ['user.erase.delete', 'user.erase.anonymize'] } }, select: { targetId: true } })) if (l.targetId) erased.add(l.targetId);
  const ids = [...erased];
  const defaultOrg = await prisma.organization.findUnique({ where: { slug: 'default' }, select: { id: true } });
  const found = new Map();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = await prisma.activityLog.findMany({
      where: { actorId: { in: ids.slice(i, i + CHUNK) }, actorEmail: { not: null } },
      distinct: ['actorEmail', 'orgId'],
      select: { actorEmail: true, orgId: true },
    });
    for (const r of rows) {
      const email = r.actorEmail.trim().toLowerCase();
      const orgId = r.orgId ?? defaultOrg?.id ?? null;
      if (orgId && !email.endsWith('@erased.local')) found.set(`${orgId} ${email}`, { email, orgId, isDefault: orgId === defaultOrg?.id });
    }
  }
  const people = [];
  for (const p of found.values()) {
    // Back in the SAME organisation: the rows are theirs again. An account in
    // another one does not make these rows its own (#2590).
    const orgIds = p.isDefault ? [p.orgId, null] : [p.orgId];
    let living = 0;
    for (const orgId of orgIds) living += await prisma.user.count({ where: { email: p.email, orgId } });
    if (!living) people.push(p);
  }
  return { ids, people };
}

async function byAddress() {
  const { ids, people } = await loggedAddresses();
  const n = { invitations: 0, 'survey invitations': 0, 'meeting guests': 0, 'report subscriptions': 0, 'partner applications': 0, 'document reviewers': 0, 'source contacts': 0, 'sign-in counters': 0 };
  for (const { email, orgId, isDefault } of people) {
    // A row without an organisation is the default organisation's.
    const own = isDefault ? { OR: [{ orgId }, { orgId: null }] } : { orgId };
    n.invitations += await prisma.invitationToken.count({ where: { email, ...own } });
    n['survey invitations'] += await prisma.surveyInvitation.count({ where: { email, ...own } });
    n['meeting guests'] += await prisma.meetingGuest.count({
      where: { email, meeting: { OR: [{ relation: own }, { project: own }, { conversation: { participants: { some: { user: own } } } }] } },
    });
    n['report subscriptions'] += await prisma.reportSubscription.count({ where: { recipientEmail: email, ...own } });
    n['partner applications'] += await prisma.affiliateApplication.count({ where: { email, orgId } });
    n['document reviewers'] += await prisma.documentReview.count({ where: { reviewerEmail: email, orgId } });
    n['source contacts'] += await prisma.source.count({ where: { contactEmail: email, ...own } });
  }
  // Keyed on the address across organisations, so counted by the erased account's id.
  for (let i = 0; i < ids.length; i += CHUNK) n['sign-in counters'] += await prisma.accountLockout.count({ where: { userId: { in: ids.slice(i, i + CHUNK) } } });
  return { 'erased people in the log': ids.length, 'with an address still known': people.length, ...n };
}

async function withdrawn() {
  const off = (type) => ({ consents: { some: { type, revokedAt: { not: null } } }, NOT: { email: { endsWith: '@erased.local' } } });
  const out = { 'page views (activity tracking off)': await prisma.pageView.count({ where: { user: off('ACTIVITY_TRACKING') } }) };
  for (const [type, taskId] of Object.entries(CONSENT_TASKS)) {
    out[`AI texts (${type} off)`] = await prisma.aiArtifact.count({ where: { taskId: { in: taskId }, subject: off(type) } });
  }
  out['profile digests (AI_CV_PARSING off)'] = await prisma.profileDigest.count({ where: { user: off('AI_CV_PARSING') } });
  return out;
}

async function main() {
  for (const [title, count] of [
    ['anonymised accounts: rows that should be gone', anonymised],
    ['erased people, rows found by address (a lower bound)', byAddress],
    ['consents turned off: data that should be gone', withdrawn],
  ]) {
    console.log(`${TAG}: ${title}`);
    for (const [label, n] of Object.entries(await count())) console.log(`  ${String(n).padStart(7)}  ${label}`);
  }
  console.log(`${TAG}: counted only, nothing was changed.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .catch((e) => {
      // A Prisma message can quote the values of the query: name the error, not its text.
      console.error(`${TAG}: failed (${e?.code ?? e?.name ?? 'error'}), nothing was changed.`);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
