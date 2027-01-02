import { prisma } from '@/lib/prisma';
import { readableGoalsWhere } from '@/lib/goalVisibilityRule';
import { compensationSelect } from '@/lib/offers';
import { erasureScoped } from '@/lib/companyContactErasure';
import { defaultOrgId } from '@/lib/defaultOrg';

// What a person gets when they download their own data (GDPR Art. 15 and 20).
// One function, so the file and the public promise ("you can download your
// data") are checked against the same list. The rules:
//
//   * every read is keyed on the person's own id: rows they wrote, or rows of a
//     mentorship they are a party to and can already open on screen;
//   * another person's words are in it only where the screen shows them to this
//     person too (a comment on their weekly report, an evaluation of the pair);
//   * what the application withholds from them stays withheld: a mentor's own
//     notes, someone else's private goal, an admin's decision note, the reason
//     code of a rejection (#1801), a safeguarding case, an interview score;
//   * files are listed by name and date. Their bytes are downloaded where they
//     were uploaded.
//
// A new model that holds something a person wrote belongs here as well as in
// src/lib/accountErasure.ts: `scripts/test/personal-export.test.mjs` fails on a
// free-text column the erasure covers and this file does not. `e2e/privacy.spec.ts` pins both halves: what is in
// the file and what is not.

const attachments = { select: { filename: true, contentType: true, size: true } } as const;
const pair = { mentor: { select: { fullName: true } }, mentee: { select: { fullName: true } } } as const;

function relationSelect() {
  return {
    id: true,
    kind: true,
    status: true,
    lifecycleState: true,
    pipelineStatus: true,
    startDate: true,
    completedAt: true,
    expectedEndDate: true,
    closurePlan: true,
    company: { select: { name: true } },
    interactions: { select: { date: true, type: true, notes: true } },
    meetings: { select: { title: true, scheduledAt: true, rsvp: true } },
  } as const;
}

