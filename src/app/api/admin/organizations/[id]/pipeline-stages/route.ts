import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { isHexColor } from '@/lib/branding';
import { builtInStages, provisionStagePreset, resolvePipelineStages, replaceStages, stageUsage } from '@/lib/pipelineStages';
import { stageReferences } from '@/lib/stageReferences';
import { isSuperAdminFor, logCrossTenantDenial } from '@/lib/superAdmin';
import { resolveOrgId } from '@/lib/orgScope';
import { getLocale } from '@/i18n/server';
import { recordOrgWrite } from '@/lib/orgAudit';
import { isDefaultLabel, isPipelinePhase, removedStagesInUse } from '@/lib/pipeline';
import { isPermission } from '@/lib/authzRule';
import { onlyGatesChanged } from '@/lib/stageGateRule';
import { MAX_STAGE_DESCRIPTION_LENGTH, isCuratedStageDescription } from '@/lib/programTemplates';
import { requirePermission, type Permission } from '@/lib/authz';
import { baseSchema, contentVersion, editedMeanwhile } from '@/lib/contentVersion';

// Per-tenant pipeline-stage management (#747). Admin-only; premium-gated (custom
// stages require a paid plan). Phase A: label / order / color / on-path grouping
// over the canonical keys — an org with no rows uses the built-in defaults.
//
// DELIBERATELY NOT WRAPPED IN withTenantScope. `PipelineStage` is registered in
// TENANT_MODELS since #1559, and this is the one route that must be able to
// write another tenant's stages: a super admin manages any org (#1535), and the
// org is an explicit path parameter, not the caller's own. Binding the caller's
// tenant here would narrow every query below to the super admin's own org and
// break exactly that. The authorisation lives in orgSettingsGate() — a plain
// ADMIN is refused unless `id` is their own org — and every query names
// `orgId: id` itself, so nothing depends on the middleware either way.

async function orgSettingsGate(id: string, route: string, permission: Permission, request: Request) {
  const gate = await requirePermission(permission, { request });
  if ('error' in gate) return gate;
  const { session } = gate;
  // Same rule as the parent route (#1535): a super admin may manage any tenant
  // of its OWN WORLD (docs/worlds.md § Super admin), a plain ADMIN only their
  // own — and the refusal comes before the lookup, so it cannot confirm whether
  // a foreign org id exists.
  if (!(await isSuperAdminFor(session, id))) {
    const ownOrgId = resolveOrgId(session);
    if (!ownOrgId || ownOrgId !== id) {
      await logCrossTenantDenial(session, route, id);
      return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    }
  }
  const org = await prisma.organization.findUnique({ where: { id } });
  if (!org) return { error: NextResponse.json({ error: 'Organization not found' }, { status: 404 }) };
  return { org, session };
}

// GET — the org's resolved stages plus whether they are customized.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await orgSettingsGate(id, 'GET /api/admin/organizations/[id]/pipeline-stages', 'org.settings.read', _req);
  if ('error' in gate) return gate.error;

  // The editor prefills its inputs from this response, so it has to speak the
  // admin's language — a locale-less resolve handed them English labels to save
  // back verbatim, freezing English for the whole tenant (#2268).
  const stages = await resolvePipelineStages(id, await getLocale());
  // Records per stage key (#1635): the editor disables "remove" on a stage in
  // use and counts what a reset would strand. Only a hint — the PUT re-checks.
  const usage = await stageUsage(id);
  // What else names a stage by its key (#4845): it stops once the stage is gone,
  // so the editor says it before the save. Allowed on purpose, unlike `usage`.
  const references = await stageReferences(id);
  // The entry gates per stage key (#1589/#1590). An org on the built-in stages
  // has no rows and so no gates.
  const gateRows = await prisma.pipelineStage.findMany({
    where: { orgId: id },
    select: { key: true, gateCapability: true, gateDocuments: true, gateEvaluation: true, gateOffer: true },
  });
  const gates = Object.fromEntries(gateRows.map(({ key, ...g }) => [key, g]));
  // Rows alone do not make a set custom: a sales org is provisioned with its
  // vertical's stages as rows, and those are its built-in ones.
  const builtIn = builtInStages(gate.org.vertical, await getLocale());
  const custom =
    gateRows.length > 0 &&
    (!onlyGatesChanged(builtIn, stages, isDefaultLabel, isPipelinePhase, isCuratedStageDescription) ||
      gateRows.some((g) => g.gateCapability || g.gateDocuments || g.gateEvaluation || g.gateOffer));
  return NextResponse.json({ stages, custom, builtInKeys: builtIn.map((s) => s.key), plan: gate.org.plan, usage, references, gates, base: await storedVersion(id) });
}

const stageSchema = z.object({
  key: z.string().min(1).max(60).regex(/^[A-Za-z0-9_]+$/, 'Key must be alphanumeric/underscore'),
  label: z.string().trim().min(1).max(120),
  order: z.number().int().min(0).max(1000),
  isTerminal: z.boolean().optional(),
  isOffPath: z.boolean().optional(),
  color: z.string().optional().nullable(),
  // What the stage means (#3660), shown behind the board header's info icon.
  // Left out = keep the stored one; blank = the curated one (if any).
  description: z.string().max(MAX_STAGE_DESCRIPTION_LENGTH).optional().nullable(),
  // Board phase (#1637): one of PIPELINE_PHASES, or null/omitted for "derive
  // it" (canonical keys keep their built-in phase, others the custom group).
  // z.string() + the whitelist below, never z.enum (repo convention).
  phase: z.string().max(16).optional().nullable(),
  // Entry gates (#1589/#1590). Left out = keep what the stage already has
  // (replaceStages carries them over by key). The capability is a Permission
  // name checked below; '' or null clears it.
  gateCapability: z.string().max(64).optional().nullable(),
  gateDocuments: z.boolean().optional(),
  gateEvaluation: z.boolean().optional(),
  gateOffer: z.boolean().optional(),
});
const putSchema = z.object({ stages: z.array(stageSchema).min(1).max(50), base: baseSchema });

