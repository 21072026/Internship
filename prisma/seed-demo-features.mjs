// Demo coverage for the surfaces that shipped after the demo seed was last
// widened (#2061 — "no empty screens, and stay that way"): group sessions
// (#1856), stage automations (#1703/#1704), nudges (#1684), the billing usage
// tab (#1763), hiring applications (#1828) and — on the MARKETING tenant only —
// the affiliate programme (#3116).
//
// Same contract as the rest of prisma/seed-demo.mjs:
//   · synthetic only (@demo.example.com, "demo" in every free text);
//   · idempotent — stable ids or natural unique keys, empty updates, so a second
//     run creates nothing and a visitor's edits between runs survive;
//   · inert — every automation and nudge rule is seeded DISABLED (the product's
//     own default: an admin dry-runs first), so seeding a topic environment can
//     never send a mail. The run logs below are history rows, not executions.
//
// Called from seed-demo.mjs, which has already run assertSafeDemoTarget().

import { randomUUID } from 'node:crypto';
import { interestToApplication } from '../scripts/applications-backfill-lib.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysFromNow = (days) => new Date(Date.now() + days * DAY_MS);
/** The calendar day `days` from today, at UTC midnight — how payment and click days are stored. */
const utcMidnight = (days) => new Date(Math.floor(Date.now() / DAY_MS + days) * DAY_MS);

/** `hour`:00 UTC, `days` from today, moved off a weekend. */
const workday = (days, hour) => {
  const at = new Date(utcMidnight(days).getTime() + hour * 60 * 60 * 1000);
  const weekday = at.getUTCDay();
  return new Date(at.getTime() + (weekday === 6 ? 2 : weekday === 0 ? 1 : 0) * DAY_MS);
};

/** 'YYYY-MM' of the UTC month `back` months before the current one. */
function periodBack(back) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * The internship tenant's newer surfaces. `relations` is the seeder's
 * `demoRelations` list restricted to this org (id, mentorId, menteeId,
 * pipelineStatus).
 */
