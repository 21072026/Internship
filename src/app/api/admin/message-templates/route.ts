import { logAdminChange } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { resolveOrgId } from '@/lib/orgScope';
import { defaultOrgId } from '@/lib/defaultOrg';
import {
  MAX_TEMPLATE_BODY,
  MAX_TEMPLATE_SUBJECT,
  MESSAGE_TEMPLATE_CHANNELS,
  canonicalMessageText,
  normalizeMessageTranslations,
  normalizeTemplateSubjects,
  serializeMessageTemplate,
  templateChannel,
} from '@/lib/messageTemplates';
import { locales } from '@/i18n/config';
import { normalizeMachineList } from '@/lib/machineTranslation';
import { requirePermission } from '@/lib/authz';

// Management for the org-wide canned-response pool (#1871).
//
// The mirror of /api/admin/goal-templates, for messaging: list / add / edit /
// retire, in all three languages. Org-wide templates (`ownerId: null`) are
// offered to every writer in the tenant through /api/message-templates; a
// personal template belongs to its owner and is not managed from here.
//
// Retiring archives rather than deletes — see the DELETE handler.
//
// "Org-wide" is literal (cross-world isolation): every reader and writer here
// is narrowed to the caller's tenant by hand, because the Prisma middleware is
// dormant while MT_ENFORCE_ISOLATION is off — the model's registration alone
// left one pool shared by INTERNSHIP and MARKETING. A new row is stamped with
// the caller's org; a legacy NULL row is the default org's.

const localeText = z.string().trim().max(MAX_TEMPLATE_BODY).optional();
const translationsSchema = z.object({ en: localeText, tr: localeText, de: localeText });

// The locales a machine filled and nobody has reviewed yet (#2055).
const machineSchema = z.array(z.enum(locales)).max(locales.length).optional();
// An e-mail template (#3908) also carries a subject per locale; the channel is
// fixed at creation (an edit never moves a text between the two pickers).
const subjectText = z.string().trim().max(MAX_TEMPLATE_SUBJECT).optional();
const subjectsSchema = z.object({ en: subjectText, tr: subjectText, de: subjectText }).optional();
const createSchema = z.object({
  translations: translationsSchema,
  machineTranslated: machineSchema,
  channel: z.enum(MESSAGE_TEMPLATE_CHANNELS).optional(),
  subjects: subjectsSchema,
});
const updateSchema = z.object({ id: z.string().min(1), translations: translationsSchema, machineTranslated: machineSchema, subjects: subjectsSchema });
const deleteSchema = z.object({ id: z.string().min(1) });

const rowSelect = {
  id: true,
  title: true,
  translations: true,
  machineTranslated: true,
  useCount: true,
  ownerId: true,
  channel: true,
  subjects: true,
} as const;

// The admin screen also needs which locales are still machine-translated (#2055);
// the composer's picker (serializeMessageTemplate's other callers) does not.
function serialize(row: Parameters<typeof serializeMessageTemplate>[0] & { machineTranslated: unknown }) {
  const dto = serializeMessageTemplate(row);
  return { ...dto, machineTranslated: normalizeMachineList(row.machineTranslated, normalizeMessageTranslations(row.translations)) };
}


// GET — the org-wide pool of one channel (`?channel=email`, default the composer's), most-used first.
export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const templates = await prisma.messageTemplate.findMany({
      where: withinTenant(
        { ownerId: null, archivedAt: null, channel: templateChannel(new URL(request.url).searchParams.get('channel')) },
        await tenantWhere(session),
      ),
      orderBy: [{ useCount: 'desc' }, { createdAt: 'asc' }],
      select: rowSelect,
    });
    return NextResponse.json({ templates: templates.map(serialize) });
  });
}

