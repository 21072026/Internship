// The starter pack's sample programme (#2066): a small, clearly labelled
// synthetic set inside a real tenant, so the first login does not open on
// empty screens — 1 company, 1 requisition, 2 mentors, 4 mentees spread over
// the pipeline, a few interactions and one weekly report.
//
// THE RULES
//   • Every row is tagged `sampleData: true` (User, Company,
//     MentorshipRelation, Requisition — the rest hangs off a relation and goes
//     with it), and `removeSampleProgram` deletes exactly those rows.
//   • Every name says "(sample)" and every address is `@sample.invalid`: the
//     .invalid TLD is reserved (RFC 2606), so no message to these people can
//     ever be delivered, whatever a later feature decides to send — and
//     `prepareEmail()` refuses the address before it is queued (`unmailableRecipient`),
//     so a reminder to a sample mentor is not a bounce on the sending domain.
//   • Stages are the org's own, picked by position among its on-path stages —
//     never a hardcoded key (scripts/check-stage-keys.mjs, #1886).
//   • Idempotent: an org that already has sample rows gets nothing new.
//   • Internship only: a vertical without the `mentorship` capability has no
//     mentors or mentees to show, so it gets no sample programme.

import type { Prisma } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { raiseRequisitionStatus } from '@/lib/requisitionEvents';
import { createUser } from '@/lib/userCreate';
import { defaultPipelineStages } from '@/lib/pipeline';
import { verticalHasCapability } from '@/lib/verticals';
import { stageTrialWindow } from '@/lib/trialWindow';
import { utcWeekStart } from '@/lib/week';
import { SAMPLE_EMAIL_DOMAIN } from '@/lib/menteeAccount';
import type { Locale } from '@/i18n/config';
import type { LocalizedLabel } from '@/lib/programTemplates';
import { hardDeleteUser } from '@/lib/accountErasure';

type Tx = Prisma.TransactionClient;

const DAY = 24 * 60 * 60 * 1000;

const MENTORS = ['Aylin Kaya', 'Jonas Weber'];
const MENTEES = ['Ada Demir', 'Ben Fischer', 'Ceren Yıldız', 'David Schmidt'];
/** Where each mentee stands: a position among the org's on-path stages (clamped). */
const STAGE_POSITIONS = [0, 2, 5, 8];

/**
 * The words of the sample rows, in the language of the admin who loads them:
 * they are stored as data, so they are chosen once, at creation.
 */
const SAMPLE_COPY = {
  mark: { en: '(sample)', tr: '(örnek)', de: '(Beispiel)' },
  requisition: { en: 'Junior developer', tr: 'Junior yazılım geliştirici', de: 'Junior-Entwickler/in' },
  kickOff: { en: 'Kick-off', tr: 'Tanışma toplantısı', de: 'Auftaktgespräch' },
  kickOffNotes: {
    en: 'Agreed on three goals for the term and a weekly rhythm.',
    tr: 'Dönem için üç hedefte ve haftalık görüşme ritminde anlaştık.',
    de: 'Drei Ziele für die Phase und einen wöchentlichen Rhythmus vereinbart.',
  },
  cvReview: { en: 'CV review', tr: 'Özgeçmiş değerlendirmesi', de: 'Durchsicht des Lebenslaufs' },
  cvReviewNotes: {
    en: 'Tightened the project section; added two measurable results.',
    tr: 'Proje bölümünü sadeleştirdik; ölçülebilir iki sonuç ekledik.',
    de: 'Den Projektteil gestrafft und zwei messbare Ergebnisse ergänzt.',
  },
  checkIn: { en: 'Check-in', tr: 'Durum görüşmesi', de: 'Zwischengespräch' },
  checkInNotes: {
    en: 'First week at the host company went well; onboarding docs were outdated.',
    tr: 'Şirketteki ilk hafta iyi geçti; işe başlangıç belgeleri güncel değildi.',
    de: 'Die erste Woche im Unternehmen lief gut; die Unterlagen zum Einstieg waren veraltet.',
  },
  interviewPrep: { en: 'Interview prep', tr: 'Mülakat hazırlığı', de: 'Vorbereitung auf das Bewerbungsgespräch' },
  interviewPrepNotes: {
    en: 'Shared three practice questions for the technical round.',
    tr: 'Teknik görüşme için üç alıştırma sorusu paylaştım.',
    de: 'Drei Übungsfragen für das Fachgespräch geschickt.',
  },
  reportSummary: {
    en: 'Set up the local environment and shipped a first small fix',
    tr: 'Geliştirme ortamını kurdum ve ilk küçük düzeltmeyi yayına aldım',
    de: 'Die Entwicklungsumgebung eingerichtet und eine erste kleine Korrektur ausgeliefert',
  },
  reportBlockers: { en: 'VPN access took two days', tr: 'VPN erişimi iki gün sürdü', de: 'Der VPN-Zugang hat zwei Tage gedauert' },
} satisfies Record<string, LocalizedLabel>;

export interface SampleProgramResult {
  created: number;
  skipped: number;
}

const sampleEmail = (kind: string, n: number, orgId: string) => `sample-${kind}-${n}.${orgId}@${SAMPLE_EMAIL_DOMAIN}`;

