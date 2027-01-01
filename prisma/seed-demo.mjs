import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { assertSafeDemoTarget } from './demoTarget.mjs';
import { assignDefaultOrg } from './backfill-organization.mjs';
import { seedMarketingDemo } from './seed-demo-marketing.mjs';
import { seedInternshipFeatures, seedDailyLife, seedOwnPages, seedInquiries, seedAffiliateDemo } from './seed-demo-features.mjs';

// Rich DEMO seed (#550) — fully synthetic data for local development and demos,
// so nobody needs real user PII to work on the app. Idempotent: every record it
// creates is namespaced (emails end in @demo.example.com, names carry "Demo"),
// and re-running skips anything that already exists.
//
// Usage:  npm run seed:demo            (after: npx prisma db push)
// The base first-admin seed (prisma/seed.mjs) is unchanged and still runs via
// `npx prisma db seed`.
//
// SAFETY: refuses to run unless DATABASE_URL points at localhost/127.0.0.1, at
// a `*_demo` database, or at a per-PR topic database (`internship_pr<N>`) with
// SEED_DEMO_FORCE=1. The shared preview/prod DBs must never receive demo rows
// by accident.

const prisma = new PrismaClient();

const DEMO_DOMAIN = 'demo.example.com';
const PASSWORD = process.env.SEED_DEMO_PASSWORD || 'DemoPass123!';

// The predicate itself lives in ./demoTarget.mjs so the fidelity checker
// (scripts/check-demo-fidelity.mjs, #2063) enforces the SAME definition of
// "local". Two copies could drift, and a guard that two tools disagree about
// is not a guard.
function assertSafeTarget() {
  assertSafeDemoTarget('seed-demo');
}

const MENTORS = [
  { email: `mentor.aylin@${DEMO_DOMAIN}`, fullName: 'Aylin Demo (Mentor)', bio: 'Frontend developer for ten years. I like clear pull requests and good questions. (demo)', skills: ['React', 'TypeScript', 'Next.js'], interests: 'Frontend architecture, mentoring juniors', mentorCapacity: 4 },
  { email: `mentor.baran@${DEMO_DOMAIN}`, fullName: 'Baran Demo (Mentor)', bio: "I build payment backends and help juniors read other people's code. (demo)", skills: ['Java', 'Spring', 'SQL'], interests: 'Backend systems, databases', mentorCapacity: 3 },
  { email: `mentor.ceyda@${DEMO_DOMAIN}`, fullName: 'Ceyda Demo (Mentor)', bio: 'Data engineer. Happy to talk about pipelines, SQL and first jobs. (demo)', skills: ['Python', 'Data Engineering'], interests: 'Data pipelines, analytics', mentorCapacity: 2 },
];

const MENTEES = [
  { email: `mentee.deniz@${DEMO_DOMAIN}`, fullName: 'Deniz Demo', university: 'Boğaziçi University', department: 'Computer Engineering', graduationYear: 2027, city: 'Istanbul', skills: ['React', 'JavaScript'], targetPosition: 'Frontend Developer', stage: 'APPLICATION_100' },
  { email: `mentee.efe@${DEMO_DOMAIN}`, fullName: 'Efe Demo', university: 'ODTÜ', department: 'Computer Engineering', graduationYear: 2026, city: 'Ankara', skills: ['Java', 'Spring'], targetPosition: 'Backend Developer', stage: 'INTERVIEW_PENDING_250' },
  { email: `mentee.firat@${DEMO_DOMAIN}`, fullName: 'Fırat Demo', university: 'İTÜ', department: 'Software Engineering', graduationYear: 2026, city: 'Istanbul', skills: ['Python', 'SQL'], targetPosition: 'Data Engineer', stage: 'INTERNSHIP_STARTING_300' },
  { email: `mentee.gizem@${DEMO_DOMAIN}`, fullName: 'Gizem Demo', university: 'Bilkent University', department: 'Computer Science', graduationYear: 2026, city: 'Ankara', skills: ['React', 'Node.js'], targetPosition: 'Fullstack Developer', stage: 'INTERNSHIP_IN_PROGRESS_450' },
  { email: `mentee.hakan@${DEMO_DOMAIN}`, fullName: 'Hakan Demo', university: 'Ege University', department: 'Computer Engineering', graduationYear: 2025, city: 'Izmir', skills: ['C#', '.NET'], targetPosition: 'Backend Developer', stage: 'INTERNSHIP_COMPLETED_490' },
  { email: `mentee.irem@${DEMO_DOMAIN}`, fullName: 'İrem Demo', university: 'Hacettepe University', department: 'AI Engineering', graduationYear: 2025, city: 'Ankara', skills: ['Python', 'ML'], targetPosition: 'ML Engineer', stage: 'HIREABLE_600' },
  { email: `mentee.kaan@${DEMO_DOMAIN}`, fullName: 'Kaan Demo', university: 'Sabancı University', department: 'Computer Science', graduationYear: 2025, city: 'Istanbul', skills: ['TypeScript', 'Next.js'], targetPosition: 'Frontend Developer', stage: 'HIRED_660' },
  { email: `mentee.lale@${DEMO_DOMAIN}`, fullName: 'Lale Demo', university: 'KTÜ', department: 'Software Engineering', graduationYear: 2026, city: 'Trabzon', skills: ['Java', 'Kotlin'], targetPosition: 'Mobile Developer', stage: 'JOB_SEEKING_500' },
];

const COMPANIES = [
  { name: 'Demo Yazılım A.Ş.', industry: 'Software', size: '50-100' },
  { name: 'Demo Data GmbH', industry: 'Data & Analytics', size: '10-50' },
];

// ---------------------------------------------------------------------------
// The development / oversight half of the demo set (#2062): weekly reports,
// to-dos, mentor questions and document requirements. Everything below hangs
// off the mentors, mentees, relations and project created above rather than
// inventing a parallel world.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Canonical Monday 00:00 UTC of the week `offsetWeeks` away from today — the
 * same anchoring the app itself uses (`utcWeekStart`, src/lib/week.ts), which
 * is what turns WeeklyReport's `@@unique([relationId, weekStart])` into the
 * dedupe key for a re-run instead of a source of duplicates.
 */
function utcMonday(offsetWeeks = 0) {
  const now = new Date();
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7) + offsetWeeks * 7);
  return day;
}

// A weekly diary only makes sense once the internship is running.
const INTERNSHIP_STAGE = 'INTERNSHIP_IN_PROGRESS_450';
const REPORTING_STAGES = [INTERNSHIP_STAGE, 'INTERNSHIP_COMPLETED_490', 'HIREABLE_600', 'HIRED_660'];

// One piece of work per interning relation, so four diaries do not read as four
// copies of the same week. Indexed, not random — the seed stays deterministic.
const REPORT_TOPICS = ['the reporting screen', 'the CSV export', 'the analytics dashboard', 'the notification centre'];