// POST — add an org-wide canned response. At least one language must be filled.
export async function POST(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const translations = normalizeMessageTranslations(parsed.data.translations);
    const title = canonicalMessageText(translations);
    if (!title) return NextResponse.json({ error: 'Write the reply in at least one language', code: 'text_required' }, { status: 400 });
    const channel = templateChannel(parsed.data.channel);
    const subjects = channel === 'email' ? normalizeTemplateSubjects(parsed.data.subjects) : {};

    // Dedupe by hand: `title` is a Text column with no unique index (see the
    // schema comment), and a nullable ownerId would defeat one in MySQL anyway.
    const tenant = await tenantWhere(session);
    const existing = await prisma.messageTemplate.findFirst({
      where: withinTenant({ ownerId: null, title, channel }, tenant),
      select: { id: true, archivedAt: true },
    });
    if (existing?.archivedAt) {
      // Adding back a retired wording revives the original row, so its useCount
      // — the only record of how much the program leans on that reply — survives.
      const revived = await prisma.messageTemplate.update({
        where: { id: existing.id },
        data: {
          archivedAt: null,
          translations,
          subjects: channel === 'email' ? subjects : undefined,
          machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations),
        },
        select: rowSelect,
      });
      await logAdminChange(session, request, 'message_template.create', { type: 'MessageTemplate', id: revived.id }, revived.title);
      return NextResponse.json({ template: serialize(revived) }, { status: 201 });
    }
    if (existing) return NextResponse.json({ error: 'That reply is already in the pool', code: 'already_in_list' }, { status: 409 });

    const template = await prisma.messageTemplate.create({
      data: {
        ownerId: null,
        orgId: resolveOrgId(session) ?? (await defaultOrgId()),
        title,
        translations,
        channel,
        ...(channel === 'email' ? { subjects } : {}),
        machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations),
        createdById: session.user.id,
      },
      select: rowSelect,
    });
    await logAdminChange(session, request, 'message_template.create', { type: 'MessageTemplate', id: template.id }, template.title);
    return NextResponse.json({ template: serialize(template) }, { status: 201 });
  });
}

// PATCH — rewrite an org-wide canned response in any/all languages.
export async function PATCH(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const parsed = updateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const tenant = await tenantWhere(session);
    // Another tenant's template answers like a missing one.
    const target = await prisma.messageTemplate.findFirst({
      where: withinTenant({ id: parsed.data.id, ownerId: null, archivedAt: null }, tenant),
      select: { id: true, channel: true },
    });
    if (!target) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    const channel = templateChannel(target.channel);

    const translations = normalizeMessageTranslations(parsed.data.translations);
    const title = canonicalMessageText(translations);
    if (!title) return NextResponse.json({ error: 'Write the reply in at least one language', code: 'text_required' }, { status: 400 });

    const clash = await prisma.messageTemplate.findFirst({
      where: withinTenant({ ownerId: null, title, channel, id: { not: target.id } }, tenant),
      select: { id: true },
    });
    if (clash) return NextResponse.json({ error: 'That reply is already in the pool', code: 'already_in_list' }, { status: 409 });

    const template = await prisma.messageTemplate.update({
      where: { id: target.id },
      data: {
        title,
        translations,
        ...(channel === 'email' && parsed.data.subjects !== undefined ? { subjects: normalizeTemplateSubjects(parsed.data.subjects) } : {}),
        machineTranslated: normalizeMachineList(parsed.data.machineTranslated, translations),
      },
      select: rowSelect,
    });
    await logAdminChange(session, request, 'message_template.update', { type: 'MessageTemplate', id: template.id }, template.title);
    return NextResponse.json({ template: serialize(template) });
  });
}

// DELETE — retire an org-wide canned response. Archived, never removed: the row
// carries `useCount`, which is the only record of which wording a program
// actually relies on, and adding the same text back revives this row instead of
// starting a second one from zero. Messages already sent from it are unaffected
// either way — inserting a template copies its text into the composer.
export async function DELETE(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;

  return await withTenantScope(session, async () => {
    const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

    const archived = await prisma.messageTemplate.updateMany({
      where: withinTenant({ id: parsed.data.id, ownerId: null, archivedAt: null }, await tenantWhere(session)),
      data: { archivedAt: new Date() },
    });
    if (archived.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    await logAdminChange(session, request, 'message_template.archive', { type: 'MessageTemplate', id: parsed.data.id });
    return NextResponse.json({ ok: true });
  });
}