export async function collectPersonalData(user: { id: string; email: string; orgId: string | null }) {
  const userId = user.id;
  // Rows of a mentorship the person is in, on either side.
  const myRelation = { relation: { OR: [{ menteeId: userId }, { mentorId: userId }] } };

  const [
    asMentee, asMentor, messages, goals, evaluations, weeklyReports, tasks, minutes, questions, kudos,
    personalNotes, relationNotes, accountNotes, personNotes, mentorshipRequests, applications, documents, cvFile, consents,
    projects, joinRequests, surveyResponses, formAnswers, meetingFeedback, events, attributes,
    supportMessages, supportReports, offers, mentorOffers, mentorApplications, agendas, meetingRequests, templates,
  ] = await Promise.all([
    prisma.mentorshipRelation.findMany({
      where: { menteeId: userId },
      select: { ...relationSelect(), mentor: { select: { fullName: true } } },
    }),
    prisma.mentorshipRelation.findMany({
      where: { mentorId: userId },
      select: { ...relationSelect(), nextActionAt: true, nextActionNote: true, mentee: { select: { fullName: true } } },
    }),
    // Written by this person only. The other side's lines are theirs, and a
    // message deleted for everyone has no text left to give.
    prisma.message.findMany({
      where: { senderId: userId, deletedForEveryoneAt: null },
      orderBy: { createdAt: 'asc' },
      select: { body: true, channel: true, createdAt: true, editedAt: true, conversationId: true, relationId: true, attachments },
    }),
    prisma.goal.findMany({
      where: { AND: [myRelation, readableGoalsWhere({ id: userId })] },
      select: {
        title: true, description: true, successCriteria: true, status: true, progress: true, visibility: true,
        dueDate: true, targetDate: true, createdAt: true, completedAt: true,
      },
    }),
    prisma.evaluation.findMany({
      where: myRelation,
      select: { type: true, scores: true, comment: true, createdAt: true, authorId: true, relation: { select: pair } },
    }),
    prisma.weeklyReport.findMany({
      where: { relation: { menteeId: userId } },
      orderBy: { weekStart: 'asc' },
      select: {
        weekStart: true, summary: true, hoursSpent: true, blockers: true, status: true, submittedAt: true,
        mentorComment: true, reviewedAt: true,
      },
    }),
    prisma.projectTask.findMany({
      where: { OR: [{ assigneeId: userId }, { createdById: userId }] },
      select: { title: true, done: true, doneAt: true, dueDate: true, createdAt: true, project: { select: { name: true } } },
    }),
    prisma.sessionNote.findMany({
      where: myRelation,
      select: { body: true, createdAt: true, updatedAt: true, relation: { select: pair } },
    }),
    prisma.mentorQuestion.findMany({
      where: myRelation,
      select: { question: true, answer: true, answeredAt: true, createdAt: true, relation: { select: pair } },
    }),
    prisma.kudo.findMany({
      where: { OR: [{ senderId: userId }, { recipientId: userId }] },
      select: { reason: true, createdAt: true, sender: { select: { fullName: true } }, recipient: { select: { fullName: true } } },
    }),
    prisma.personalNote.findMany({
      where: { userId },
      select: { category: true, body: true, createdAt: true, updatedAt: true },
    }),
    prisma.relationNote.findMany({
      where: { authorId: userId },
      select: { body: true, createdAt: true, relation: { select: { mentee: { select: { fullName: true } } } } },
    }),
    prisma.accountNote.findMany({
      where: { authorId: userId },
      select: { kind: true, body: true, happenedAt: true, company: { select: { name: true } } },
    }),
    prisma.personNote.findMany({
      where: { authorId: userId },
      select: { body: true, createdAt: true, user: { select: { fullName: true } } },
    }),
    prisma.mentorshipRequest.findMany({
      where: { menteeId: userId },
      select: {
        status: true, message: true, targetPosition: true, preferredField: true, preferredLanguages: true,
        rematchNote: true, createdAt: true, decidedAt: true,
      },
    }),
    prisma.application.findMany({
      where: { menteeId: userId },
      select: {
        stage: true, status: true, coverNote: true, screeningAnswers: true, createdAt: true, withdrawnAt: true,
        requisition: { select: { title: true } }, company: { select: { name: true } },
      },
    }),
    prisma.document.findMany({
      where: { ownerId: userId },
      select: {
        type: true, title: true, filename: true, contentType: true, size: true, version: true, reviewStatus: true,
        validFrom: true, validUntil: true, createdAt: true,
      },
    }),
    prisma.cvFile.findUnique({
      where: { userId },
      select: { filename: true, contentType: true, size: true, uploadedAt: true },
    }),
    prisma.userConsent.findMany({
      where: { userId },
      select: { type: true, version: true, grantedAt: true, revokedAt: true },
    }),
    prisma.projectMember.findMany({
      where: { userId },
      select: { role: true, functionalRole: true, addedAt: true, project: { select: { name: true } } },
    }),
    prisma.projectJoinRequest.findMany({
      where: { userId },
      select: { message: true, status: true, createdAt: true, project: { select: { name: true } } },
    }),
    // An anonymous answer has no respondent, so it cannot be found and is not here.
    prisma.surveyResponse.findMany({
      where: { respondentId: userId },
      select: { submittedAt: true, survey: { select: { title: true } }, answers: { select: { questionKey: true, value: true, text: true } } },
    }),
    prisma.formResponse.findMany({
      where: { userId },
      select: { fieldKey: true, value: true, updatedAt: true },
    }),
    prisma.meetingFeedback.findMany({
      where: { raterId: userId },
      select: { happened: true, helpfulness: true, note: true, createdAt: true, meeting: { select: { title: true, scheduledAt: true } } },
    }),
    prisma.eventRegistration.findMany({
      where: { userId },
      select: { state: true, registeredAt: true, cancelledAt: true, attendance: true, event: { select: { title: true, startsAt: true } } },
    }),
    prisma.userAttributeValue.findMany({
      where: { userId },
      select: { value: true, updatedAt: true, attribute: { select: { key: true } } },
    }),
    prisma.supportMessage.findMany({
      where: { senderId: userId },
      orderBy: { createdAt: 'asc' },
      select: { body: true, createdAt: true, ticketId: true, attachments },
    }),
    prisma.supportReport.findMany({
      where: { userId },
      select: { type: true, rating: true, description: true, url: true, status: true, createdAt: true },
    }),
    // A draft has not been sent, so its candidate has not seen it (src/app/api/offers).
    prisma.offer.findMany({
      where: { relation: { menteeId: userId }, status: { not: 'DRAFT' } },
      select: {
        status: true, position: true, startDate: true, sentAt: true, decidedAt: true, declineNote: true,
        company: { select: { name: true } }, ...compensationSelect(),
      },
    }),
    prisma.mentorOffer.findMany({
      where: { OR: [{ mentorId: userId }, { menteeId: userId }] },
      select: { message: true, status: true, createdAt: true, decidedAt: true, ...pair },
    }),
    // Written before there was an account, so it is found by address inside the
    // person's own organization, the way the erasure finds it.
    prisma.mentorApplication.findMany({
      where: erasureScoped({ email: user.email }, user.orgId, await defaultOrgId()),
      select: {
        fullName: true, email: true, phone: true, linkedinUrl: true, expertise: true, experience: true,
        motivation: true, capacity: true, formAnswers: true, status: true, createdAt: true,
      },
    }),
    prisma.sessionAgenda.findMany({
      where: myRelation,
      select: { createdAt: true, items: { orderBy: { order: 'asc' }, select: { text: true, done: true } } },
    }),
    prisma.meetingRequest.findMany({
      where: { requestedById: userId },
      select: { topic: true, proposedAt: true, status: true, createdAt: true },
    }),
    prisma.messageTemplate.findMany({
      where: { ownerId: userId },
      select: { title: true, channel: true, createdAt: true },
    }),
  ]);

  return {
    mentorships: { asMentee, asMentor },
    messagesSent: messages,
    goals,
    evaluations: evaluations.map(({ authorId, ...e }) => ({ ...e, writtenByMe: authorId === userId })),
    weeklyReports,
    tasks,
    meetingMinutes: minutes,
    questions,
    thanks: kudos,
    notes: { personal: personalNotes, aboutMentorships: relationNotes, aboutCompanies: accountNotes, aboutPeople: personNotes },
    mentorshipRequests,
    applications,
    offers,
    mentorOffers,
    mentorApplications,
    meetingAgendas: agendas,
    meetingRequests,
    messageTemplates: templates,
    files: { cv: cvFile, documents },
    consents,
    projects: { memberships: projects, joinRequests },
    surveys: surveyResponses,
    formAnswers,
    meetingFeedback,
    events,
    attributes,
    support: { messagesSent: supportMessages, reports: supportReports },
  };
}