// Three entries from the shared to-do pool, copied VERBATIM (title + all three
// languages) from prisma/seed-goal-templates.mjs. That seeder fills the pool on
// every prod deploy but is not part of the demo path — infra/server/demo-refresh.sh
// and infra/server/topic-deploy.sh run seed.mjs + seed-demo.mjs and nothing else
// — so without these three the demo has no shared template to hand out and the
// "your mentor sent you this" rendering path (ProjectTask.templateId) is dead.
// The Turkish wording is the pool's dedupe key, so copying it verbatim means a
// database where seed-goal-templates already ran gains nothing here.
const SHARED_TASK_TEMPLATES = [
  {
    key: 'run-locally',
    translations: {
      tr: 'Projeyi yerelde çalıştır: depoyu klonla, kur ve ayağa kaldır',
      en: 'Get the project running locally: clone, install, start it',
      de: 'Das Projekt lokal zum Laufen bringen: klonen, installieren, starten',
    },
  },
  {
    key: 'weekly-note',
    translations: {
      tr: 'Haftalık ilerleme notunu yaz ve mentoruna gönder',
      en: 'Write your weekly progress note and send it to your mentor',
      de: 'Den wöchentlichen Fortschrittsbericht schreiben und an den Mentor senden',
    },
  },
  {
    key: 'find-a-bug',
    translations: {
      tr: 'Bir hata (bug) bul ve nasıl tekrar edildiğini adım adım yaz',
      en: 'Find a bug and write down the steps to reproduce it',
      de: 'Einen Bug finden und die Schritte zum Reproduzieren aufschreiben',
    },
  },
];

// What the demo organisation asks every intern for. `labels` carries all three
// languages because that JSON shape is how the app renders a requirement per
// reader (src/lib/documentRequirements.ts). `appliesToStage` must be a real
// pipeline-stage key (src/lib/pipeline.ts). Nobody owes a contract at first contact:
// the mentee a visitor signs in as would open on a warning whose button, an upload,
// is switched off on the demo.
const DOCUMENT_REQUIREMENTS = [
  {
    key: 'demo-internship-agreement',
    order: 0,
    appliesToStage: 'INTERNSHIP_STARTING_300',
    labels: { en: 'Internship agreement (demo)', tr: 'Staj sözleşmesi (demo)', de: 'Praktikumsvertrag (Demo)' },
  },
  {
    key: 'demo-insurance-form',
    order: 1,
    appliesToStage: 'INTERNSHIP_IN_PROGRESS_450',
    labels: { en: 'Accident insurance form (demo)', tr: 'Kaza sigortası formu (demo)', de: 'Unfallversicherungsformular (Demo)' },
  },
  {
    key: 'demo-university-approval',
    order: 2,
    appliesToStage: 'INTERNSHIP_STARTING_300',
    labels: { en: 'University approval letter (demo)', tr: 'Üniversite onay yazısı (demo)', de: 'Genehmigungsschreiben der Universität (Demo)' },
  },
  {
    key: 'demo-final-report',
    order: 3,
    appliesToStage: 'INTERNSHIP_COMPLETED_490',
    labels: { en: 'Final internship report (demo)', tr: 'Staj bitirme raporu (demo)', de: 'Abschlussbericht des Praktikums (Demo)' },
  },
];

/**
 * A real, openable one-page PDF built from a few lines of synthetic text.
 *
 * Document.data is required bytes, and the app both sniffs the magic bytes on
 * upload (`contentMatchesType`, src/lib/fileType.ts) and hands the bytes back
 * on download — so a `Buffer.from('%PDF-1.4')` stub would satisfy the column
 * and then fail to open in front of whoever clicked it. Hand-rolled rather than
 * pulled from pdf-lib to keep the seeder's dependencies at prisma + bcryptjs,
 * and byte-for-byte deterministic: same text in, same bytes out, every run.
 *
 * The page uses the standard Helvetica font, so `lines` must be plain ASCII:
 * anything outside it is dropped rather than drawn as a stray glyph.
 */