export async function seedInternshipFeatures({ prisma, orgId, adminId, mentorIds, relations, cohortId }) {
  const counts = { events: 0, registrations: 0, automationRules: 0, automationRuns: 0, nudgeRules: 0, nudgeSends: 0, usageRows: 0, applications: 0 };
  const menteeIds = [...new Set(relations.map((r) => r.menteeId))];

  // ── Group sessions (#1856) ────────────────────────────────────────────────
  // One past briefing with attendance recorded, one full office hour with a
  // waitlist, one open employer session. `seatsTaken` equals the REGISTERED
  // rows exactly — it is the capacity's race guard (src/lib/groupEvents.ts).
  const eventSpecs = [
    {
      id: 'demo-event-kickoff', title: 'Programme kick-off briefing (demo)', hostId: adminId, audience: 'ALL',
      startsAt: workday(-14, 9), durationMinutes: 60, capacity: null, location: 'Demo campus, room 1',
      description: 'Synthetic demo event: what the programme looks like, who to ask, how weekly reports work.',
      registrants: menteeIds.slice(0, 5).map((userId, i) => ({ userId, state: 'REGISTERED', attendance: i === 4 ? 'NO_SHOW' : 'ATTENDED' })),
    },
    {
      id: 'demo-event-office-hour', title: 'Mentor office hour — CV review (demo)', hostId: mentorIds[0], audience: 'MENTEES',
      startsAt: workday(3, 15), durationMinutes: 45, capacity: 3, location: 'Online (demo)',
      description: 'Synthetic demo office hour. Bring one CV question.',
      registrants: menteeIds.slice(0, 4).map((userId, i) => ({ userId, state: i < 3 ? 'REGISTERED' : 'WAITLISTED' })),
    },
    {
      id: 'demo-event-employer', title: 'Employer info session (demo)', hostId: adminId, audience: 'MENTEES',
      startsAt: workday(10, 13), durationMinutes: 60, capacity: 20, location: 'Demo campus, auditorium', programId: cohortId,
      description: 'Synthetic demo session: a partner company presents its internship tracks.',
      registrants: menteeIds.slice(2, 4).map((userId) => ({ userId, state: 'REGISTERED' })),
    },
  ];
  for (const spec of eventSpecs) {
    if (!spec.hostId) continue;
    const seatsTaken = spec.registrants.filter((r) => r.state === 'REGISTERED').length;
    const existing = await prisma.programEvent.findUnique({ where: { id: spec.id }, select: { id: true } });
    if (!existing) {
      await prisma.programEvent.create({
        data: {
          id: spec.id, orgId, programId: spec.programId ?? null, title: spec.title, description: spec.description,
          startsAt: spec.startsAt, timeZone: 'Europe/Berlin', durationMinutes: spec.durationMinutes,
          capacity: spec.capacity, seatsTaken, location: spec.location, hostId: spec.hostId,
          audience: spec.audience, createdById: adminId, publishedAt: new Date(spec.startsAt.getTime() - 21 * DAY_MS),
        },
      });
      counts.events++;
    }
    for (const [i, r] of spec.registrants.entries()) {
      const exists = await prisma.eventRegistration.findUnique({
        where: { eventId_userId: { eventId: spec.id, userId: r.userId } },
        select: { id: true },
      });
      if (exists) continue;
      await prisma.eventRegistration.create({
        data: {
          eventId: spec.id, userId: r.userId, state: r.state,
          // Queue order: the waitlist is promoted oldest first.
          registeredAt: new Date(spec.startsAt.getTime() - (20 - i) * DAY_MS),
          attendance: r.attendance ?? null,
          attendedAt: r.attendance === 'ATTENDED' ? spec.startsAt : null,
          attendanceRecordedById: r.attendance ? spec.hostId : null,
        },
      });
      counts.registrations++;
    }
  }

  // ── Stage automations (#1703/#1704) ───────────────────────────────────────
  // Shapes from src/lib/automation/rule.ts (ruleInputSchema). Disabled, so the
  // `automation` subscriber skips them; the runs are back-dated history for
  // the run log, ids and codes only.
  const ruleSpecs = [
    {
      id: 'demo-automation-interview', name: 'Interview pending: nudge the mentor (demo)', trigger: 'STAGE_ENTRY',
      stageKey: 'INTERVIEW_PENDING_250', conditions: [{ field: 'hasCompany', op: 'eq', value: true }],
      actions: [{ type: 'sendTemplateEmail', template: 'mentorCheckIn' }, { type: 'setStageDeadline', days: 7 }],
      delayMinutes: 0, position: 0,
    },
    {
      id: 'demo-automation-internship', name: 'Internship started: tell the mentee what comes next (demo)', trigger: 'STAGE_ENTRY',
      stageKey: 'INTERNSHIP_IN_PROGRESS_450', conditions: [],
      actions: [{ type: 'sendTemplateEmail', template: 'menteeNextStep' }, { type: 'notifyRole', role: 'admins' }],
      delayMinutes: 60, position: 1,
    },
  ];
  for (const spec of ruleSpecs) {
    const existing = await prisma.automationRule.findUnique({ where: { id: spec.id }, select: { id: true } });
    if (existing) continue;
    await prisma.automationRule.create({
      data: {
        id: spec.id, orgId, name: spec.name, trigger: spec.trigger, stageKey: spec.stageKey,
        conditions: spec.conditions, actions: spec.actions, delayMinutes: spec.delayMinutes,
        enabled: false, position: spec.position, createdById: adminId, lastSimulatedAt: daysFromNow(-2),
      },
    });
    counts.automationRules++;
  }
  const internshipRelation = relations.find((r) => r.pipelineStatus === 'INTERNSHIP_IN_PROGRESS_450') ?? relations[0];
  const otherRelation = relations.find((r) => r.id !== internshipRelation?.id);
  const runSpecs = [
    { ruleId: 'demo-automation-internship', eventId: 'demo-event-run-1', relation: internshipRelation, from: 'INTERNSHIP_STARTING_300', to: 'INTERNSHIP_IN_PROGRESS_450', status: 'SUCCESS', ago: 9,
      results: [{ index: 0, type: 'sendTemplateEmail', status: 'ok' }, { index: 1, type: 'notifyRole', status: 'ok' }] },
    { ruleId: 'demo-automation-interview', eventId: 'demo-event-run-2', relation: otherRelation, from: 'APPROVAL_PENDING_220', to: 'INTERVIEW_PENDING_250', status: 'SKIPPED', ago: 4,
      results: [], error: null },
  ];
  for (const spec of runSpecs) {
    if (!spec.relation) continue;
    const exists = await prisma.automationRun.findUnique({
      where: { ruleId_eventId: { ruleId: spec.ruleId, eventId: spec.eventId } },
      select: { id: true },
    });
    if (exists) continue;
    const at = daysFromNow(-spec.ago);
    await prisma.automationRun.create({
      data: {
        orgId, ruleId: spec.ruleId, eventId: spec.eventId, relationId: spec.relation.id,
        fromStage: spec.from, toStage: spec.to, status: spec.status, results: spec.results,
        runAt: at, finishedAt: at, createdAt: at,
      },
    });
    counts.automationRuns++;
  }

  // ── Nudges (#1684) ────────────────────────────────────────────────────────
  // Shapes from src/lib/nudges/rule.ts. Disabled; a scan rule and an event rule.
  const nudgeSpecs = [
    {
      id: 'demo-nudge-quiet-mentees', name: 'Mentees with no contact for two weeks (demo)',
      trigger: { kind: 'scan' },
      segment: { conditions: [{ field: 'role', op: 'eq', value: 'MENTEE' }, { field: 'daysSinceLastInteraction', op: 'gte', value: 14 }] },
      subjectEn: 'How is it going? (demo)', subjectTr: 'Nasıl gidiyor? (demo)', subjectDe: 'Wie läuft es? (Demo)',
      bodyEn: 'Synthetic demo nudge: it has been a while — reply to your mentor or book a slot.',
      bodyTr: 'Sentetik demo hatırlatması: bir süredir haber yok — mentoruna yaz ya da bir zaman ayır.',
      bodyDe: 'Synthetische Demo-Erinnerung: Es ist eine Weile her — schreib deinem Mentor oder buche einen Termin.',
    },
    {
      id: 'demo-nudge-first-meeting', name: 'After the first meeting: log the next step (demo)',
      trigger: { kind: 'event', event: 'meeting.completed' },
      segment: { conditions: [{ field: 'role', op: 'eq', value: 'MENTOR' }] },
      subjectEn: 'Log the next step (demo)', subjectTr: 'Sonraki adımı kaydet (demo)', subjectDe: 'Nächsten Schritt festhalten (Demo)',
      bodyEn: 'Synthetic demo nudge: note one agreed next step while it is fresh.',
      bodyTr: 'Sentetik demo hatırlatması: aklındayken kararlaştırılan bir sonraki adımı not et.',
      bodyDe: 'Synthetische Demo-Erinnerung: Halte den vereinbarten nächsten Schritt fest, solange er frisch ist.',
    },
  ];
  for (const spec of nudgeSpecs) {
    const existing = await prisma.nudgeRule.findUnique({ where: { id: spec.id }, select: { id: true } });
    if (existing) continue;
    const { id, ...rest } = spec;
    await prisma.nudgeRule.create({ data: { id, orgId, ...rest, enabled: false, createdById: adminId, lastEvaluatedAt: daysFromNow(-1) } });
    counts.nudgeRules++;
  }
  // History for the rule's send list: two past sends of the scan rule.
  for (const [i, userId] of menteeIds.slice(0, 2).entries()) {
    const exists = await prisma.nudgeSend.findUnique({
      where: { ruleId_userId_dedupeKey: { ruleId: 'demo-nudge-quiet-mentees', userId, dedupeKey: 'scan' } },
      select: { id: true },
    });
    if (exists) continue;
    await prisma.nudgeSend.create({
      data: { orgId, ruleId: 'demo-nudge-quiet-mentees', userId, dedupeKey: 'scan', channel: 'EMAIL', status: 'SENT', sentAt: daysFromNow(-(5 + i * 3)) },
    });
    counts.nudgeSends++;
  }

  // ── Billing usage history (#1750/#1763) ───────────────────────────────────
  // The three closed months before this one, so the usage tab has a trend.
  // COMPUTED metrics are what the nightly rollup writes absolutely; the
  // current month is left to the job itself. Only CREATED, never updated, so a
  // real rollup that already wrote a period wins.
  const usageByMonth = [
    { back: 3, ACTIVE_MATCHED_PAIRS: 4, ADMIN_SEATS: 1, COMPANIES: 2, PROGRAMS: 1, VIDEO_ROOM: 6, AI_CALLS: 12 },
    { back: 2, ACTIVE_MATCHED_PAIRS: 5, ADMIN_SEATS: 1, COMPANIES: 2, PROGRAMS: 1, VIDEO_ROOM: 9, AI_CALLS: 18 },
    { back: 1, ACTIVE_MATCHED_PAIRS: 6, ADMIN_SEATS: 1, COMPANIES: 3, PROGRAMS: 1, VIDEO_ROOM: 11, AI_CALLS: 25 },
  ];
  for (const month of usageByMonth) {
    const period = periodBack(month.back);
    for (const [metric, value] of Object.entries(month)) {
      if (metric === 'back') continue;
      const exists = await prisma.usageRollup.findUnique({
        where: { orgId_metric_period: { orgId, metric, period } },
        select: { id: true },
      });
      if (exists) continue;
      await prisma.usageRollup.create({ data: { orgId, metric, period, value } });
      counts.usageRows++;
    }
  }

  // ── Hiring applications (#1828) ───────────────────────────────────────────
  // The demo shortlist goes through the ONE CompanyInterest → Application
  // bridge (the plain-ESM mirror the deploy backfill uses), exactly as a
  // deploy would; two self-applications fill the earlier funnel stages.
  const interests = await prisma.companyInterest.findMany({
    where: { requisitionId: { not: null }, requisition: { orgId } },
    select: { id: true, companyId: true, menteeId: true, requisitionId: true, status: true, note: true, createdAt: true, updatedAt: true },
  });
  const applicationSeeds = interests
    .map((interest) => {
      const seed = interestToApplication(interest);
      return seed && { ...seed, createdAt: interest.createdAt, decidedAt: seed.status === 'ACTIVE' ? null : interest.updatedAt, history: [seed.stage], note: `demo shortlist ${interest.id}` };
    })
    .filter(Boolean);
  const requisitions = await prisma.requisition.findMany({
    where: { orgId, status: 'OPEN' },
    select: { id: true, companyId: true },
    orderBy: { id: 'asc' },
  });
  const taken = new Set(applicationSeeds.map((s) => `${s.requisitionId}:${s.menteeId}`));
  const selfStages = [
    ['APPLIED'],
    ['APPLIED', 'SCREENING', 'INTERVIEW'],
  ];
  let selfIndex = 0;
  for (const requisition of requisitions) {
    for (const menteeId of menteeIds) {
      if (selfIndex >= selfStages.length) break;
      if (taken.has(`${requisition.id}:${menteeId}`)) continue;
      const history = selfStages[selfIndex++];
      taken.add(`${requisition.id}:${menteeId}`);
      applicationSeeds.push({
        requisitionId: requisition.id, menteeId, companyId: requisition.companyId, source: 'SELF',
        stage: history.at(-1), status: 'ACTIVE', dispositionCode: null, dispositionNote: null,
        coverNote: 'Synthetic demo application.', createdAt: daysFromNow(-(6 + history.length * 3)), decidedAt: null,
        history, note: 'demo self-application',
      });
      break;
    }
  }
  for (const seed of applicationSeeds) {
    const exists = await prisma.application.findUnique({
      where: { requisitionId_menteeId: { requisitionId: seed.requisitionId, menteeId: seed.menteeId } },
      select: { id: true },
    });
    if (exists) continue;
    const { history, note, ...data } = seed;
    await prisma.application.create({
      data: {
        orgId, ...data,
        // One ApplicationEvent per stage the synthetic history passed through,
        // the same trail moveApplicationStage() leaves.
        events: {
          create: history.map((toStage, i) => ({
            fromStage: i === 0 ? null : history[i - 1], toStage, actorId: i === 0 ? null : adminId, note,
            createdAt: new Date(data.createdAt.getTime() + i * 2 * DAY_MS),
          })),
        },
      },
    });
    counts.applications++;
  }

  return counts;
}

