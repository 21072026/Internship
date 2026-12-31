import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { locales } from '@/i18n/config';
import { normalizeMachineList } from '@/lib/machineTranslation';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { requireCapability } from '@/lib/capabilityGate';
import { canonicalTitle, normalizeTranslations, readTranslations } from '@/lib/goalTemplates';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import { requirePermission } from '@/lib/authz';

// The shared goal-template pool (#51 follow-up).
//
// Every project's pool is "its own templates + the shared ones", and the shared
// half is what a mentor reaches for on day one. It used to be writable only by
// the seeder, so a wording nobody liked was stuck. This is its management
// surface: list / add / edit / delete, in all three languages.
//
// Shared templates are `projectId: null`. A project's own templates are managed
// by whoever leads that project, through
// /api/projects/[id]/task-templates — not here.
//
// "Shared" means shared within ONE tenant (cross-world isolation): each org has
// its own pool, keyed by `orgId`, and never sees — let alone rewords — another
// org's. A legacy NULL row is the default org's (src/lib/tenantFilter.ts).

// ProjectTaskTemplate.title is VARCHAR(191): a wider cap here was a P2000 in
// the driver, and neither handler catches, so it reached the admin as a 500
// with an empty body (#1433).
const localeText = z.string().trim().max(TEXT_LIMITS.todoTitle).optional();
const translationsSchema = z.object({ en: localeText, tr: localeText, de: localeText });

// The locales a machine filled and nobody has reviewed yet (#2055).
const machineSchema = z.array(z.enum(locales)).max(locales.length).optional();
const createSchema = z.object({ translations: translationsSchema, machineTranslated: machineSchema });
const updateSchema = z.object({ id: z.string().min(1), translations: translationsSchema, machineTranslated: machineSchema });
const deleteSchema = z.object({ id: z.string().min(1) });


function serialize(t: { id: string; title: string; translations: unknown; machineTranslated?: unknown; useCount: number }) {
  const translations = readTranslations(t.translations);
  return { id: t.id, title: t.title, translations, machineTranslated: normalizeMachineList(t.machineTranslated, translations), useCount: t.useCount };
}

// GET — the shared pool, most-used first.
export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  // Internship-only surface: closed for an org without mentorship (#2647).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  return await withTenantScope(session, async () => {
    const templates = await prisma.projectTaskTemplate.findMany({
      where: withinTenant({ projectId: null, archivedAt: null }, await tenantWhere(session)),
      orderBy: [{ useCount: 'desc' }, { createdAt: 'asc' }],
      select: { id: true, title: true, translations: true, machineTranslated: true, useCount: true },
    });
    return NextResponse.json({ templates: templates.map(serialize) });
  });
}

// POST — add a shared template. At least one language must be filled in.
export async function POST(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  // Internship-only surface: closed for an org without mentorship (#2647).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  return await withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const translations = normalizeTranslations(parsed.data.translations);
    const title = canonicalTitle(translations);
    if (!title) return NextResponse.json({ error: 'Write the goal in at least one language', code: 'text_required' }, { status: 400 });

    // MySQL does not enforce @@unique([projectId, title]) across NULL
    // projectIds, so the same wording twice has to be caught by hand.
    const tenant = await tenantWhere(session);
    const existing = await prisma.projectTaskTemplate.findFirst({
      where: withinTenant({ projectId: null, title }, tenant),
      select: { id: true, archivedAt: true },
    });
    if (existing?.archivedAt) {
      // Adding back a wording that was retired revives the original row, so the
      // to-dos handed out from it stay attached to it.
      const revived = await prisma.projectTaskTemplate.update({
        where: { id: existing.id },
        data: { archivedAt: null, translations, machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations) },
        select: { id: true, title: true, translations: true, machineTranslated: true, useCount: true },
      });
      await logAdminChange(session, request, 'goal_template.create', { type: 'ProjectTaskTemplate', id: revived.id }, revived.title);
      return NextResponse.json({ template: serialize(revived) }, { status: 201 });
    }
    if (existing) return NextResponse.json({ error: 'That goal is already in the pool', code: 'already_in_list' }, { status: 409 });

    const template = await prisma.projectTaskTemplate.create({
      data: {
        projectId: null,
        orgId: resolveOrgId(session) ?? (await defaultOrgId()),
        title,
        translations,
        machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations),
        createdById: session.user.id,
      },
      select: { id: true, title: true, translations: true, machineTranslated: true, useCount: true },
    });
    await logAdminChange(session, request, 'goal_template.create', { type: 'ProjectTaskTemplate', id: template.id }, template.title);
    return NextResponse.json({ template: serialize(template) }, { status: 201 });
  });
}

// PATCH — rewrite a shared template in any/all languages.
export async function PATCH(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  // Internship-only surface: closed for an org without mentorship (#2647).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  return await withTenantScope(session, async () => {
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const tenant = await tenantWhere(session);
    // Another tenant's template answers like a missing one.
    const target = await prisma.projectTaskTemplate.findFirst({
      where: withinTenant({ id: parsed.data.id, projectId: null, archivedAt: null }, tenant),
      select: { id: true },
    });
    if (!target) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const translations = normalizeTranslations(parsed.data.translations);
    const title = canonicalTitle(translations);
    if (!title) return NextResponse.json({ error: 'Write the goal in at least one language', code: 'text_required' }, { status: 400 });

    const clash = await prisma.projectTaskTemplate.findFirst({
      where: withinTenant({ projectId: null, title, id: { not: target.id } }, tenant),
      select: { id: true },
    });
    if (clash) return NextResponse.json({ error: 'That goal is already in the pool', code: 'already_in_list' }, { status: 409 });

    const template = await prisma.projectTaskTemplate.update({
      where: { id: target.id },
      data: { title, translations, machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations) },
      select: { id: true, title: true, translations: true, machineTranslated: true, useCount: true },
    });
    await logAdminChange(session, request, 'goal_template.update', { type: 'ProjectTaskTemplate', id: template.id }, template.title);
    return NextResponse.json({ template: serialize(template) });
  });
}

// DELETE — retire a shared template. The row is archived rather than removed
// (#1113): a to-do handed out from the pool references this row and reads its
// wording from it, in each person's language. Deleting is therefore "stop
// offering this", not "take it back from everyone who has it" — those to-dos stay
// exactly as they are, and keep following any future rewording.
export async function DELETE(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  // Internship-only surface: closed for an org without mentorship (#2647).
  const capabilityRefusal = await requireCapability(session.user.orgId, 'mentorship');
  if (capabilityRefusal) return capabilityRefusal;
  return await withTenantScope(session, async () => {
    const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const archived = await prisma.projectTaskTemplate.updateMany({
      where: withinTenant({ id: parsed.data.id, projectId: null, archivedAt: null }, await tenantWhere(session)),
      data: { archivedAt: new Date() },
    });
    if (archived.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await logAdminChange(session, request, 'goal_template.archive', { type: 'ProjectTaskTemplate', id: parsed.data.id });
    return NextResponse.json({ ok: true });
  });
}