function demoPdf(lines) {
  const escape = (value) => value.replace(/[^\x20-\x7e]/g, '').replace(/([\\()])/g, '\\$1');
  const stream = `${lines
    .map((line, index) => `BT /F1 12 Tf 72 ${700 - index * 18} Td (${escape(line)}) Tj ET`)
    .join('\n')}\n`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const startxref = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${startxref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

// The users of the INTERNSHIP world (#2590), as a Prisma `where` fragment.
// Everything this half of the seeder creates is the internship product's demo
// set, and it is created org-less: the org backfill further down
// (`assignDefaultOrg`) later stamps the default org onto every NULL-orgId row,
// so on a re-seed these rows carry the default org's id — hence "not a
// marketing organization's user" rather than an `orgId` equality that would
// miss one state or the other. `User.email` is no longer unique (the marketing
// tenant seeded below lives in the same @demo.example.com namespace), so the
// lookup must say which world it means; it must never adopt — let alone later
// move — a row that belongs to the marketing tenant. Plain-ESM mirror of
// `worldUserWhere('INTERNSHIP')`, src/lib/userWorld.ts; keep the list of
// non-default verticals in step with src/lib/verticals.ts.
const INTERNSHIP_WORLD = { NOT: { org: { is: { vertical: { in: ['MARKETING'] } } } } };

/** Before the oldest demo mentorship, which started 60 days ago. */
const JOINED_DAYS_AGO = 75;

async function upsertUser({ email, fullName, role, extra = {} }) {
  const existing = await prisma.user.findFirst({ where: { email, ...INTERNSHIP_WORLD }, orderBy: { createdAt: 'asc' } });
  if (existing) return existing;
  const hash = await bcrypt.hash(PASSWORD, 10);
  const user = await prisma.user.create({
    // The account is older than what happened to it: the announcement feed shows
    // nobody what was sent before they joined (#1161), so an account created
    // "now" reads a demo announcement from last week as not for them.
    data: { email, password: hash, role, fullName, skills: [], createdAt: new Date(Date.now() - JOINED_DAYS_AGO * DAY_MS), ...extra },
  });
  console.log(`created ${role}: ${email}`);
  return user;
}

// The AI pack for a demo tenant (#1738). The admin AI tools — the match
// rationale, the survey summary, the open-text insights, the analytics
// narrative — sit behind the AI_PACKAGE add-on since #1738, and the demo must
// show the whole product (#2061): without this grant every topic environment's
// admin AI tools would render locked. A grant rather than a plan, because the
// pack is grant-only (GRANT_ONLY_FEATURES in src/lib/plans.ts). Idempotent over
// @@unique([orgId, feature]), and its note is deliberately NOT the marker of
// prisma/backfill-ai-package-grandfather.mjs: that backfill counts only its own
// marker, so a seeded local database still gets the grandfather decision on
// its own terms, and its createMany skips this row instead of duplicating it.
async function grantAiPack(orgId, tenant) {
  await prisma.orgEntitlement.upsert({
    where: { orgId_feature: { orgId, feature: 'AI_PACKAGE' } },
    create: {
      orgId,
      feature: 'AI_PACKAGE',
      note: `Demo tenant (${tenant}): the AI pack is granted so the demo shows the whole product (#1738, #2061).`,
    },
    update: {},
  });
  console.log(`granted AI_PACKAGE to the ${tenant} demo tenant`);
}

async function main() {
  assertSafeTarget();

  // Admin — the identity /demo hands out for the public demo (#966). Namespaced
  // like every other demo row, so it never collides with the real first admin
  // that prisma/seed.mjs creates from SEED_ADMIN_EMAIL.
  const demoAdmin = await upsertUser({
    email: `admin.demo@${DEMO_DOMAIN}`,
    fullName: 'Admin Demo',
    role: 'ADMIN',
    // Super admin (#1535): tenant management is gated on this flag, and the
    // demo identity is the only admin on a preview/topic environment — without
    // it /admin/organizations would be a dead screen there.
    extra: { emailVerified: true, isSuperAdmin: true },
  });
  // upsertUser leaves an existing row untouched, so a demo database seeded
  // before the flag existed needs this one idempotent nudge.
  if (!demoAdmin.isSuperAdmin) {
    await prisma.user.update({ where: { id: demoAdmin.id }, data: { isSuperAdmin: true } });
  }

  // Mentors
  const mentors = [];
  for (const m of MENTORS) {
    mentors.push(await upsertUser({
      email: m.email, fullName: m.fullName, role: 'MENTOR',
      extra: { skills: m.skills, interests: m.interests, mentorCapacity: m.mentorCapacity, bio: m.bio, emailVerified: true, mentorOnboardingSeenAt: new Date() },
    }));
  }

  // Companies (+ one read-only company login each). Open positions are the
  // requisitions seeded below — nothing writes CompanyNeed since #1875.
  const companies = [];
  for (const c of COMPANIES) {
    let company = await prisma.company.findFirst({ where: { name: c.name } });
    if (!company) {
      company = await prisma.company.create({
        data: { name: c.name, industry: c.industry, size: c.size },
      });
      console.log(`created company: ${c.name}`);
    }
    companies.push(company);
    const loginEmail = `company.${companies.length}@${DEMO_DOMAIN}`;
    await upsertUser({
      email: loginEmail, fullName: `${c.name} Observer`, role: 'COMPANY',
      extra: { companyId: company.id, emailVerified: true },
    });
  }

  // A cohort to group the relations
  let cohort = await prisma.cohort.findFirst({ where: { name: 'Demo Cohort 2026' } });
  if (!cohort) cohort = await prisma.cohort.create({ data: { name: 'Demo Cohort 2026', term: '2026' } });

  // A demo project with tasks (owned by the first mentor)
  let project = await prisma.project.findFirst({ where: { name: 'Demo CRM Uygulaması' } });
  if (!project) {
    project = await prisma.project.create({
      data: {
        name: 'Demo CRM Uygulaması',
        description: 'Synthetic internship project used for demos.',
        technologies: ['TypeScript', 'Next.js', 'Prisma'],
        ownerType: 'MENTOR',
        ownerUserId: mentors[0].id,
        status: 'ACTIVE',
        tasks: { create: [
          { title: 'Set up repository', done: true, order: 0 },
          { title: 'Build login flow', done: true, order: 1 },
          { title: 'Implement dashboard', done: false, order: 2 },
        ] },
      },
    });
    console.log('created demo project');
  }

  // Mentees + relations spread across the pipeline
  for (let i = 0; i < MENTEES.length; i++) {
    const m = MENTEES[i];
    const mentor = mentors[i % mentors.length];
    const company = companies[i % companies.length];
    const mentee = await upsertUser({
      email: m.email, fullName: m.fullName, role: 'MENTEE',
      extra: {
        university: m.university, department: m.department, graduationYear: m.graduationYear,
        city: m.city, skills: m.skills, targetPosition: m.targetPosition, emailVerified: true,
        // Half the mentees opt into company visibility so the talent pool has content.
        ...(i % 2 === 0 ? { publicProfile: true, consents: { create: { type: 'TALENT_POOL_VISIBILITY', grantedAt: new Date() } } } : {}),
      },
    });

    // One mentee, at most one ACTIVE mentor (#419) — no status filter on
    // purpose: a demo mentee that already has ANY relation is skipped entirely,
    // so a re-seed can never add a second one.
    const existingRel = await prisma.mentorshipRelation.findFirst({ where: { menteeId: mentee.id } });
    if (existingRel) continue;

    const rel = await prisma.mentorshipRelation.create({
      data: {
        mentorId: mentor.id, menteeId: mentee.id,
        companyId: i % 2 === 0 ? company.id : null,
        cohortId: cohort.id,
        projectId: i === 3 ? project.id : null,
        pipelineStatus: m.stage,
        // The first one is the mentee a visitor signs in as, still at first contact:
        // "you have been in this stage for 60 days" reads like a programme nobody runs.
        startDate: new Date(Date.now() - (i === 0 ? 12 : 60 - i * 5) * 24 * 60 * 60 * 1000),
      },
    });

    // Interaction history (varied recency so the attention queue has content)
    await prisma.interactionLog.create({
      data: { relationId: rel.id, type: 'Meeting', notes: 'Kick-off meeting (demo)', date: new Date(Date.now() - (i === 0 ? 11 : 30 - i * 3) * 24 * 60 * 60 * 1000) },
    });
    if (i % 2 === 0) {
      await prisma.interactionLog.create({
        data: { relationId: rel.id, type: 'Feedback', notes: 'Progress check (demo)', date: new Date(Date.now() - i * 2 * 24 * 60 * 60 * 1000) },
      });
    }

    // Goals — some open, some done
    await prisma.goal.create({ data: { relationId: rel.id, title: 'Complete onboarding checklist', status: 'DONE', completedAt: new Date(), createdByRole: 'MENTOR' } });
    if (i % 3 !== 0) {
      await prisma.goal.create({ data: { relationId: rel.id, title: 'Ship first feature PR', status: 'OPEN', createdByRole: 'MENTOR' } });
    }

    // A mentor evaluation for mentees past the internship start
    if (['INTERNSHIP_IN_PROGRESS_450', 'INTERNSHIP_COMPLETED_490', 'HIREABLE_600', 'HIRED_660'].includes(m.stage)) {
      await prisma.evaluation.create({
        data: {
          relationId: rel.id, authorId: mentor.id, type: m.stage === 'INTERNSHIP_COMPLETED_490' ? 'FINAL' : 'INTERIM',
          scores: { technical: 3 + (i % 3), communication: 4, reliability: 3 + (i % 2), growth: 4 },
          comment: 'Synthetic demo evaluation.',
        },
      });
    }

    // Status history so time-in-stage analytics have data. A mentee who is
    // still on the first stage has not moved anywhere: seeding
    // APPLICATION_100 → APPLICATION_100 for them is exactly the no-op row of
    // #934, and it was the one the bug report reproduced against ("Deniz Demo
    // · Stage history (1) · 100 · İlk temas → 100 · İlk temas").
    //
    // A mentee whose internship has started gets the internship stage itself
    // in their history (#1917): it opens the day after the relation did, and —
    // for one who has since finished — closes three days ago. That window is
    // what weekly-report compliance counts owed weeks from; without it every
    // finished intern would read as "never interned" and the compliance
    // screen would hold one row.
    if (REPORTING_STAGES.includes(m.stage)) {
      const startDate = rel.startDate.getTime();
      await prisma.statusChange.create({
        data: { relationId: rel.id, fromStatus: 'APPLICATION_100', toStatus: INTERNSHIP_STAGE, changedById: mentor.id, createdAt: new Date(startDate + DAY_MS) },
      });
      if (m.stage !== INTERNSHIP_STAGE) {
        await prisma.statusChange.create({
          data: { relationId: rel.id, fromStatus: INTERNSHIP_STAGE, toStatus: m.stage, changedById: mentor.id, createdAt: new Date(Date.now() - 3 * DAY_MS) },
        });
      }
    } else if (m.stage !== 'APPLICATION_100') {
      await prisma.statusChange.create({
        data: { relationId: rel.id, fromStatus: 'APPLICATION_100', toStatus: m.stage, changedById: mentor.id, createdAt: new Date(Date.now() - i * 7 * 24 * 60 * 60 * 1000) },
      });
    }

    console.log(`created relation: ${m.fullName} → ${mentor.fullName} (${m.stage})`);
  }

  // Org backfill (#1272): the demo box reseeds between deploys, so without
  // this the freshly created org-less rows 403 the COMPANY demo account
  // (fail-closed org scoping, #1227) until the next deploy's backfill runs.
  const defaultOrg = await prisma.organization.upsert({
    where: { slug: 'default' },
    update: {},
    create: { slug: 'default', name: 'Default Organization' },
    select: { id: true },
  });
  // Every nullable orgId column, derived from the schema — not a hand-kept list
  // that drifts (#1557). Must stay here, before the rows below whose orgId is a
  // REQUIRED column and is read from the relations/users backfilled above.
  await assignDefaultOrg(prisma, defaultOrg.id);
  console.log('backfilled default org onto demo rows');
  await grantAiPack(defaultOrg.id, 'internship');
  // The developer portal's sandbox key (#1992) reads /api/v1, which is the
  // INTEGRATIONS_API feature: without the grant every sandbox call answers 403
  // feature_locked. Same shape and idempotency as the AI pack above.
  await prisma.orgEntitlement.upsert({
    where: { orgId_feature: { orgId: defaultOrg.id, feature: 'INTEGRATIONS_API' } },
    create: { orgId: defaultOrg.id, feature: 'INTEGRATIONS_API', note: 'Demo tenant (internship): API access so the /developers sandbox key reaches the demo data (#1992).' },
    update: {},
  });

  // ---------------------------------------------------------------------------
  // Development / oversight half (#2062): weekly reports, to-dos, mentor
  // questions and document requirements. Until now these four screens seeded
  // zero rows, so the oversight story we tell a coordinator — "you see a weekly
  // report from every intern, the documents they still owe you, the questions
  // they asked and the to-dos they are working through" — was four empty
  // screens on every demo and per-PR environment.
  //
  // Deliberately placed AFTER the org backfill above: WeeklyReport.orgId and
  // DocumentRequirement.orgId are REQUIRED columns, and the relations and users
  // they read that id from only acquire theirs a few lines up.
  // ---------------------------------------------------------------------------

  const demoRelations = await prisma.mentorshipRelation.findMany({
    where: { mentee: { email: { endsWith: `@${DEMO_DOMAIN}` } } },
    select: { id: true, orgId: true, mentorId: true, menteeId: true, pipelineStatus: true, mentee: { select: { email: true } } },
    // Ordered by e-mail, not by date: `startDate` is derived from the wall
    // clock, and the content below is picked per index, so a stable order is
    // what keeps two runs on two machines identical.
    orderBy: { mentee: { email: 'asc' } },
  });
  const relationOf = (localPart) => demoRelations.find((relation) => relation.mentee.email === `${localPart}@${DEMO_DOMAIN}`);

  // Recruitment (#1419). These rows need the org backfill above and belong
  // only to the internship tenant. Stable demo IDs / natural unique keys and
  // empty updates preserve decisions a visitor made between seed runs.
  const recruitmentRelation = (localPart) => {
    const relation = demoRelations.find((r) => r.orgId === defaultOrg.id && r.mentee.email === `${localPart}@${DEMO_DOMAIN}`);
    if (!relation) throw new Error(`Missing internship demo relation: ${localPart}`);
    return relation;
  };
  const deniz = recruitmentRelation('mentee.deniz');
  const hakan = recruitmentRelation('mentee.hakan');
  const kaan = recruitmentRelation('mentee.kaan');
  const daysAgo = (days) => new Date(Date.now() - days * DAY_MS);

  const source = await prisma.source.upsert({
    where: { orgId_name: { orgId: defaultOrg.id, name: 'Demo University Careers' } },
    update: {},
    create: { orgId: defaultOrg.id, name: 'Demo University Careers', contactEmail: `source.careers@${DEMO_DOMAIN}` },
  });
  await upsertUser({
    email: `source.careers@${DEMO_DOMAIN}`, fullName: 'Careers Demo (Source)', role: 'SOURCE',
    extra: { orgId: defaultOrg.id, sourceId: source.id, emailVerified: true },
  });
  // SOURCE is an account observing a Source institution; candidates share the
  // institution's id, not the SOURCE user's id. Preserve any later reassignment.
  await prisma.user.updateMany({
    where: { id: { in: [deniz.menteeId, recruitmentRelation('mentee.firat').menteeId] }, orgId: defaultOrg.id, sourceId: null },
    data: { sourceId: source.id },
  });

  // The FILLED requisition and its counted ACCEPTED offer must commit together.
  await prisma.$transaction(async (tx) => {
    const requisitionSpecs = [
      { key: 'frontend', company: companies[0], title: 'Frontend Developer (demo)', openings: 2, skills: ['React', 'TypeScript'] },
      { key: 'backend', company: companies[0], title: 'Backend Developer (demo)', openings: 1, skills: ['C#', '.NET'] },
      { key: 'frontend-filled', company: companies[0], title: 'Frontend Developer — filled (demo)', openings: 1, skills: ['TypeScript', 'Next.js'], filled: true },
      { key: 'data', company: companies[1], title: 'Data Engineer (demo)', openings: 1, skills: ['Python', 'SQL'] },
    ];
    const requisitions = new Map();
    for (const spec of requisitionSpecs) {
      const row = await tx.requisition.upsert({
        where: { id: `demo-requisition-${spec.key}` },
        update: {},
        create: {
          id: `demo-requisition-${spec.key}`, orgId: defaultOrg.id, companyId: spec.company.id,
          title: spec.title, description: 'Synthetic demo hiring opportunity.',
          status: spec.filled ? 'FILLED' : 'OPEN', openings: spec.openings,
          filled: spec.filled ? 1 : 0, requiredSkills: spec.skills,
          closedAt: spec.filled ? daysAgo(21) : null,
        },
      });
      requisitions.set(spec.key, row);
    }

    for (const spec of [
      { relation: deniz, key: 'frontend', status: 'PENDING' },
      { relation: kaan, key: 'frontend-filled', status: 'APPROVED' },
    ]) {
      const requisition = requisitions.get(spec.key);
      const menteeId = spec.relation.menteeId;
      // Plain-ESM equivalent of companyInterestScopeKey in
      // src/lib/companyInterests.ts (this seeder runs without a TS loader).
      const scopeKey = `requisition:${requisition.id}:${menteeId}`;
      await tx.companyInterest.upsert({
        where: { scopeKey }, update: {},
        create: { companyId: requisition.companyId, menteeId, requisitionId: requisition.id, scopeKey, status: 'SHORTLISTED' },
      });
      const approved = spec.status === 'APPROVED';
      await tx.interviewRequest.upsert({
        where: { id: `demo-interview-request-${spec.key}` }, update: {},
        create: {
          id: `demo-interview-request-${spec.key}`, orgId: defaultOrg.id,
          companyId: requisition.companyId, requisitionId: requisition.id, menteeId,
          status: spec.status, note: 'Synthetic demo interview request.',
          createdAt: daysAgo(approved ? 32 : 1),
          // Current API shape: an array of ISO timestamps, not slot objects.
          proposedSlots: [daysAgo(approved ? 30 : -7).toISOString()],
          // Mirrors interviewActiveKey; the decision route clears it on approval.
          activeKey: approved ? null : `${requisition.id}:${menteeId}`,
          decidedAt: approved ? daysAgo(31) : null,
          decidedById: approved ? demoAdmin.id : null,
        },
      });
    }

    for (const spec of [
      { relation: hakan, key: 'backend', status: 'SENT' },
      { relation: kaan, key: 'frontend-filled', status: 'ACCEPTED' },
    ]) {
      const requisition = requisitions.get(spec.key);
      const accepted = spec.status === 'ACCEPTED';
      await tx.offer.upsert({
        where: { id: `demo-offer-${spec.key}` }, update: {},
        create: {
          id: `demo-offer-${spec.key}`, orgId: defaultOrg.id, relationId: spec.relation.id,
          companyId: requisition.companyId, requisitionId: requisition.id,
          position: requisition.title, status: spec.status, createdById: demoAdmin.id,
          createdAt: daysAgo(accepted ? 25 : 3), sentAt: daysAgo(accepted ? 24 : 2),
          decidedAt: accepted ? daysAgo(21) : null,
          decidedById: accepted ? spec.relation.menteeId : null,
          // Same meaning as applyAcceptedOffer: this acceptance took one seat.
          requisitionCountedAt: accepted ? requisition.closedAt : null,
        },
      });
    }

    // A completed historical round for the hired candidate. Every assigned
    // interviewer submitted independently, so calibration is legitimately open.
    // Null templateId uses the built-in mentee rubric, as in the panel API.
    const panel = await tx.interviewPanel.upsert({
      where: { id: 'demo-interview-panel-frontend' }, update: {},
      create: {
        id: 'demo-interview-panel-frontend', orgId: defaultOrg.id, subjectId: kaan.menteeId,
        title: 'Frontend interview (demo)', createdById: demoAdmin.id,
        createdAt: daysAgo(31), scheduledAt: daysAgo(30),
      },
    });
    for (const [index, mentor] of mentors.slice(0, 2).entries()) {
      await tx.interviewPanelMember.upsert({
        where: { panelId_userId: { panelId: panel.id, userId: mentor.id } }, update: {},
        create: { panelId: panel.id, userId: mentor.id },
      });
      await tx.evaluation.upsert({
        where: { id: `demo-interview-evaluation-${index + 1}` }, update: {},
        create: {
          id: `demo-interview-evaluation-${index + 1}`, panelId: panel.id,
          subjectId: kaan.menteeId, authorId: mentor.id, type: 'INTERVIEW',
          scores: { technical: 4 - index, communication: 4, reliability: 5 - index, growth: 4 },
          comment: 'Independent synthetic demo interview scorecard.',
          createdAt: daysAgo(30), submittedAt: daysAgo(29),
        },
      });
    }
  });
  console.log('recruitment demo: requisitions, shortlist, requests, offers, panel and source in place');

  // Weekly reports (#2062, #1917) — one per owed week of every internship, with
  // a deliberate mix so the compliance listing (/api/admin/weekly-reports) is
  // never a wall of 100%: most weeks approved on time, one relation with a
  // missing week, one with a late hand-in, the last owed week awaiting review
  // or sent back, and this week still a draft for whoever is interning now.
  //
  // "Owed week" is the rule of src/lib/weeklyReportCompliance.ts, mirrored
  // here: full UTC weeks inside the internship window (read from the stage
  // history seeded above) that have already ended. Monday-anchored, so the
  // unique key makes a re-run a no-op.
  const reportingRelations = demoRelations.filter((relation) => REPORTING_STAGES.includes(relation.pipelineStatus));
  const moves = await prisma.statusChange.findMany({
    where: { relationId: { in: reportingRelations.map((relation) => relation.id) }, OR: [{ toStatus: INTERNSHIP_STAGE }, { fromStatus: INTERNSHIP_STAGE }] },
    orderBy: { createdAt: 'asc' },
    select: { relationId: true, fromStatus: true, toStatus: true, createdAt: true },
  });
  const thisMonday = utcMonday(0);
  let reportsCreated = 0;
  for (let index = 0; index < reportingRelations.length; index++) {
    const relation = reportingRelations[index];
    const topic = REPORT_TOPICS[index % REPORT_TOPICS.length];
    const own = moves.filter((move) => move.relationId === relation.id);
    const entry = own.find((move) => move.toStatus === INTERNSHIP_STAGE);
    const exit = own.filter((move) => move.fromStatus === INTERNSHIP_STAGE).at(-1);
    const owed = [];
    if (entry) {
      const entryWeek = new Date(entry.createdAt);
      entryWeek.setUTCHours(0, 0, 0, 0);
      const monday = new Date(entryWeek.getTime() - ((entryWeek.getUTCDay() + 6) % 7) * DAY_MS);
      let week = monday.getTime() === entry.createdAt.getTime() ? monday : new Date(monday.getTime() + 7 * DAY_MS);
      const limit = Math.min(Date.now(), exit ? exit.createdAt.getTime() : Infinity);
      while (week.getTime() + 7 * DAY_MS - 1 < limit) {
        owed.push(week);
        week = new Date(week.getTime() + 7 * DAY_MS);
      }
    } else {
      // Seeded before the internship stage had history (a re-run on an old
      // database): the two recent weeks it always had.
      owed.push(utcMonday(-2), utcMonday(-1));
    }

    const weeks = owed.map((weekStart, k) => {
      const last = k === owed.length - 1;
      // Every other relation skips its second week entirely.
      if (index % 2 === 0 && k === 1 && owed.length > 2) return null;
      if (last && relation.pipelineStatus === INTERNSHIP_STAGE) {
        return index % 2 === 0
          ? { weekStart, summary: `Built ${topic}, wrote its first tests and sat in on a code review. (demo)`, hoursSpent: 32, blockers: 'Not sure yet how to test the e-mail path. (demo)', status: 'SUBMITTED', mentorComment: null, reviewed: false, submitDay: 4 }
          : { weekStart, summary: `Finished ${topic} and started on the filters. (demo)`, hoursSpent: 30, blockers: null, status: 'CHANGES_REQUESTED', mentorComment: 'Add what you took away from the code review and I will sign this off. (demo)', reviewed: true, submitDay: 4 };
      }
      return {
        weekStart,
        summary: `Week ${k + 1}: paired with my mentor on ${topic} and opened a pull request. (demo)`,
        hoursSpent: 34 + (k % 3),
        blockers: null,
        status: 'APPROVED',
        mentorComment: k === 0 ? 'Solid first week — keep the pull request descriptions this detailed. (demo)' : null,
        reviewed: true,
        // One relation in three hands one week in on the Wednesday AFTER it.
        submitDay: index % 3 === 1 && k === 2 ? 9 : 4,
      };
    }).filter(Boolean);
    if (relation.pipelineStatus === INTERNSHIP_STAGE) {
      weeks.push({ weekStart: thisMonday, summary: `Notes so far: wrapping up ${topic}, then the print view. (demo)`, hoursSpent: 8, blockers: null, status: 'DRAFT', mentorComment: null, reviewed: false, submitDay: null });
    }

    for (const week of weeks) {
      const existing = await prisma.weeklyReport.findUnique({
        where: { relationId_weekStart: { relationId: relation.id, weekStart: week.weekStart } },
        select: { id: true },
      });
      if (existing) continue;
      // Clamped to now: a hand-in or a review is never dated in the future.
      const at = (days) => new Date(Math.min(week.weekStart.getTime() + days * DAY_MS, Date.now()));
      await prisma.weeklyReport.create({
        data: {
          orgId: relation.orgId ?? defaultOrg.id,
          relationId: relation.id,
          weekStart: week.weekStart,
          summary: week.summary,
          hoursSpent: week.hoursSpent,
          blockers: week.blockers,
          status: week.status,
          submittedAt: week.submitDay === null ? null : at(week.submitDay),
          mentorComment: week.mentorComment,
          reviewedById: week.reviewed ? relation.mentorId : null,
          // The Tuesday after the hand-in's week.
          reviewedAt: week.reviewed ? at(Math.max(8, (week.submitDay ?? 0) + 1)) : null,
        },
      });
      reportsCreated++;
    }
  }
  console.log(`weekly reports: ${reportsCreated} created across ${reportingRelations.length} internships`);

  // The shared to-do pool: the wording of a handed-out to-do is read from the
  // template every time it is displayed, so the pool has to exist before the
  // to-dos that reference it.
  const templateIdByKey = new Map();
  for (const template of SHARED_TASK_TEMPLATES) {
    // Dedupe on `title` exactly as prisma/seed-goal-templates.mjs does: MySQL
    // does not enforce @@unique([projectId, title]) across NULL projectIds.
    let row = await prisma.projectTaskTemplate.findFirst({
      where: { projectId: null, title: template.translations.tr },
      select: { id: true },
    });
    if (!row) {
      row = await prisma.projectTaskTemplate.create({
        data: { projectId: null, title: template.translations.tr, translations: template.translations },
        select: { id: true },
      });
    }
    templateIdByKey.set(template.key, row.id);
  }

  // To-dos (/todos). One row shape covers three cases and all three are here:
  // a project goal nobody has taken, a to-do a mentor handed over, and a line
  // somebody wrote for themselves. Two come from the shared pool (`templateId`
  // set), which is what makes them render in the reader's own language.
  // The project-scoped ones sit on Gizem's relation because that is the only
  // relation the demo project is attached to (`projectId: i === 3` above).
  const todoSpecs = [
    { mentee: 'mentee.gizem', projectId: project.id, order: 3, done: false, author: 'mentor', title: 'Write the sprint demo script (demo)' },
    { mentee: 'mentee.gizem', projectId: project.id, order: 4, done: true, author: 'mentor', templateKey: 'run-locally' },
    { mentee: null, projectId: project.id, order: 5, done: false, author: 'mentor', title: 'Polish the analytics dashboard — anyone can take this (demo)' },
    { mentee: 'mentee.hakan', projectId: null, order: 0, done: false, author: 'mentor', templateKey: 'weekly-note' },
    { mentee: 'mentee.firat', projectId: null, order: 0, done: false, author: 'self', title: 'Ask about the internship paperwork (demo)' },
    { mentee: 'mentee.firat', projectId: null, order: 1, done: true, author: 'mentor', templateKey: 'find-a-bug' },
  ];
  let todosCreated = 0;
  for (const spec of todoSpecs) {
    // An unassigned project goal (`mentee: null`) belongs to the project, not
    // to a person, so it needs no relation to hang off.
    const relation = spec.mentee ? relationOf(spec.mentee) : null;
    if (spec.mentee && !relation) continue;
    const templateId = spec.templateKey ? templateIdByKey.get(spec.templateKey) ?? null : null;
    // The snapshot title the app would store: resolved once from the assignee's
    // own language, which for a demo mentee (no preferredLanguage) is the
    // default locale — English (src/lib/goalTemplates.ts).
    const title = spec.templateKey
      ? SHARED_TASK_TEMPLATES.find((template) => template.key === spec.templateKey).translations.en
      : spec.title;
    const assigneeId = relation ? relation.menteeId : null;
    const existing = await prisma.projectTask.findFirst({
      where: { projectId: spec.projectId, title, assigneeId },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.projectTask.create({
      data: {
        projectId: spec.projectId,
        title,
        templateId,
        assigneeId,
        // Who wrote it, so "your mentor gave you this" and "you wrote this
        // yourself" stay distinguishable. An unassigned project goal has no
        // relation, so it is credited to the project's owner.
        createdById: spec.author === 'self' ? assigneeId : (relation?.mentorId ?? mentors[0].id),
        done: spec.done,
        doneAt: spec.done ? new Date(Date.now() - 3 * DAY_MS) : null,
        order: spec.order,
      },
    });
    todosCreated++;
  }
  console.log(`to-dos: ${todosCreated} created (${todoSpecs.filter((spec) => spec.templateKey).length} from the shared pool)`);

  // Mentor questions — the answered/unanswered split is the whole point of the
  // model, so one relation carries both.
  const questionSpecs = [
    {
      mentee: 'mentee.gizem',
      question: 'How much detail should the blockers section of the weekly report have? (demo)',
      answer: 'Enough that I can help without a follow-up question — one or two sentences per blocker. (demo)',
    },
    {
      mentee: 'mentee.gizem',
      question: 'Could we go through my pull request together before the sprint demo? (demo)',
      answer: null,
    },
    {
      mentee: 'mentee.firat',
      question: 'Which documents do I need to hand in before the internship starts? (demo)',
      answer: 'The internship agreement and the insurance form — both are listed on your documents page. (demo)',
    },
  ];
  let questionsCreated = 0;
  for (const spec of questionSpecs) {
    const relation = relationOf(spec.mentee);
    if (!relation) continue;
    const existing = await prisma.mentorQuestion.findFirst({
      where: { relationId: relation.id, question: spec.question },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.mentorQuestion.create({
      data: {
        relationId: relation.id,
        askedById: relation.menteeId,
        question: spec.question,
        answer: spec.answer,
        answeredAt: spec.answer ? new Date(Date.now() - 2 * DAY_MS) : null,
      },
    });
    questionsCreated++;
  }
  console.log(`mentor questions: ${questionsCreated} created (${questionSpecs.filter((spec) => spec.answer).length} answered)`);

  // Document requirements + the documents that fulfil some of them. Completion
  // is never stored on the requirement: it is derived from the documents that
  // carry its id, so leaving two requirements unfulfilled is what makes the
  // "still owed" half of the screen visible. `update: {}` on the upsert keeps
  // whatever an admin changed on the demo.
  const requirementIdByKey = new Map();
  for (const requirement of DOCUMENT_REQUIREMENTS) {
    const row = await prisma.documentRequirement.upsert({
      where: { orgId_key: { orgId: defaultOrg.id, key: requirement.key } },
      update: {},
      create: {
        orgId: defaultOrg.id,
        key: requirement.key,
        labels: requirement.labels,
        appliesToStage: requirement.appliesToStage,
        appliesToRole: 'MENTEE',
        mandatory: true,
        order: requirement.order,
      },
      select: { id: true },
    });
    requirementIdByKey.set(requirement.key, row.id);
  }

  const documentSpecs = [
    {
      mentee: 'mentee.gizem',
      requirementKey: 'demo-internship-agreement',
      type: 'CONTRACT',
      title: 'Internship agreement (demo)',
      filename: 'internship-agreement-demo.pdf',
      uploader: 'self',
    },
    {
      mentee: 'mentee.hakan',
      requirementKey: 'demo-internship-agreement',
      type: 'CONTRACT',
      title: 'Internship agreement (demo)',
      filename: 'internship-agreement-demo.pdf',
      // Handed in on paper and scanned by the mentor — the other upload path.
      uploader: 'mentor',
    },
    {
      mentee: 'mentee.hakan',
      requirementKey: 'demo-final-report',
      type: 'OTHER',
      title: 'Final internship report (demo)',
      filename: 'final-internship-report-demo.pdf',
      uploader: 'self',
    },
  ];
  let documentsCreated = 0;
  for (const spec of documentSpecs) {
    const relation = relationOf(spec.mentee);
    const requirementId = requirementIdByKey.get(spec.requirementKey);
    if (!relation || !requirementId) continue;
    const existing = await prisma.document.findFirst({
      where: { ownerId: relation.menteeId, requirementId },
      select: { id: true },
    });
    if (existing) continue;
    const bytes = demoPdf([
      spec.title,
      'Synthetic demo document - contains no real personal data.',
      `Demo CRM / ${spec.filename}`,
    ]);
    await prisma.document.create({
      data: {
        ownerId: relation.menteeId,
        uploaderId: spec.uploader === 'self' ? relation.menteeId : relation.mentorId,
        requirementId,
        type: spec.type,
        title: spec.title,
        filename: spec.filename,
        contentType: 'application/pdf',
        size: bytes.length,
        data: bytes,
      },
    });
    documentsCreated++;
  }
  console.log(
    `document requirements: ${DOCUMENT_REQUIREMENTS.length} in place, ${documentsCreated} document(s) created ` +
    '(the insurance form and the university letter stay unfulfilled on purpose)'
  );

  // ---------------------------------------------------------------------------
  // Programme economics (#1892): the cost lines and the placement value behind
  // /admin/analytics/roi. Without these the ROI screen — one of the screens
  // this product is differentiated on — demos as an empty state on every topic
  // environment, which is exactly the failure the fidelity gate (#2063) exists
  // to catch.
  //
  // MONEY IS IN MINOR UNITS (see src/lib/roi.ts): 120_000 is EUR 1,200.00.
  // Deliberately placed after the org backfill above — ProgramCost.orgId and
  // Placement.orgId are REQUIRED columns.
  // ---------------------------------------------------------------------------

  // Six months of a small programme, in the shape a coordinator would actually
  // file it: a platform subscription, one part-time coordinator, mentor time
  // that IS invoiced, and two events. Amounts are round and modest on purpose —
  // a demo that shows a EUR 400k programme reads as a mock-up.
  const COST_PERIOD = { start: new Date(Date.UTC(2026, 0, 1)), end: new Date(Date.UTC(2026, 5, 30)) };
  const PROGRAM_COSTS = [
    { category: 'PLATFORM', label: 'InternCRM subscription (H1)', amountMinor: 120_000 },
    { category: 'STAFF', label: 'Programme coordinator (40%, H1)', amountMinor: 1_800_000 },
    { category: 'MENTOR_TIME', label: 'Invoiced mentor hours (H1)', amountMinor: 540_000 },
    { category: 'EVENT', label: 'Kick-off and demo day', amountMinor: 240_000 },
  ];
  let costsCreated = 0;
  for (const cost of PROGRAM_COSTS) {
    const existing = await prisma.programCost.findFirst({
      where: { orgId: defaultOrg.id, label: cost.label },
      select: { id: true },
    });
    if (existing) continue;
    await prisma.programCost.create({
      data: {
        orgId: defaultOrg.id,
        cohortId: cohort.id,
        category: cost.category,
        label: cost.label,
        amountMinor: cost.amountMinor,
        currency: 'EUR',
        periodStart: COST_PERIOD.start,
        periodEnd: COST_PERIOD.end,
      },
    });
    costsCreated++;
  }

  // The value side. ONLY relations that actually reached a hired stage get a
  // placement — the demo must not teach the wrong definition of the word, and
  // #1504 makes "what counts as a placement" one shared rule. #1765 owns
  // stamping these from the pipeline; here they are written directly, which is
  // why the seed only ever creates the ones the stages already justify.
  const PLACED_STAGES = ['HIRED_660', 'EMPLOYED_700'];
  let placementsCreated = 0;
  for (const relation of demoRelations.filter((r) => PLACED_STAGES.includes(r.pipelineStatus))) {
    const existing = await prisma.placement.findFirst({ where: { relationId: relation.id }, select: { id: true } });
    if (existing) continue;
    const related = await prisma.mentorshipRelation.findUnique({
      where: { id: relation.id },
      select: { companyId: true, startDate: true },
    });
    await prisma.placement.create({
      data: {
        orgId: relation.orgId ?? defaultOrg.id,
        relationId: relation.id,
        menteeId: relation.menteeId,
        companyId: related?.companyId ?? null,
        placedAt: new Date(Date.now() - 21 * DAY_MS),
        // A junior first-year salary, entered by hand. Offers carry structured
        // compensation since #1851, but nothing in the tree derives a Placement
        // from an offer yet, so the seed says MANUAL rather than pretending.
        valueMinor: 4_200_000,
        valueCurrency: 'EUR',
        valueSource: 'MANUAL',
        feeMinor: 89_000,
        feeCurrency: 'EUR',
        note: 'Synthetic demo placement.',
      },
    });
    placementsCreated++;
  }
  console.log(`programme economics: ${costsCreated} cost line(s), ${placementsCreated} placement(s) created`);

  // The surfaces that shipped after this file was last widened (#2061): group
  // sessions, stage automations, nudges, the billing usage history and hiring
  // applications. Rules are seeded DISABLED, so a topic environment never
  // mails anybody because it was seeded. See prisma/seed-demo-features.mjs.
  const featureCounts = await seedInternshipFeatures({
    prisma,
    orgId: defaultOrg.id,
    adminId: demoAdmin.id,
    mentorIds: mentors.map((m) => m.id),
    relations: demoRelations.filter((r) => r.orgId === defaultOrg.id),
    cohortId: cohort.id,
  });
  console.log(`newer surfaces: ${JSON.stringify(featureCounts)}`);
  const dailyCounts = await seedDailyLife({
    prisma,
    orgId: defaultOrg.id,
    adminId: demoAdmin.id,
    relations: demoRelations.filter((r) => r.orgId === defaultOrg.id),
    relationOf,
  });
  console.log(`meetings, messages, announcements: ${JSON.stringify(dailyCounts)}`);
  const ownPageCounts = await seedOwnPages({
    prisma,
    orgId: defaultOrg.id,
    adminId: demoAdmin.id,
    mentorIds: mentors.map((m) => m.id),
    relationOf,
  });
  await seedInquiries({
    prisma, orgId: defaultOrg.id, adminId: demoAdmin.id, domain: DEMO_DOMAIN, key: 'internship',
    rows: [
      { company: 'Northwind Demo Logistics', contact: 'Jonas Demo', openRoles: 'Two backend interns (Java)', message: 'We would like to take two interns from April. What does the process look like for a company? (demo)' },
      { company: 'Fabrikam Demo Studio', contact: 'Elif Demo', openRoles: 'Frontend intern', message: 'Can we meet candidates before we decide? (demo)', note: 'Called back, first meeting next week. (demo)' },
      { company: 'Tailspin Demo Health', contact: 'Marta Demo', message: 'Do you also cover data roles? (demo)', note: 'Hiring paused, asked us to come back in summer. (demo)' },
    ],
  });
  console.log(`mentor directory, goals, newsletter, tags, support: ${JSON.stringify(ownPageCounts)}`);

  // ---------------------------------------------------------------------------
  // The SECOND tenant: the MARKETING vertical (#2443, story #2398). Everything
  // above is one INTERNSHIP organization; the shipped marketing funnel preset
  // had nothing behind it at all, so nobody could look at the marketing product.
  //
  // Placed HERE, and the position is load-bearing three times over:
  //   · AFTER the org backfill, which assigns the default org to every row whose
  //     orgId is still NULL. The marketing rows all carry an explicit orgId, but
  //     creating them earlier would make that true only for as long as nobody
  //     forgets a column;
  //   · AFTER everything that hangs off `demoRelations` — "every relation whose
  //     mentee is a demo account" — because the internship half staples weekly
  //     reports, goals, evaluations, placements and document requirements onto
  //     that list. Marketing leads live in the same @demo.example.com namespace,
  //     so seeding them earlier would write an internship oversight story onto
  //     funnel records of a vertical that carries neither the `evaluations` nor
  //     the `placements` capability;
  //   · BEFORE the contributor-terms pass below, which enumerates every demo
  //     user. Seeding after it would leave this tenant's thirty-four accounts
  //     without an acceptance row until the NEXT run — idempotent, but only
  //     converging on the second pass, which is not what a fresh topic
  //     environment gets.
  // ---------------------------------------------------------------------------
  const marketing = await seedMarketingDemo({
    prisma,
    // Hashed once and shared: bcrypt at cost 10 is ~80 ms, and this tenant alone
    // opens thirty-four accounts.
    passwordHash: await bcrypt.hash(PASSWORD, 10),
    domain: DEMO_DOMAIN,
  });
  // The marketing tenant reaches two of the operator AI tasks — the analytics
  // narrative on /admin/analytics and the survey summary — neither of which
  // sits behind the `mentorship` capability, so it needs the pack as well.
  await grantAiPack(marketing.orgId, 'marketing');

  const marketingAdmin = await prisma.user.findFirst({ where: { email: `admin.marketing@${DEMO_DOMAIN}`, orgId: marketing.orgId }, select: { id: true } });
  await seedInquiries({
    prisma, orgId: marketing.orgId, adminId: marketingAdmin?.id ?? null, domain: DEMO_DOMAIN, key: 'marketing',
    rows: [
      { company: 'Lakeside Demo Outdoor', contact: 'Petra Demo', message: 'We sell on two marketplaces and lose track of our leads. Could you show us the product? (demo)' },
      { company: 'Brightline Demo Toys', contact: 'Oskar Demo', message: 'How do we bring in our customer list from a spreadsheet? (demo)', note: 'Demo call agreed for Thursday. (demo)' },
      { company: 'Oakwood Demo Interiors', contact: 'Selin Demo', message: 'What does it cost for a team of five? (demo)', note: 'Chose to wait until next quarter. (demo)' },
    ],
  });

  // The affiliate programme is MARKETING-only (verticals.ts), so it hangs off
  // this tenant and never off the internship one.
  const affiliateCounts = await seedAffiliateDemo({ prisma, orgId: marketing.orgId, domain: DEMO_DOMAIN });
  console.log(`affiliate programme: ${JSON.stringify(affiliateCounts)}`);

  // Contributor terms (#1025, #1026). The demo set portrays projects that have
  // been running for a while, and someone who has been on a project for months
  // has long since accepted its terms — so the realistic demo state is accepted,
  // not a legal wall on the first click. Idempotent: only ever adds what is
  // missing, and does nothing at all when no terms are configured.
  const demoTerms = await prisma.contributorTerms.findFirst({
    where: { key: 'default' },
    orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    select: { version: true },
  });
  if (demoTerms) {
    const demoUsers = await prisma.user.findMany({
      where: { email: { endsWith: `@${DEMO_DOMAIN}` } },
      select: { id: true },
    });
    const demoMembers = await prisma.projectMember.findMany({
      where: { userId: { in: demoUsers.map((u) => u.id) } },
      select: { userId: true, projectId: true },
    });
    const wanted = [
      ...demoUsers.map((u) => ({ userId: u.id, projectId: null })),
      ...demoMembers.map((m) => ({ userId: m.userId, projectId: m.projectId })),
    ];
    let accepted = 0;
    for (const w of wanted) {
      const exists = await prisma.contributorTermsAcceptance.findFirst({
        where: { userId: w.userId, termsKey: 'default', version: demoTerms.version, projectId: w.projectId },
        select: { id: true },
      });
      if (exists) continue;
      await prisma.contributorTermsAcceptance.create({
        data: { userId: w.userId, termsKey: 'default', version: demoTerms.version, projectId: w.projectId },
      });
      accepted++;
    }
    console.log(`recorded ${accepted} demo contributor-terms acceptances`);
  }

  console.log(`\nDemo seed complete. All demo accounts share the password: ${PASSWORD}`);
  console.log(`Demo accounts use the @${DEMO_DOMAIN} domain — no real PII involved.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