/**
 * What a visitor looks at first in every role: the next meetings, a conversation
 * already under way and an announcement. Without them the demo's inbox, calendar
 * and news read as an empty product.
 *
 * Inert like the rest: no reminder (`reminderLeadMinutes: 0`), no "how was it?"
 * mail (`feedbackAskedAt`), no unread digest (`digestedAt`), no broadcast.
 */
export async function seedDailyLife({ prisma, orgId, adminId, relations, relationOf }) {
  const counts = { meetings: 0, messages: 0, announcements: 0 };
  const now = new Date();
  const meetings = [
    { of: 'mentee.deniz', title: 'Weekly check-in (demo)', at: workday(1, 13), minutes: 30, rsvp: 'ACCEPTED' },
    { of: 'mentee.kaan', title: 'First weeks at work (demo)', at: workday(2, 9), minutes: 30, rsvp: 'ACCEPTED' },
    { of: 'mentee.gizem', title: 'Interview practice (demo)', at: workday(4, 14), minutes: 45, rsvp: 'PENDING' },
    { of: 'mentee.hakan', title: 'Internship wrap-up (demo)', at: workday(5, 12), minutes: 45, rsvp: 'PENDING' },
    { of: 'mentee.deniz', title: 'CV review (demo)', at: workday(8, 13), minutes: 30, rsvp: 'PENDING', key: 'cv' },
  ];
  for (const spec of meetings) {
    const relation = relationOf(spec.of);
    if (!relation) continue;
    const id = `demo-meeting-${spec.of.split('.')[1]}${spec.key ? `-${spec.key}` : ''}`;
    if (await prisma.meeting.findUnique({ where: { id }, select: { id: true } })) continue;
    await prisma.meeting.create({
      data: {
        id, relationId: relation.id, title: spec.title, scheduledAt: spec.at, durationMinutes: spec.minutes,
        timeZone: 'Europe/Berlin', rsvp: spec.rsvp, rsvpToken: randomUUID(), createdById: relation.mentorId,
        reminderLeadMinutes: 0, feedbackAskedAt: now,
      },
    });
    counts.meetings++;
  }

  // The company's own calendar: an interview it asked for, confirmed with a time.
  const candidate = relationOf('mentee.gizem');
  const role = await prisma.requisition.findUnique({ where: { id: 'demo-requisition-frontend' }, select: { id: true, companyId: true } });
  const requestId = 'demo-interview-request-scheduled';
  if (candidate && role && !(await prisma.interviewRequest.findUnique({ where: { id: requestId }, select: { id: true } }))) {
    const at = workday(6, 9);
    await prisma.$transaction(async (tx) => {
      const meeting = await tx.meeting.create({
        data: {
          id: 'demo-meeting-interview', relationId: candidate.id, title: 'Frontend interview (demo)', scheduledAt: at, durationMinutes: 45,
          timeZone: 'Europe/Berlin', rsvp: 'ACCEPTED', rsvpToken: randomUUID(), createdById: candidate.mentorId,
          reminderLeadMinutes: 0, feedbackAskedAt: now,
        },
      });
      await tx.interviewRequest.create({
        data: {
          id: requestId, orgId, companyId: role.companyId, requisitionId: role.id, menteeId: candidate.menteeId,
          status: 'SCHEDULED', note: 'Synthetic demo interview request.', proposedSlots: [at.toISOString()],
          createdAt: daysFromNow(-3), decidedAt: daysFromNow(-1), decidedById: candidate.mentorId,
          meetingId: meeting.id, scheduledAt: at,
        },
      });
    });
    counts.meetings++;
  }

  // The thread belongs to the relation; the inbox opens its conversation on the
  // first visit (conversationForRelation in src/lib/conversations.ts).
  const threads = [
    {
      of: 'mentee.deniz',
      lines: [
        ['mentee', 50, 'Hi! I finished the first draft of my CV. Could you have a look before Friday? (demo)'],
        ['mentor', 47, 'Of course. Upload it to your documents and I will leave comments there.'],
        ['mentee', 46, 'Done. I was not sure how to describe the university project.'],
        ['mentor', 3, 'Good start! Say what you built and what came out of it, then we polish it in our check-in.', 'unread'],
      ],
    },
    {
      of: 'mentee.kaan',
      lines: [
        ['mentor', 75, 'Congratulations on the offer! How was the first day? (demo)'],
        ['mentee', 5, 'Great, thank you! The team is nice. Can we talk about my first review soon?', 'unread'],
      ],
    },
    {
      of: 'mentee.hakan',
      lines: [
        ['mentee', 28, 'My final report is ready. Which date works for the wrap-up? (demo)'],
        ['mentor', 26, 'Well done. I sent you an invitation, please confirm if it suits you.'],
      ],
    },
  ];
  for (const thread of threads) {
    const relation = relationOf(thread.of);
    if (!relation) continue;
    for (const [index, [from, hoursAgo, body, unread]] of thread.lines.entries()) {
      const id = `demo-message-${thread.of.split('.')[1]}-${index + 1}`;
      if (await prisma.message.findUnique({ where: { id }, select: { id: true } })) continue;
      const createdAt = new Date(now.getTime() - hoursAgo * 60 * 60 * 1000);
      await prisma.message.create({
        data: {
          id, relationId: relation.id, senderId: from === 'mentor' ? relation.mentorId : relation.menteeId, body,
          createdAt, readAt: unread ? null : createdAt, digestedAt: now,
        },
      });
      counts.messages++;
    }
  }

  const people = new Set(relations.flatMap((r) => [r.mentorId, r.menteeId]));
  const announcements = [
    {
      id: 'demo-announcement-reports', days: 6,
      en: 'Weekly reports are due every Friday. Your mentor replies early the next week. (demo)',
      tr: 'Haftalık raporlar her cuma teslim edilir. Mentorun bir sonraki haftanın başında yanıtlar. (demo)',
      de: 'Wochenberichte sind jeden Freitag fällig. Dein Mentor antwortet Anfang der nächsten Woche. (Demo)',
    },
    {
      id: 'demo-announcement-employers', days: 1,
      en: 'Two partner companies have opened new internship roles. Have a look and apply before the end of the month. (demo)',
      tr: 'İki partner şirket yeni staj ilanları açtı. Göz at ve ay sonundan önce başvur. (demo)',
      de: 'Zwei Partnerunternehmen haben neue Praktikumsstellen ausgeschrieben. Schau sie dir an und bewirb dich bis Monatsende. (Demo)',
    },
  ];
  for (const spec of announcements) {
    if (await prisma.announcement.findUnique({ where: { id: spec.id }, select: { id: true } })) continue;
    await prisma.announcement.create({
      data: { id: spec.id, orgId, text: spec.en, translations: { en: spec.en, tr: spec.tr, de: spec.de }, sentById: adminId, recipientCount: people.size, createdAt: daysFromNow(-spec.days) },
    });
    counts.announcements++;
  }
  return counts;
}

