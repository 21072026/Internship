import { requestExpiresAt } from '@/lib/requestExpiryRule';
import { NextResponse, after } from 'next/server';
import { enforceRateLimit } from '@/lib/rateLimit';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { createUser } from '@/lib/userCreate';
import { createPasswordResetToken } from '@/lib/passwordReset';
import { sendPasswordResetEmail } from '@/services/emailService';
import { notify } from '@/lib/notify';
import { dictionaryFor, emailDictionary } from '@/i18n/emailDictionary';
import { defaultLocale, isLocale, locales, type Locale } from '@/i18n/config';
import { interpolate } from '@/lib/interpolate';
import { mailHtml } from '@/lib/mailText';
import { notifyEvent } from '@/lib/notifications/router';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { emit } from '@/lib/events/emit';
import { checkActiveRelationLimit } from '@/lib/planGate';
import { notifyAdminsHeldByPlan } from '@/lib/planGateNotify';
import { getMentorAvailability } from '@/lib/mentorAvailability';
import { selfSelectedCount } from '@/lib/selfMatchSeats';
import { findPossibleDuplicates } from '@/lib/duplicateDetection';
import { APPLY_NO_LOGIN_PASSWORD } from '@/lib/menteeAccount';
import { capSkills } from '@/lib/skills';
import { syncUserSkills } from '@/lib/skillsResolve';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { requireCapability } from '@/lib/capabilityGate';
import { isEligible } from '@/lib/eligibility';
import { checkPublicAnswers, publicAnswersSchema, writeStagedAnswers } from '@/lib/forms/publicAnswers';
import { logger } from '@/lib/logger';
import { looksAutomated } from '@/lib/formTiming';
import { TEXT_LIMITS } from '@/lib/textLimits';

// The binding capacity rule (#1188): the link is CLOSED when the mentor said
// "not right now" (acceptingMentees=false), or when a set mentorCapacity is
// reached counting active relations PLUS pending applications — otherwise ten
// pending applications against one free seat would all look acceptable. A null
// capacity keeps today's unlimited behavior (existing mentors stay unbroken).
async function mentorApplyState(mentorId: string) {
  const mentor = await prisma.user.findFirst({
    where: { id: mentorId, role: { in: ['MENTOR', 'ADMIN'] }, isActive: true },
  });
  if (!mentor) return null;
  // The host gate on /apply (apply/layout.tsx) says nothing about whose link it
  // is: a sales rep's id on interncrm.com would file a mentee request into an
  // org without mentorship and notify the rep about it. Such a link is unknown.
  if (await requireCapability(mentor.orgId, 'mentorship')) return null;
  const [active, pending, selfSelected] = await Promise.all([
    prisma.mentorshipRelation.count({ where: { mentorId: mentor.id, status: 'ACTIVE' } }),
    prisma.mentorshipRequest.count({ where: { preferredMentorId: mentor.id, status: 'PENDING' } }),
    selfSelectedCount(mentor.id),
  ]);
  // An applicant picking this mentor by link is a self-selection (#1808): the
  // mentor's selfMatchLimit closes the link even while capacity has room.
  const availability = getMentorAvailability({
    mentorCapacity: mentor.mentorCapacity,
    activeMenteeCount: active + pending,
    acceptingMentees: mentor.acceptingMentees,
    selfMatchLimit: mentor.selfMatchLimit,
    selfSelectedCount: selfSelected,
    context: 'self_select',
  });
  return { mentor, accepting: availability.status === 'available', reason: availability.status };
}

// GET ?mentorId= — public: validate the link, return the mentor's name so the
// application page can greet the applicant, and say up front whether the link
// is open — a full mentor's link opens an explanation, never an empty form.
export async function GET(request: Request) {
  const mentorId = new URL(request.url).searchParams.get('mentorId') || '';
  const state = await mentorApplyState(mentorId);
  if (!state) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ mentorName: state.mentor.fullName, accepting: state.accepting });
}

