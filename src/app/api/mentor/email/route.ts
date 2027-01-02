import { NextResponse } from 'next/server';
import { requireRoleOrPermission } from '@/lib/authz';
import { z } from 'zod';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere } from '@/lib/tenantFilter';
import { requireCapability } from '@/lib/capabilityGate';
import { MAX_PLAN_LEAD_MS, MIN_PLAN_LEAD_MS, planEmail } from '@/lib/plannedEmail';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { logActivity } from '@/lib/activity';
import { mailPair, pairsToMail } from '@/lib/mentorEmail';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { normalizeEmailVariants, canonicalEmail } from '@/lib/localizedEmail';

const schema = z.object({
  relationIds: z.array(z.string().min(1)).min(1),
  // subject/body stay for the single-language path (API clients, older callers).
  // Since #1165 the composer may instead send `translations` — one complete
  // subject+body per language — and each mentee is sent the one they read.
  subject: z.string().max(TEXT_LIMITS.mentorEmailSubject).optional(),
  body: z.string().max(TEXT_LIMITS.mentorEmailBody).optional(),
  translations: z
    .record(z.string(), z.object({ subject: z.string(), body: z.string() }))
    .optional(),
  // "Send later": when the mail goes out. Without it, now.
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
});

// POST — a mentor (or admin) emails one or more of their mentees. Each send is
// logged as an InteractionLog(Email) on the relation.
export async function POST(request: Request) {
  const gate = await requireRoleOrPermission(['MENTOR'], 'mail.write', { request });
  if ('error' in gate) return gate.error;
  const { session, admin } = gate;
  // Mailing mentees about their mentorship is a mentorship-module write: a
  // vertical without the module (MARKETING) has no relations of this kind to
  // write to, and the composer is not in its nav either.
  const capGate = await requireCapability(session.user.orgId, 'mentorship');
  if (capGate) return capGate;

  return await withTenantScope(session, async () => {
    const parsed = schema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { relationIds } = parsed.data;
    const variants = normalizeEmailVariants(parsed.data.translations);
    // The canonical version is what a recipient falls back to when their own
    // language was not written — and what a single-language send uses outright.
    const canonical = canonicalEmail(variants, { subject: parsed.data.subject, body: parsed.data.body });
    if (!canonical) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'mail_text_required', details: { formErrors: ['subject and body required'] } },
        { status: 400 }
      );
    }

    // A mentor may only email their own mentees; admins any mentee OF THEIR
    // TENANT. The relation ids come from the client, and with
    // MT_ENFORCE_ISOLATION off the middleware scopes nothing, so an admin could
    // mail another tenant's mentees by id (#2542 follow-up). A foreign id is
    // silently dropped, exactly like an id that does not exist.
    const relations = await pairsToMail(
      admin
        ? { id: { in: relationIds } }
        : { id: { in: relationIds }, mentorId: session.user.id },
      await tenantWhere(session),
    );
    if (parsed.data.scheduledAt) {
      const when = new Date(parsed.data.scheduledAt);
      const lead = when.getTime() - Date.now();
      if (lead < MIN_PLAN_LEAD_MS || lead > MAX_PLAN_LEAD_MS) {
        return NextResponse.json({ error: 'Choose a time in the coming year', code: 'plan_time' }, { status: 400 });
      }
      const pairs = relations.map((rel) => ({ id: rel.id, status: rel.status }));
      if (pairs.length === 0) return NextResponse.json({ error: 'Nobody to write to', code: 'no_recipients' }, { status: 404 });
      const { id } = await planEmail({
        orgId: resolveOrgId(session) ?? (await defaultOrgId()),
        senderId: session.user.id, pairs, canonical, variants, scheduledAt: when,
      });
      await logActivity({
        action: 'mentor_email.planned', actorId: session.user.id, actorEmail: session.user.email ?? null,
        targetType: 'plannedEmail', targetId: id, detail: `${canonical.subject.slice(0, 120)} · ${pairs.length} · ${when.toISOString()}`, request,
      });
      return NextResponse.json({ planned: id, recipients: pairs.length, scheduledAt: when.toISOString() }, { status: 201 });
    }

    let sent = 0;
    for (const rel of relations) {
      await mailPair(rel, { variants, canonical, sender: session.user });
      sent++;
    }

    return NextResponse.json({ sent });
  });
}