/**
 * The pages a visitor opens next from the menu, which stayed empty when the demo
 * was walked page by page: the mentor directory, a mentor's bookable hours, the
 * demo mentee's own goals and questions, the newsletter archive, tags, support.
 *
 * Inert like the rest: the newsletter is an issue that already went out (nothing
 * dispatches a SENT one), and its counters stay 0 because no mail ever left.
 */
export async function seedOwnPages({ prisma, orgId, adminId, mentorIds, relationOf }) {
  const counts = { directory: 0, slots: 0, goals: 0, questions: 0, newsletters: 0, tags: 0, tickets: 0 };

  // Listed only with BOTH switches on: the public profile and the consent
  // (GET /api/mentors). A mentor who has a consent row already is left alone, so
  // a visitor who withdrew it stays withdrawn.
  const hours = [
    [{ weekday: 2, startTime: '16:00', endTime: '18:00', note: 'Office hours (demo)' }, { weekday: 4, startTime: '09:00', endTime: '11:00' }],
    [{ weekday: 1, startTime: '17:00', endTime: '19:00', note: 'Code review (demo)' }],
    [{ weekday: 3, startTime: '12:00', endTime: '14:00', note: 'Interview practice (demo)' }],
  ];
  for (const [i, mentorId] of mentorIds.entries()) {
    const type = 'MENTOR_DIRECTORY_VISIBILITY';
    if (!(await prisma.userConsent.findUnique({ where: { userId_type: { userId: mentorId, type } }, select: { id: true } }))) {
      await prisma.user.update({
        where: { id: mentorId },
        data: {
          publicProfile: true, city: ['Berlin', 'Istanbul', 'Hamburg'][i % 3], languages: [['English', 'Turkish'], ['Turkish', 'German'], ['English', 'German']][i % 3],
          consents: { create: { type, grantedAt: daysFromNow(-60) } },
        },
      });
      counts.directory++;
    }
    for (const [index, slot] of (hours[i] ?? []).entries()) {
      const id = `demo-slot-${i + 1}-${index + 1}`;
      if (await prisma.availabilitySlot.findUnique({ where: { id }, select: { id: true } })) continue;
      await prisma.availabilitySlot.create({ data: { id, mentorId, ...slot } });
      counts.slots++;
    }
  }

  // The mentee a visitor signs in as (DEMO_ACCOUNTS, src/lib/demoMode.ts).
  const deniz = relationOf('mentee.deniz');
  if (deniz) {
    const goals = [
      { id: 'demo-goal-cv', title: 'Finish the CV and have it reviewed (demo)', due: 9, progress: 60, role: 'MENTEE', by: deniz.menteeId, successCriteria: 'One page, every line says what was built and what came of it.' },
      { id: 'demo-goal-portfolio', title: 'Put one project on GitHub with a readme (demo)', due: 24, progress: 20, role: 'MENTOR', by: deniz.mentorId, successCriteria: 'Someone else can start it by following the readme.' },
    ];
    for (const goal of goals) {
      if (await prisma.goal.findUnique({ where: { id: goal.id }, select: { id: true } })) continue;
      await prisma.goal.create({
        data: {
          id: goal.id, relationId: deniz.id, title: goal.title, status: 'OPEN', dueDate: utcMidnight(goal.due), progress: goal.progress,
          successCriteria: goal.successCriteria, createdByRole: goal.role, createdById: goal.by, createdAt: daysFromNow(-12),
        },
      });
      counts.goals++;
    }
    const questionId = 'demo-question-deniz-1';
    if (!(await prisma.mentorQuestion.findUnique({ where: { id: questionId }, select: { id: true } }))) {
      await prisma.mentorQuestion.create({
        data: {
          id: questionId, relationId: deniz.id, askedById: deniz.menteeId, createdAt: daysFromNow(-9), answeredAt: daysFromNow(-8),
          question: 'Should I apply before my portfolio is finished? (demo)',
          answer: 'Yes. Apply with the one project that works and say what you are building next. (demo)',
        },
      });
      counts.questions++;
    }
  }

  const newsletterId = 'demo-newsletter-interview';
  if (!(await prisma.newsletter.findUnique({ where: { id: newsletterId }, select: { id: true } }))) {
    const content = demoNewsletterContent();
    await prisma.newsletter.create({
      data: {
        id: newsletterId, orgId, audience: 'BOTH', status: 'SENT', subject: content.en.subject, content,
        scheduledAt: daysFromNow(-10), sentAt: daysFromNow(-10), createdAt: daysFromNow(-12), createdById: adminId,
      },
    });
    counts.newsletters++;
  }

  const tags = [
    { name: 'Frontend (demo)', color: '#2563eb', on: ['mentee.deniz', 'mentee.gizem', 'mentee.kaan'] },
    { name: 'Relocation possible (demo)', color: '#16a34a', on: ['mentee.efe', 'mentee.irem'] },
  ];
  for (const spec of tags) {
    if (await prisma.tag.findUnique({ where: { orgId_name: { orgId, name: spec.name } }, select: { id: true } })) continue;
    const userIds = spec.on.map((name) => relationOf(name)?.menteeId).filter(Boolean);
    await prisma.tag.create({
      data: { orgId, name: spec.name, color: spec.color, createdById: adminId, users: { create: userIds.map((userId) => ({ userId, addedById: adminId })) } },
    });
    counts.tags++;
  }

  const requester = relationOf('mentee.gizem');
  const ticketId = 'demo-ticket-certificate';
  if (requester && !(await prisma.supportTicket.findUnique({ where: { id: ticketId }, select: { id: true } }))) {
    await prisma.supportTicket.create({
      data: {
        id: ticketId, requesterId: requester.menteeId, status: 'IN_PROGRESS', subject: 'Certificate for my university (demo)', assignedAdminId: adminId, createdAt: daysFromNow(-2),
        messages: { create: [
          { senderId: requester.menteeId, body: 'My university asks for a confirmation of the internship. Where do I find it?', createdAt: daysFromNow(-2), readAt: daysFromNow(-1) },
          { senderId: adminId, body: 'We are preparing it and will put it into your documents this week.', createdAt: daysFromNow(-1), readAt: daysFromNow(-1) },
        ] },
      },
    });
    counts.tickets++;
  }
  return counts;
}

