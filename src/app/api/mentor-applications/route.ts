import { capRows, readListLimit } from '@/lib/listLimit';
import { matchesSearch } from '@/lib/searchText';
import { NextResponse } from 'next/server';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { resolveSettingRaw } from '@/lib/settingsResolver';
import { parseRequired } from '@/lib/mentorScreeningRule';
import { z } from 'zod';
import { locales } from '@/i18n/config';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { enforceFormFlood, enforceRateLimit, rateLimit } from '@/lib/rateLimit';
import { notify } from '@/lib/notify';
import { withTenantScope } from '@/lib/orgContext';
import { mentorProgramme } from '@/lib/joinLink';
import { requestHostHeader } from '@/lib/publicHostOrg';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { tenantAdminIds } from '@/lib/tenantAdmins';
import { requireCapability } from '@/lib/capabilityGate';
import { requirePermission } from '@/lib/authz';
import { httpUrl } from '@/lib/httpUrl';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { capSkills } from '@/lib/skills';
import { emailTakenInOrgWorld } from '@/lib/userWorld';
import { sendMentorApplicationReceivedEmail } from '@/services/emailService';
import { resolveRequestVertical } from '@/i18n/server';
import { verticalHasCapability } from '@/lib/verticals';
import type { Prisma } from '@prisma/client';
import { checkPublicAnswers, publicAnswersSchema } from '@/lib/forms/publicAnswers';
import { logger } from '@/lib/logger';
import { looksAutomated } from '@/lib/formTiming';

// Public "become a mentor" applications (#904): anyone can apply without an
// account; an admin reviews the queue (#905/#933). Deliberately does NOT
// create a User — that only happens once an admin approves.