/** Create the sample set inside the caller's transaction. */
export async function createSampleProgram(tx: Tx, orgId: string, locale: Locale = 'en', now = new Date()): Promise<SampleProgramResult> {
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { vertical: true } });
  if (!org || !verticalHasCapability(org.vertical, 'mentorship')) return { created: 0, skipped: 0 };
  if (await tx.user.count({ where: { orgId, sampleData: true } })) return { created: 0, skipped: 1 };

  const own = await tx.pipelineStage.findMany({ where: { orgId }, orderBy: { order: 'asc' }, select: { key: true, isTerminal: true, isOffPath: true } });
  const stages = own.length ? own : defaultPipelineStages();
  const onPath = stages.filter((s) => !s.isTerminal && !s.isOffPath);
  const stageAt = (i: number) => onPath[Math.min(i, onPath.length - 1)].key;

  const say = (key: keyof typeof SAMPLE_COPY) => SAMPLE_COPY[key][locale];
  const marked = (text: string) => `${text} ${say('mark')}`;
  const password = await bcrypt.hash(randomBytes(18).toString('hex'), 10);
  let created = 0;
  const company = await tx.company.create({ data: { orgId, name: marked('Northwind Labs'), sampleData: true }, select: { id: true } });
  created++;
  // A requisition is a `placements` module row: only a vertical that has it gets one.
  if (verticalHasCapability(org.vertical, 'placements')) {
    const requisition = await tx.requisition.create({ data: { orgId, companyId: company.id, title: marked(say('requisition')), status: 'OPEN', openings: 2, sampleData: true }, select: { id: true } });
    await raiseRequisitionStatus(tx, { requisitionId: requisition.id, orgId, from: null, to: 'OPEN' });
    created++;
  }

  const mentorIds: string[] = [];
  for (const [i, name] of MENTORS.entries()) {
    const u = await createUser(tx, {
      data: { orgId, email: sampleEmail('mentor', i + 1, orgId), fullName: marked(name), role: 'MENTOR', password, mentorOnboardingSeenAt: now, sampleData: true },
      select: { id: true },
    }, { source: 'sample' });
    mentorIds.push(u.id);
    created++;
  }
  const relationIds: string[] = [];
  for (const [i, name] of MENTEES.entries()) {
    const mentee = await createUser(tx, {
      data: { orgId, email: sampleEmail('mentee', i + 1, orgId), fullName: marked(name), role: 'MENTEE', password, sampleData: true },
      select: { id: true },
    }, { source: 'sample' });
    const pipelineStatus = stageAt(STAGE_POSITIONS[i]);
    const startDate = new Date(now.getTime() - (60 - i * 10) * DAY);
    const rel = await tx.mentorshipRelation.create({
      data: {
        orgId,
        mentorId: mentorIds[i < 2 ? 0 : 1],
        menteeId: mentee.id,
        status: 'ACTIVE',
        pipelineStatus,
        startDate,
        ...(i === 2 ? { companyId: company.id } : {}),
        sampleData: true,
        ...(await stageTrialWindow({ orgId, toStage: pipelineStatus, enteredAt: startDate })),
      },
      select: { id: true },
    });
    relationIds.push(rel.id);
    created += 2;
  }

  await tx.interactionLog.createMany({
    data: [
      { relationId: relationIds[0], date: new Date(now.getTime() - 20 * DAY), type: 'Meeting', subject: marked(say('kickOff')), notes: say('kickOffNotes') },
      { relationId: relationIds[1], date: new Date(now.getTime() - 12 * DAY), type: 'Feedback', subject: marked(say('cvReview')), notes: say('cvReviewNotes') },
      { relationId: relationIds[2], date: new Date(now.getTime() - 6 * DAY), type: 'Call', subject: marked(say('checkIn')), notes: say('checkInNotes') },
      { relationId: relationIds[3], date: new Date(now.getTime() - 3 * DAY), type: 'Email', subject: marked(say('interviewPrep')), notes: say('interviewPrepNotes') },
    ],
  });
  await tx.weeklyReport.create({
    data: {
      orgId,
      relationId: relationIds[2],
      weekStart: utcWeekStart(new Date(now.getTime() - 7 * DAY)),
      summary: `${marked(say('reportSummary'))}.`,
      blockers: `${marked(say('reportBlockers'))}.`,
      hoursSpent: 32,
      status: 'SUBMITTED',
      submittedAt: new Date(now.getTime() - 3 * DAY),
    },
  });
  created += 5;
  return { created, skipped: 0 };
}

export interface SampleRemoval {
  relations: number;
  requisitions: number;
  users: number;
  companies: number;
}

/**
 * Remove exactly the sample rows of one org. Relations first (their logs,
 * reports and moves go with them), then requisitions, then the sample people
 * — through the same hard delete account erasure uses, so anything a real
 * admin did with them since (a message, a note) does not block the delete —
 * and last the sample companies. A row without `sampleData` is never touched.
 */
export async function removeSampleProgram(orgId: string): Promise<SampleRemoval> {
  const relations = await prisma.mentorshipRelation.deleteMany({ where: { orgId, sampleData: true } });
  const requisitions = await prisma.requisition.deleteMany({ where: { orgId, sampleData: true } });
  const people = await prisma.user.findMany({ where: { orgId, sampleData: true }, select: { id: true } });
  for (const p of people) await hardDeleteUser(p.id);
  const companies = await prisma.company.deleteMany({ where: { orgId, sampleData: true } });
  return { relations: relations.count, requisitions: requisitions.count, users: people.length, companies: companies.count };
}