/**
 * What came in through the public form: one new, one being talked to, one
 * closed. The new one is a day old, so the "still waiting" notice (two days,
 * src/lib/jobs/inquiryWaiting.ts) has nothing to say about it.
 */
export async function seedInquiries({ prisma, orgId, adminId, domain, key, rows }) {
  let created = 0;
  for (const [i, row] of rows.entries()) {
    const id = `demo-inquiry-${key}-${i + 1}`;
    if (await prisma.companyInquiry.findUnique({ where: { id }, select: { id: true } })) continue;
    const at = daysFromNow(-[1, 5, 19][i]);
    const status = ['NEW', 'CONTACTED', 'CLOSED'][i];
    await prisma.companyInquiry.create({
      data: {
        id, orgId, status, companyName: row.company, contactName: row.contact, email: `inquiry.${key}.${i + 1}@${domain}`,
        openRoles: row.openRoles ?? null, message: row.message, locale: 'en', consentAt: at, createdAt: at,
        ...(status === 'NEW' ? {} : { handledAt: new Date(at.getTime() + DAY_MS), handledById: adminId, note: row.note }),
      },
    });
    created++;
  }
  return created;
}

/** One issue in the shape of NewsletterVariants (src/lib/newsletter.ts), in every language. */
function demoNewsletterContent() {
  return {
    en: {
      subject: 'Three things to do the evening before an interview (demo)',
      intro: 'An interview is rarely lost over a hard question. It is lost over the ones you could have prepared.',
      tips: [
        { emoji: '🔎', title: 'Read the job ad once more', body: 'Mark three requirements and find one example of your own for each.' },
        { emoji: '🗣️', title: 'Say your introduction out loud', body: 'One minute is enough: who you are, what you built, why this role.' },
        { emoji: '❓', title: 'Write down two questions', body: 'Ask what the first month looks like. It shows that you picture yourself there.' },
      ],
      action: 'Pick one example from your last project and tell it in four sentences.',
      mentorNote: 'Ask your mentee for the one-minute introduction at the start of your next meeting.',
    },
    tr: {
      subject: 'Mülakattan önceki akşam yapılacak üç şey (demo)',
      intro: 'Mülakat çoğu zaman zor bir soruda değil, hazırlanabilecek sorularda kaybedilir.',
      tips: [
        { emoji: '🔎', title: 'İlanı bir kez daha oku', body: 'Üç beklentiyi işaretle ve her biri için kendinden bir örnek bul.' },
        { emoji: '🗣️', title: 'Kendini sesli tanıt', body: 'Bir dakika yeter: kimsin, ne yaptın, neden bu iş.' },
        { emoji: '❓', title: 'İki soru yaz', body: 'İlk ayın nasıl geçtiğini sor. Kendini orada düşündüğünü gösterir.' },
      ],
      action: 'Son projenden bir örnek seç ve dört cümleyle anlat.',
      mentorNote: 'Bir sonraki görüşmenin başında mentee\'nden bir dakikalık tanıtımını iste.',
    },
    de: {
      subject: 'Drei Dinge für den Abend vor dem Vorstellungsgespräch (Demo)',
      intro: 'Ein Gespräch scheitert selten an einer schweren Frage, sondern an denen, die du hättest vorbereiten können.',
      tips: [
        { emoji: '🔎', title: 'Lies die Anzeige noch einmal', body: 'Markiere drei Anforderungen und finde zu jeder ein eigenes Beispiel.' },
        { emoji: '🗣️', title: 'Stell dich laut vor', body: 'Eine Minute reicht: wer du bist, was du gebaut hast, warum diese Stelle.' },
        { emoji: '❓', title: 'Schreib zwei Fragen auf', body: 'Frag, wie der erste Monat aussieht. Das zeigt, dass du dich dort siehst.' },
      ],
      action: 'Nimm ein Beispiel aus deinem letzten Projekt und erzähl es in vier Sätzen.',
      mentorNote: 'Lass dir zu Beginn eures nächsten Treffens die Vorstellung in einer Minute geben.',
    },
  };
}