/** The rows as stored, gates included: the resolved list follows the reader's language. */
async function storedVersion(orgId: string): Promise<string> {
  const rows = await prisma.pipelineStage.findMany({ where: { orgId }, orderBy: [{ order: 'asc' }, { key: 'asc' }] });
  return contentVersion(rows.map(({ id: _id, ...row }) => row));
}

// PUT — replace the org's stage set. Premium-gated (not FREE) except for the
// entry gates, which any plan may save. Keys must be unique.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await orgSettingsGate(id, 'PUT /api/admin/organizations/[id]/pipeline-stages', 'org.settings.write', req);
  if ('error' in gate) return gate.error;
  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
  }
  const stages = parsed.data.stages;
  const refused = editedMeanwhile(parsed.data.base, await storedVersion(id));
  if (refused) return refused;

  // The plan gate covers the stage set's look and shape only (#1590): a FREE
  // tenant may save entry gates — a compliance control is never paywalled —
  // as long as every key, label, description, order, flag, colour and phase is unchanged.
  if (gate.org.plan === 'FREE') {
    const current = await resolvePipelineStages(id, await getLocale());
    if (!onlyGatesChanged(current, stages, isDefaultLabel, isPipelinePhase, isCuratedStageDescription)) {
      return NextResponse.json({ error: 'Custom pipeline stages require a paid plan', code: 'plan_required' }, { status: 403 });
    }
  }

  const keys = stages.map((s) => s.key);
  if (new Set(keys).size !== keys.length) {
    return NextResponse.json({ error: 'Stage keys must be unique', code: 'duplicate_keys' }, { status: 400 });
  }
  for (const s of stages) {
    if (s.color && s.color.trim() && !isHexColor(s.color)) {
      return NextResponse.json({ error: `Color for "${s.key}" must be a hex value like #2563eb`, code: 'invalid_color' }, { status: 400 });
    }
    if (s.gateCapability && s.gateCapability.trim() && !isPermission(s.gateCapability.trim())) {
      return NextResponse.json({ error: `Gate capability for "${s.key}" is not a known permission` }, { status: 400 });
    }
    if (s.phase != null && s.phase !== '' && !isPipelinePhase(s.phase)) {
      return NextResponse.json({ error: `Phase for "${s.key}" must be one of pre, internship, result` }, { status: 400 });
    }
  }

  // A stage records still sit on cannot be dropped (#1635): the relation's
  // stage is a free string, so a removed key would orphan every one of them —
  // no board column, no funnel row, no label. The editor disables the control;
  // this is the check, because a hidden button is not authorization.
  const current = (await resolvePipelineStages(id)).map((s) => s.key);
  const inUse = removedStagesInUse(current, keys, await stageUsage(id));
  if (Object.keys(inUse).length > 0) {
    return NextResponse.json(
      { error: `Stages still in use: ${Object.entries(inUse).map(([k, n]) => `${k} (${n})`).join(', ')}`, code: 'stage_in_use', inUse },
      { status: 409 }
    );
  }

  // Replace the whole set through the shared writer (#2353) so org provisioning
  // and this editor never drift in how a stage row is shaped (label
  // normalization, defaults). The authz + plan gate above is what differs.
  await replaceStages(id, stages);
  // Keys only: the labels are the tenant's own copy, not the audit's business.
  await recordOrgWrite({
    orgId: id,
    action: 'org.pipeline_stages_replaced',
    actorId: gate.session.user.id,
    actorEmail: gate.session.user.email ?? null,
    detail: `${stages.length} stage(s): ${keys.join(', ')}`.slice(0, 1000),
    request: req,
  });

  const resolved = await resolvePipelineStages(id, await getLocale());
  return NextResponse.json({ stages: resolved, custom: true });
}

// DELETE — reset to the stages this org's vertical starts with: a sales org gets
// its funnel back, never the internship stages its leads do not have. Dropping
// the rows first also drops the entry gates, which replaceStages would carry over.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await orgSettingsGate(id, 'DELETE /api/admin/organizations/[id]/pipeline-stages', 'org.settings.write', req);
  if ('error' in gate) return gate.error;

  const locale = await getLocale();
  const removed = await prisma.$transaction(async (tx) => {
    const dropped = await tx.pipelineStage.deleteMany({ where: { orgId: id } });
    await provisionStagePreset(id, gate.org.vertical, locale, tx);
    return dropped;
  });
  if (removed.count > 0) {
    await recordOrgWrite({
      orgId: id,
      action: 'org.pipeline_stages_reset',
      actorId: gate.session.user.id,
      actorEmail: gate.session.user.email ?? null,
      detail: `${removed.count} custom stage(s) removed`,
      request: req,
    });
  }
  return NextResponse.json({ stages: await resolvePipelineStages(id, locale), custom: false, base: await storedVersion(id) });
}