const PAGE_SIZE = 50;
const STATUSES = ['PENDING', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'] as const;

const applySchema = z.object({
  fullName: z.string().trim().min(1).max(191),
  email: z.email(),
  phone: z.string().max(191).optional(),
  // A list from the current form, a comma-joined string from an older bundle
  // — `capSkills` splits either (@/lib/skills, #2314).
  expertise: z.union([z.string(), z.array(z.string())]).optional(),
  experience: z.string().max(TEXT_LIMITS.mentorApplicationExperience).optional(),
  motivation: z.string().max(TEXT_LIMITS.mentorApplicationMotivation).optional(),
  capacity: z.number().int().min(1).optional(),
  linkedinUrl: httpUrl().max(TEXT_LIMITS.profileUrl).optional().or(z.literal('')),
  locale: z.enum(locales).optional(),
  // Anti-spam (mirrors the public-contact form, src/app/api/public-contact/[userId]/route.ts):
  // a hidden honeypot field bots fill in, and a client-stamped render time to
  // reject implausibly fast submits. Accept any value so a filled trap still
  // passes validation — a 400 here would tip bots off.
  website: z.string().max(500).optional(),
  // The link of one organization, /join/<slug>/mentor (docs/join-link.md).
  join: z.string().max(100).optional(),
  // Milliseconds the form was open; `renderedAt` is the same signal from an older page (@/lib/formTiming).
  elapsedMs: z.number().optional(),
  renderedAt: z.number().int().optional(),
  // Answers to the org's REGISTRATION questions for mentors (#1803), staged on the row.
  formAnswers: publicAnswersSchema,
});

// POST — public application to become a mentor (#904): open on purpose, no account
// needed, and no User exists until an admin approves (#905). The session is read only
// to recognise the applicant's own address, never as a condition.
export async function POST(request: Request) {
  const flooded = enforceFormFlood(request, 'mentor-application');
  if (flooded) return flooded;
  // The form's own gate (requireVerticalCapability on /apply-as-mentor), held
  // on the write too: a direct POST on a product without mentorship would file
  // an application in the internship world and tell its admins about it.
  if (!verticalHasCapability(await resolveRequestVertical(), 'mentorship')) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const parsed = applySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }
  // Whose programme: the organization of the link, else the default organization on
  // our hosts and the tenant on its own verified domain, whose admins then decide.
  const programme = await mentorProgramme(requestHostHeader(request.headers), parsed.data.join);
  if (!programme) return NextResponse.json({ error: 'Not found', code: 'link_closed' }, { status: 404 });
  const orgId = programme.id;
  const { fullName, phone, expertise, experience, motivation, capacity, linkedinUrl, locale, website } = parsed.data;
  // Normalize (trim + lowercase) so a casing/whitespace difference can't dodge
  // the duplicate-pending and existing-account checks below.
  const email = parsed.data.email.trim().toLowerCase();

  const limited = enforceRateLimit(request, 'mentor-application', { limit: 5, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;
  // Honeypot filled, or submitted implausibly fast (<3s) → silently accept so
  // bots get no signal, but nothing is created.
  if (looksAutomated({ ...parsed.data, honeypot: website })) return NextResponse.json({ ok: true });

  // Per-email limit in addition to the per-IP one above: an attacker rotating
  // IPs must not be able to hammer one address (mirrors the login brute-force
  // guard keyed by email in src/lib/auth.ts).
  const emailLimited = rateLimit(`mentor-application-email:${email}`, { limit: 5, windowMs: 60 * 60 * 1000 });
  if (!emailLimited.ok) {
    return NextResponse.json(
      { error: 'Too many requests. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(emailLimited.retryAfter) } }
    );
  }

  // Never reveal whether an account already exists for this email (no user
  // enumeration): silently accept without creating an application or a
  // notification, returning the exact same response as a real submission.
  //
  // "Has an account" is asked in the world this application belongs to (#2590).
  // Every programme is in the INTERNSHIP world (the same rule the approval in
  // [id]/route.ts reads the row back with), so an address that
  // holds only a MARKETING account is not "already registered" here: that person
  // can still apply, and approval creates their internship mentor account. An
  // address that has an INTERNSHIP account is silently accepted exactly as
  // before (same `{ ok: true }`, nothing created).
  if (await emailTakenInOrgWorld(email, orgId)) {
    // Their own address, from their own session: nothing to hide, and "received"
    // would have them wait for an answer that never comes.
    const session = await getServerSession(authOptions);
    if (session?.user?.email?.toLowerCase() === email) {
      return NextResponse.json({ error: 'You already have an account with this address', code: 'own_account' }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  }

  const pending = await prisma.mentorApplication.findFirst({
    // In this programme: one waiting somewhere else is neither in the way nor ours to mention.
    // Under review is still undecided: a second row would be decided twice.
    where: { email, status: { in: ['PENDING', 'UNDER_REVIEW'] }, orgId },
    select: { id: true },
  });
  if (pending) {
    return NextResponse.json({ error: 'You already have a pending application' }, { status: 409 });
  }

  // `orgId` is stamped by hand (#2542): the route is sessionless, so the dormant
  // tenant middleware binds nothing. The admin list below and the fan-out read
  // this same org.
  // The org's own questions (#1803): no account exists yet, so the checked
  // answers are staged on the application and carried over when one does.
  const answers = await checkPublicAnswers(orgId, 'MENTOR', parsed.data.formAnswers);
  if (!answers.ok) {
    return NextResponse.json({ error: 'invalid_answers', code: 'invalid_answers', errors: answers.errors }, { status: 400 });
  }
  const application = await prisma.mentorApplication.create({
    data: {
      orgId,
      fullName,
      email,
      phone: phone || null,
      // Capped rather than refused: an application is not the place to fail
      // over a skills field, and this list becomes `User.skills` on approval.
      expertise: capSkills(expertise),
      experience: experience || null,
      motivation: motivation || null,
      capacity: capacity ?? null,
      linkedinUrl: linkedinUrl || null,
      locale: locale || null,
      consentAt: new Date(),
      ...(answers.staged.length > 0 ? { formAnswers: answers.staged as Prisma.InputJsonValue } : {}),
    },
  });

  // That org's admins only (#2542) — the query used to have no org filter, so
  // a MARKETING tenant's admins were told about internship mentor applications
  // they could not (and must not) open.
  const adminIds = await tenantAdminIds(orgId);
  await Promise.all(
    adminIds.map((id) =>
      notify(id, 'mentor_application.new', { name: fullName }, `/admin/mentor-applications/${application.id}`)
    )
  );

  // Best-effort confirmation to the applicant. Not awaited: a slow or
  // misconfigured SMTP connection must not hold this public, unauthenticated
  // endpoint open — a delivery failure (or a delay) must not affect the
  // response at all, unlike the awaited-but-caught admin-invite email
  // (src/app/api/invite/route.ts), which trades responsiveness for reporting
  // send success back to an admin who is watching a spinner.
  void sendMentorApplicationReceivedEmail({ to: email, fullName, locale, orgId }).catch((e) => {
    logger.error('Mentor application received email failed', { error: e });
  });

  return NextResponse.json({ ok: true });
}

// GET — admin-only list of applications: one status, a search, the newest `limit`.
export async function GET(request: Request) {
  const gate = await requirePermission('user.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Mentor recruiting is a mentorship module (the nav tags it so): a vertical
  // without it gets the same refusal a direct URL would on a write.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;

  return await withTenantScope(session, async () => {
    const sp = new URL(request.url).searchParams;
    const statusParam = sp.get('status');
    const limit = readListLimit(request, PAGE_SIZE);

    const filter: Prisma.MentorApplicationWhereInput = {};
    if (statusParam && (STATUSES as readonly string[]).includes(statusParam)) {
      filter.status = statusParam as (typeof STATUSES)[number];
    }
    // The caller's own tenant, by hand (#2542): withTenantScope alone does
    // nothing while MT_ENFORCE_ISOLATION is off, and this list carries the
    // private `adminNote`. NULL-org rows are the default org's.
    const tenant = await tenantWhere(session);
    // The skills are a JSON list no column search reads, so the names are
    // matched here; what the search finds under the other statuses comes along.
    const search = sp.get('search')?.trim().slice(0, 200) ?? '';
    const found = search
      ? (await prisma.mentorApplication.findMany({
          where: withinTenant({}, tenant),
          select: { id: true, status: true, fullName: true, email: true, expertise: true },
        })).filter((a) => matchesSearch(search, [a.fullName, a.email, ...(Array.isArray(a.expertise) ? a.expertise.map(String) : [])]))
      : null;
    if (found) filter.id = { in: found.map((a) => a.id) };
    const elsewhere: Record<string, number> = {};
    for (const a of found ?? []) elsewhere[a.status] = (elsewhere[a.status] ?? 0) + 1;
    const where = withinTenant(filter, tenant);

    // Admin-only list: like the detail route, this returns every column, so
    // both `rejectReason` and the private `adminNote` (#1806) reach the review
    // UI and can be shown side by side without a second round trip.
    const [rows, total] = await Promise.all([
      prisma.mentorApplication.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      prisma.mentorApplication.count({ where }),
    ]);

    const { rows: items, hasMore } = capRows(rows, limit);

    // The screening policy (#1807) for the queue's "ready to decide" badge.
    const screeningRequired = parseRequired(await resolveSettingRaw('mentorScreeningRequired', { orgId: await settingsOrgOf(session) }));
    return NextResponse.json({ items, total, hasMore, elsewhere, screeningRequired });
  });
}