/**
 * The affiliate programme (#3116) — a MARKETING-only capability, so it lives on
 * the marketing tenant. Two partners, three referred customers, payments with
 * their commissions in every state, and one payout. Commission amounts follow
 * the seeded plan's first tier; they are history rows, not engine output.
 * The partner who can sign in is seeded by seedPortalPartner() below.
 */
export async function seedAffiliateDemo({ prisma, orgId, domain }) {
  const counts = { partners: 0, customers: 0, payments: 0, commissions: 0, payouts: 0 };
  const plan = {
    currency: 'EUR',
    tiers: [{ upToMinor: 10_000, commissionMinor: 1_500 }, { upToMinor: 50_000, commissionMinor: 5_000 }],
    topCommissionMinor: 9_000, percentBps: 1_000, switchAtCustomer: null, boundaryCustomer: 'TIER',
    windowMonths: 24, payoutDays: 30, afterNotice: 'RUN_OUT',
  };
  const text = (en, tr, de) => ({ en, tr, de });
  await prisma.affiliateProgramSettings.upsert({
    where: { orgId },
    update: {},
    create: {
      orgId, plan, planVersion: 1, planEffectiveAt: daysFromNow(-120),
      landing: text('Recommend us and earn a commission (demo).', 'Bizi önerin, komisyon kazanın (demo).', 'Empfehlen Sie uns und verdienen Sie eine Provision (Demo).'),
      contract: text('Synthetic demo partner contract.', 'Sentetik demo partner sözleşmesi.', 'Synthetischer Demo-Partnervertrag.'),
      contractVersion: 1,
    },
  });

  const partnerSpecs = [
    { code: 'DEMO-AGENCY', displayName: 'Demo Agency Partner', status: 'ACTIVE' },
    { code: 'DEMO-CONSULT', displayName: 'Demo Consulting Partner', status: 'SUSPENDED' },
  ];
  const partners = [];
  for (const spec of partnerSpecs) {
    let partner = await prisma.affiliatePartner.findUnique({ where: { orgId_code: { orgId, code: spec.code } } });
    if (!partner) {
      partner = await prisma.affiliatePartner.create({
        data: { orgId, code: spec.code, displayName: spec.displayName, status: spec.status, contactEmail: `${spec.code.toLowerCase()}@${domain}`, createdAt: daysFromNow(-110) },
      });
      counts.partners++;
      await prisma.affiliateContractAcceptance.create({ data: { orgId, partnerId: partner.id, version: 1, acceptedAt: daysFromNow(-109) } });
    }
    partners.push(partner);
  }

  // customer → payments; each payment → one commission in the listed status.
  const customerSpecs = [
    { ref: 'demo-customer-001', partner: 0, payments: [
      { ref: 'demo-pay-001', amountMinor: 9_900, ago: 90, status: 'PAID' },
      { ref: 'demo-pay-002', amountMinor: 9_900, ago: 60, status: 'PAID' },
      { ref: 'demo-pay-003', amountMinor: 9_900, ago: 30, status: 'APPROVED' },
    ] },
    { ref: 'demo-customer-002', partner: 0, payments: [{ ref: 'demo-pay-004', amountMinor: 29_900, ago: 12, status: 'PENDING' }] },
    { ref: 'demo-customer-003', partner: 1, payments: [{ ref: 'demo-pay-005', amountMinor: 9_900, ago: 45, status: 'REJECTED' }] },
  ];
  const commissionFor = (amountMinor) => (amountMinor <= plan.tiers[0].upToMinor ? plan.tiers[0].commissionMinor : plan.tiers[1].commissionMinor);

  // The payout: the PAID commissions of the first partner, settled together.
  const paidTotal = customerSpecs.flatMap((c) => c.payments).filter((p) => p.status === 'PAID').reduce((n, p) => n + commissionFor(p.amountMinor), 0);
  let payout = await prisma.affiliatePayout.findFirst({ where: { orgId, partnerId: partners[0].id, reference: 'DEMO-PAYOUT-1' } });
  if (!payout) {
    payout = await prisma.affiliatePayout.create({
      data: { orgId, partnerId: partners[0].id, amountMinor: paidTotal, currency: 'EUR', reference: 'DEMO-PAYOUT-1', paidAt: daysFromNow(-20) },
    });
    counts.payouts++;
  }

  for (const spec of customerSpecs) {
    const partner = partners[spec.partner];
    let customer = await prisma.affiliateCustomer.findUnique({ where: { orgId_externalRef: { orgId, externalRef: spec.ref } } });
    if (!customer) {
      customer = await prisma.affiliateCustomer.create({ data: { orgId, partnerId: partner.id, externalRef: spec.ref, createdAt: daysFromNow(-100) } });
      counts.customers++;
    }
    for (const p of spec.payments) {
      const existing = await prisma.affiliatePayment.findUnique({ where: { orgId_externalPaymentRef: { orgId, externalPaymentRef: p.ref } } });
      if (existing) continue;
      const receivedAt = daysFromNow(-p.ago);
      const payment = await prisma.affiliatePayment.create({
        data: { orgId, customerId: customer.id, amountMinor: p.amountMinor, currency: 'EUR', receivedAt, source: 'MANUAL', externalPaymentRef: p.ref },
      });
      counts.payments++;
      await prisma.affiliateCommission.create({
        data: {
          orgId, partnerId: partner.id, customerId: customer.id, paymentId: payment.id, kind: 'TIER',
          amountMinor: commissionFor(p.amountMinor), currency: 'EUR', accruedAt: receivedAt,
          dueAt: new Date(receivedAt.getTime() + plan.payoutDays * DAY_MS),
          windowEndsAt: new Date(receivedAt.getTime() + 2 * 365 * DAY_MS), planVersion: 1, status: p.status,
          payoutId: p.status === 'PAID' ? payout.id : null, paidAt: p.status === 'PAID' ? payout.paidAt : null,
        },
      });
      counts.commissions++;
    }
  }
  await seedPortalPartner({ prisma, orgId, counts });
  return counts;
}