const schema = z.object({
  mentorId: z.string().min(1),
  fullName: z.string().trim().min(1).max(TEXT_LIMITS.userFullName),
  email: z.email(),
  phone: z.string().max(TEXT_LIMITS.userPhone).optional(),
  city: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  university: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  department: z.string().trim().max(TEXT_LIMITS.profileShortText).optional(),
  // A list from the current form, a comma-joined string from an older cached
  // bundle or a hand-rolled POST. Both are split by `capSkills` (#2314).
  skills: z.union([z.string(), z.array(z.string())]).optional(),
  // Answers to the org's REGISTRATION questions for mentees (#1803).
  formAnswers: publicAnswersSchema,
  // The language the applicant was reading; absent from an older page.
  locale: z.enum(locales).optional(),
  // Anti-spam, the same pair as every public form (@/lib/formTiming).
  website: z.string().max(500).optional(),
  elapsedMs: z.number().optional(),
});

// POST — public application: creates a mentee linked to the mentor, emails the
// applicant a "set your password" link, and notifies the mentor.
export async function POST(request: Request) {
  const limited = enforceRateLimit(request, 'apply', { limit: 15, windowMs: 10 * 60 * 1000 });
  if (limited) return limited;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }
  const { mentorId, fullName, email, phone, city, university, department, skills, locale, website } = parsed.data;

  // Before anything is looked up: a submission here opens an account, mails the
  // typed address and rings the mentor, so a bot must reach none of it.
  if (looksAutomated({ honeypot: website, elapsedMs: parsed.data.elapsedMs })) return NextResponse.json({ ok: true });

  const state = await mentorApplyState(mentorId);
  if (!state) return NextResponse.json({ error: 'Invalid application link' }, { status: 404 });
  const mentor = state.mentor;

  // The gate is binding (#1188): a full or paused mentor's link refuses new
  // applications with a clear reason — no silent failure (#679 lesson).
  if (!state.accepting) {
    return NextResponse.json(
      { error: 'This mentor is not taking new applications right now', code: state.reason === 'at_capacity' || state.reason === 'self_match_full' ? 'mentor_full' : 'mentor_not_accepting' },
      { status: 409 }
    );
  }

  // "Already exists" is asked in the world of the account being CREATED (#2590):
  // the applicant becomes a MENTEE in the org of the mentor whose link this is
  // (`mentor.orgId`, the very value the create below stamps — the default org,
  // i.e. the INTERNSHIP world, for every mentor of the internship product). So an
  // address that holds only a marketing account is not a duplicate here: it gets
  // its own, independent internship account. Asking `findUnique({ email })` as
  // before would refuse that person for an account that lives in a different
  // product. The 409 keeps its wording; it says nothing about the other world.
  if (await emailTakenInOrgWorld(email, mentor.orgId)) {
    return NextResponse.json({ error: 'An account with this email already exists', code: 'email_taken' }, { status: 409 });
  }

  // Plan gate (#547): an accepted application will create an active relation in
  // the mentor's tenant. Checked here too (before an account is created) so an
  // over-limit org doesn't pile up applications nobody can accept; enforced
  // authoritatively again at accept time by the shared decision service.
  //
  // FREE CORE (#1745): the person hitting this wall is an applicant, so the
  // answer is capacity-shaped — no plan name, no price, no limit, no upgrade
  // call. The commercial half goes to the org's admins as a notification.
  // e2e/upgrade-prompt.spec.ts fails if a plan name or a price ever reaches
  // this response body.
  // Programme eligibility (#1945), judged on what the applicant typed, BEFORE
  // an account exists: in RULES mode an application nobody's rule admits is
  // refused, not filed. The applicant is told it is not open to them — never
  // which rule, which is the organisation's business.
  const eligibility = await isEligible({ orgId: mentor.orgId, profile: { city: city || null, department: department || null, university: university || null } });
  if (!eligibility.ok) {
    return NextResponse.json(
      { error: 'This programme is not open to your profile', code: 'not_eligible' },
      { status: 403 },
    );
  }

  // The org's own questions (#1803), checked with the shared validator BEFORE
  // the account exists — a refused answer leaves nothing behind.
  const answers = await checkPublicAnswers(mentor.orgId, 'MENTEE', parsed.data.formAnswers);
  if (!answers.ok) {
    return NextResponse.json({ error: 'invalid_answers', code: 'invalid_answers', errors: answers.errors }, { status: 400 });
  }

  const gate = await checkActiveRelationLimit(mentor.orgId);
  if (!gate.allowed) {
    await notifyAdminsHeldByPlan(mentor.orgId, 'plan_limit.application_held', gate.limit);
    return NextResponse.json(
      { error: 'This programme is not taking new applications right now', code: 'program_full' },
      { status: 409 },
    );
  }

  const mentee = await createUser(prisma, {
    data: {
      email,
      password: APPLY_NO_LOGIN_PASSWORD,
      role: 'MENTEE',
      fullName,
      orgId: mentor.orgId,
      emailVerified: false,
      phone: phone || null,
      city: city || null,
      university: university || null,
      department: department || null,
      preferredLanguage: locale ?? null,
      // The lossy variant on purpose: a public application must not be
      // refused over a skills field, so an over-long entry is shortened
      // rather than rejected.
      skills: capSkills(skills),
    },
  }, { source: 'apply' });
  // Dual-write the canonical twin of the skill list (#1818).
  await syncUserSkills(mentee.id, mentee.orgId, Array.isArray(mentee.skills) ? (mentee.skills as string[]) : []);
  // The account exists now: the answers checked above go straight onto it.
  await writeStagedAnswers(mentee.id, answers.staged);

  // The application is now a PENDING request the mentor accepts or declines
  // (#1188) — it used to create the ACTIVE relation on the spot, which is
  // exactly the "unbounded commitment" mentors feared. Accepting/rejecting
  // goes through the shared decision service (notification + e-mail to the
  // applicant either way).
  await prisma.mentorshipRequest.create({
    data: { menteeId: mentee.id, preferredMentorId: mentor.id, expiresAt: requestExpiresAt(new Date()) },
  });
  await notify(mentor.id, 'application.received', { name: fullName }, '/mentor/applications');
  await emit('application.created', { mentorId: mentor.id, menteeName: fullName, email }, { orgId: mentor.orgId ?? null, actor: null });

  // Duplicate post-check (#841): fire-and-forget — the application itself is
  // already accepted, admins just get a heads-up to review /admin/duplicates.
  // Never surfaced in the public response.
  void (async () => {
    const matches = await findPossibleDuplicates({
      orgId: mentor.orgId,
      excludeId: mentee.id,
      fullName,
      email,
      phone,
      university,
    });
    if (matches.length === 0) return;
    // The mentor's org's admins only (#2542): the applicant lands in that org.
    const adminIds = await tenantAdminIds(mentee.orgId ?? mentor.orgId);
    await Promise.all(adminIds.map((id) => notify(id, 'duplicate.suspected', { name: fullName }, '/admin/duplicates')));
  })().catch((e) => logger.error('Duplicate post-check failed', { error: e }));

  // Let the applicant set a password so they can sign in to the portal.
  const token = await createPasswordResetToken(mentee.id, 'SET_INITIAL');
  // Both mails leave after the response, so a slow relay is nothing the applicant waits for.
  after(async () => {
    try {
      // #1720: written in the language the applicant applied in, else in the
      // MENTOR's, whose link they used (a page opened before a deploy sends none).
      await sendPasswordResetEmail({
        to: mentee.email,
        token,
        fullName: mentee.fullName,
        purpose: 'SET_INITIAL',
        orgId: mentee.orgId,
        locale: locale ?? mentor.preferredLanguage,
      });
    } catch (e) {
      logger.error('Applicant set-password email failed', { error: e });
    }
    // Notify the mentor by mail — through the router (#1711), which applies their
    // e-mail opt-out (#668: this send used to ignore notificationPrefs entirely),
    // the channel matrix and quiet hours, and records a ledger row. The MENTOR is
    // the recipient: the applicant is the subject of the mail, and keying it to
    // them would let a stranger's public form switch off a mentor's mail. The bell
    // row is the notify() above, with its own /mentor/applications link.
    const mentorLocale: Locale = isLocale(mentor.preferredLanguage ?? undefined) ? (mentor.preferredLanguage as Locale) : defaultLocale;
    const M = (await emailDictionary(mentorLocale, mentor.orgId).catch(() => dictionaryFor(mentorLocale, null))).mentorshipMail.application;
    await notifyEvent(mentor.id, 'application.received', { name: fullName }, {
      channels: ['email'],
      dedupeKey: `application-received:${mentee.id}:${mentor.id}`,
      email: {
        subject: interpolate(M.subject, { name: fullName }),
        html: `<div style="font-family: Arial, sans-serif;"><p>${mailHtml(M.body, { name: fullName, email })}</p></div>`,
        category: 'mentorship-request',
      },
    });
  });

  return NextResponse.json({ ok: true });
}