/**
 * The partner who can SIGN IN (`demo-partner`, seed-demo-marketing.mjs) gets a
 * history too, or the portal's demo is a contract wall and then a page of zeros.
 * Unlike the two partners above, the amounts are what that seeder's plan pays: a
 * one-off per new customer by the size of the first payment, nothing on the
 * repeat one. Only when that plan is the one in force — on an environment whose
 * plan somebody edited the rows would read as drift. Idempotent per row.
 */
async function seedPortalPartner({ prisma, orgId, counts }) {
  const partner = await prisma.affiliatePartner.findUnique({ where: { orgId_code: { orgId, code: 'demo-partner' } } });
  const settings = await prisma.affiliateProgramSettings.findUnique({ where: { orgId } });
  const plan = settings?.plan;
  if (!partner || settings.planVersion !== 1 || plan?.topCommissionMinor !== 16_000) return;

  // Example host: the link is shown and copied, never a real product.
  if (settings.referralUrl === null) {
    await prisma.affiliateProgramSettings.update({ where: { orgId }, data: { referralUrl: 'https://www.example.com/signup' } });
  }
  await prisma.affiliateContractAcceptance.upsert({
    where: { partnerId_version: { partnerId: partner.id, version: 1 } },
    update: {},
    create: { orgId, partnerId: partner.id, version: 1, acceptedAt: daysFromNow(-150) },
  });

  const customers = [
    { ref: 'demo-portal-001', label: 'Acme Sample GmbH', since: 140, payments: [{ n: 1, ago: 125, amountMinor: 14_900, earns: 16_000, status: 'PAID' }, { n: 2, ago: 35, amountMinor: 14_900 }] },
    { ref: 'demo-portal-002', label: 'Sample Shop Ltd', since: 100, payments: [{ n: 1, ago: 85, amountMinor: 7_900, earns: 9_000, status: 'PAID' }] },
    { ref: 'demo-portal-003', label: 'Example Store AG', since: 60, payments: [{ n: 1, ago: 45, amountMinor: 2_900, earns: 4_000, status: 'APPROVED' }] },
    { ref: 'demo-portal-004', label: 'Demo Handel GmbH', since: 25, payments: [{ n: 1, ago: 10, amountMinor: 7_900, earns: 9_000, status: 'PENDING' }] },
    // Registered, not paying yet.
    { ref: 'demo-portal-005', label: null, since: 6, payments: [] },
  ];
  const paid = customers.flatMap((c) => c.payments).filter((p) => p.status === 'PAID');
  let payout = await prisma.affiliatePayout.findFirst({ where: { orgId, partnerId: partner.id, reference: 'DEMO-PAYOUT-2' } });
  if (!payout) {
    payout = await prisma.affiliatePayout.create({
      data: { orgId, partnerId: partner.id, amountMinor: paid.reduce((n, p) => n + p.earns, 0), currency: 'EUR', reference: 'DEMO-PAYOUT-2', paidAt: daysFromNow(-50) },
    });
    counts.payouts++;
  }
  for (const spec of customers) {
    let customer = await prisma.affiliateCustomer.findUnique({ where: { orgId_externalRef: { orgId, externalRef: spec.ref } } });
    if (!customer) {
      customer = await prisma.affiliateCustomer.create({ data: { orgId, partnerId: partner.id, externalRef: spec.ref, partnerLabel: spec.label, campaign: ['newsletter', 'linkedin', null][customers.indexOf(spec) % 3], createdAt: daysFromNow(-spec.since) } });
      counts.customers++;
    }
    for (const p of spec.payments) {
      const externalPaymentRef = `${spec.ref}-pay-${p.n}`;
      if (await prisma.affiliatePayment.findUnique({ where: { orgId_externalPaymentRef: { orgId, externalPaymentRef } } })) continue;
      const receivedAt = utcMidnight(-p.ago);
      const payment = await prisma.affiliatePayment.create({
        data: { orgId, customerId: customer.id, amountMinor: p.amountMinor, currency: 'EUR', receivedAt, source: 'MANUAL', externalPaymentRef },
      });
      counts.payments++;
      if (!p.earns) continue;
      await prisma.affiliateCommission.create({
        data: {
          orgId, partnerId: partner.id, customerId: customer.id, paymentId: payment.id, kind: 'TIER',
          amountMinor: p.earns, currency: 'EUR', accruedAt: receivedAt,
          dueAt: new Date(receivedAt.getTime() + plan.payoutDays * DAY_MS),
          planVersion: 1, status: p.status,
          payoutId: p.status === 'PAID' ? payout.id : null, paidAt: p.status === 'PAID' ? payout.paidAt : null,
        },
      });
      counts.commissions++;
    }
  }

  // Link clicks, a slowly growing week-by-week trail; every other week through a tagged link.
  if ((await prisma.affiliateClickDaily.count({ where: { orgId, partnerId: partner.id } })) === 0) {
    const weeks = Array.from({ length: 20 }, (_, i) => ({ day: utcMidnight(-(140 - i * 7)), clicks: 4 + i, uniqueClicks: 3 + Math.floor(i * 0.7), tagged: i % 2 === 1 ? 2 + Math.floor(i / 3) : 0 }));
    await prisma.affiliateClickDaily.createMany({ data: weeks.map(({ day, clicks, uniqueClicks }) => ({ orgId, partnerId: partner.id, day, clicks, uniqueClicks })) });
    await prisma.affiliateClickCampaignDaily.createMany({
      data: weeks.filter((w) => w.tagged > 0).map((w, i) => ({ orgId, partnerId: partner.id, day: w.day, campaign: i % 2 ? 'newsletter' : 'linkedin', clicks: w.tagged, uniqueClicks: w.tagged - 1 })),
    });
  }
}
