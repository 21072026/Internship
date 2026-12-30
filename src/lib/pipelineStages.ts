// Per-tenant pipeline-stage resolution (#747, part of white-label #546).
// Server-only (reads the DB). The pure shape + defaults live in
// src/lib/pipeline.ts (client-safe); this module only adds the DB-backed
// resolver, so client components can share the type/defaults without Prisma.
//
// Behavior-preserving: an org with no PipelineStage rows falls back to the
// canonical stages, so single-tenant production is unchanged.

import { cache } from 'react';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import {
  isPipelinePhase,
  CANONICAL_OUTCOME_KEYS,
  defaultPipelineStages,
  isDefaultLabel,
  onPathKeys,
  stageLabel,
  startStageKey,
  outcomeStageKeysFrom,
  type OutcomeStageKeys,
  type ResolvedStage,
} from './pipeline';
import type { Locale } from '@/i18n/config';
import { orgWhere } from './tenantFilter';
import { defaultTemplateForVertical, isCuratedStageDescription, localizeResolvedStageLabels, templateStagePayload } from './programTemplates';

export { CANONICAL_OUTCOME_KEYS, defaultPipelineStages, isDefaultLabel, onPathKeys, outcomeStageKeysFrom, stageLabel, startStageKey, type OutcomeStageKeys, type ResolvedStage };

// The tenant's stage rows, read once per render: the shell's provider, the page
// and its helpers each resolve the stages (four times on /mentor). A pass-through
// outside a render, so a job or a route handler that just wrote a stage reads it
// back live.
const stageRows = cache((orgId: string) => prisma.pipelineStage.findMany({ where: { orgId }, orderBy: { order: 'asc' } }));

// Resolve the stages for a tenant: its custom rows if any, else the canonical
// defaults. Cheap single indexed query; falls back safely for a null org.
export async function resolvePipelineStages(
  orgId: string | null | undefined,
  locale: Locale = 'en',
): Promise<ResolvedStage[]> {
  if (orgId) {
    const rows = await stageRows(orgId);
    if (rows.length > 0) {
      // A row the tenant never renamed reads back in the CALLER'S locale, not
      // in whatever language the editor happened to persist (#2268).
      return localizeResolvedStageLabels(
        rows.map((r) => ({
          key: r.key,
          label: r.label,
          order: r.order,
          isTerminal: r.isTerminal,
          isOffPath: r.isOffPath,
          color: r.color,
          description: r.description,
          phase: r.phase,
        })),
        locale,
      );
    }
  }
  return defaultPipelineStages(locale);
}

// Resolve a tenant's CUSTOM stages, or null when it uses the built-in defaults.
// Fed to the client PipelineStagesProvider so default-stage labels can stay
// localized on the client while custom labels render as the tenant set them.
// Deliberately locale-free: the labels go out raw (a not-renamed one possibly
// blank) and the client hook localizes them in the viewer's own locale.
export async function resolveCustomStages(
  orgId: string | null | undefined,
): Promise<ResolvedStage[] | null> {
  if (!orgId) return null;
  const rows = await stageRows(orgId);
  if (rows.length === 0) return null;
  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    order: r.order,
    isTerminal: r.isTerminal,
    isOffPath: r.isOffPath,
    color: r.color,
    description: r.description,
    phase: r.phase,
  }));
}

// The stage a relation created RIGHT NOW in this tenant must start on (#1634).
//
// One helper for every create path so the four of them cannot drift: the admin
// assignment (POST /api/mentorship), the mentor's own "add a mentee" form, the
// mentorship-request approval and the invitation auto-link. Each one used to let
// the schema default apply, which put the relation on `APPLICATION_100` even in
// an org whose stage set does not contain that key.
//
// Seeders and the legacy CSV importer are deliberately NOT routed through this:
// they carry a real, intended stage per row (a spreadsheet's status column, a
// demo journey) and must keep writing it verbatim.
export async function resolveStartStage(
  orgId: string | null | undefined,
  locale: Locale = 'en',
): Promise<string> {
  return startStageKey(await resolvePipelineStages(orgId, locale));
}

/** Resolves an org's start stage; see `createStartStageResolver`. */
export type StartStageResolver = (orgId: string | null | undefined) => Promise<string>;

// The same lookup, memoized for a caller that asks about many relations at once
// — the daily dormancy sweep and the mentor onboarding checklist both walk a
// whole roster and would otherwise re-query per row.
//
// Deliberately per-call rather than module-level: an admin who edits the stage
// set must not be answered from a cache that outlives the request. There is one
// definition of "the first stage" in the codebase (`startStageKey`) and every
// reader goes through it or through this.
export function createStartStageResolver(locale: Locale = 'en'): StartStageResolver {
  const cache = new Map<string, string>();
  return async (orgId) => {
    const cacheKey = orgId ?? '';
    const hit = cache.get(cacheKey);
    if (hit !== undefined) return hit;
    const key = await resolveStartStage(orgId, locale);
    cache.set(cacheKey, key);
    return key;
  };
}

/**
 * How many relations of this org sit on each stage key (#1635), whatever their
 * status: a completed pairing on a removed key loses its stage label in every
 * report too. The default org also owns the org-less rows (`orgWhere`).
 */
export async function stageUsage(orgId: string): Promise<Record<string, number>> {
  const rows = await prisma.mentorshipRelation.groupBy({
    by: ['pipelineStatus'],
    where: await orgWhere(orgId),
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((r) => [r.pipelineStatus, r._count._all]));
}

// ── Writing a stage set ──────────────────────────────────────────────────────

// The ONE function that replaces an org's PipelineStage rows (#2353). Both the
// admin editor (PUT /api/admin/organizations/[id]/pipeline-stages) and org
// provisioning go through it, so the "single writer" rule the editor route
// documented still holds — the difference between them is the authz/plan check
// each does BEFORE calling this, not a second copy of the write.
//
// Label normalization is preserved: a label that is still the built-in one for
// its key is stored blank ("use the localized built-in", #2268); only a typed
// label persists. For a marketing key (no built-in) that means the label lands
// verbatim, exactly as any other non-canonical template's does.
export interface StageWrite {
  key: string;
  label: string;
  order: number;
  isTerminal?: boolean;
  isOffPath?: boolean;
  color?: string | null;
  /**
   * What the stage means (#3660). Left out = keep what the stage with this key
   * already has (a template apply never wipes it); blank or a copy of the
   * curated description = "use the curated one", stored NULL.
   */
  description?: string | null;
  /** Board phase (#1637); anything outside PIPELINE_PHASES is stored as null ("derive it"). */
  phase?: string | null;
  /**
   * Entry gates (#1589). Left out = keep what the stage with this key already
   * has, so an editor that does not know about gates never wipes them.
   */
  gateCapability?: string | null;
  gateDocuments?: boolean;
  gateEvaluation?: boolean;
  gateOffer?: boolean;
}

// `client` runs both writes inside a caller's interactive transaction (tenant
// provisioning, #2065, creates the organization and its stages as one unit);
// without it the pair is its own batch transaction, as it always was.
export async function replaceStages(orgId: string, stages: StageWrite[], client?: Prisma.TransactionClient): Promise<void> {
  // The rows are deleted and recreated, so a gate the caller did not mention
  // is carried over by key from the row it replaces (#1589).
  const previous = new Map(
    (await (client ?? prisma).pipelineStage.findMany({
      where: { orgId },
      select: { key: true, description: true, gateCapability: true, gateDocuments: true, gateEvaluation: true, gateOffer: true },
    })).map((row) => [row.key, row]),
  );
  const data = stages.map((s) => ({
    orgId,
    key: s.key,
    label: isDefaultLabel(s.key, s.label) ? '' : s.label.trim(),
    order: s.order,
    isTerminal: s.isTerminal ?? false,
    isOffPath: s.isOffPath ?? false,
    color: s.color && s.color.trim() ? s.color.trim() : null,
    description:
      s.description !== undefined
        ? (isCuratedStageDescription(s.key, s.description) ? null : (s.description ?? '').trim())
        : (previous.get(s.key)?.description ?? null),
    phase: isPipelinePhase(s.phase) ? s.phase : null,
    gateCapability: s.gateCapability !== undefined ? (s.gateCapability?.trim() || null) : (previous.get(s.key)?.gateCapability ?? null),
    gateDocuments: s.gateDocuments ?? previous.get(s.key)?.gateDocuments ?? false,
    gateEvaluation: s.gateEvaluation ?? previous.get(s.key)?.gateEvaluation ?? false,
    gateOffer: s.gateOffer ?? previous.get(s.key)?.gateOffer ?? false,
  }));
  if (client) {
    await client.pipelineStage.deleteMany({ where: { orgId } });
    await client.pipelineStage.createMany({ data });
    return;
  }
  await prisma.$transaction([
    prisma.pipelineStage.deleteMany({ where: { orgId } }),
    prisma.pipelineStage.createMany({ data }),
  ]);
}

// Provision a new org's starting stage set from its vertical (#2353). Returns
// false when the vertical starts on the canonical set (INTERNSHIP) — the caller
// writes nothing and the resolve fallback serves the built-ins, exactly as
// before verticals existed. A MARKETING org gets the marketing funnel.
//
// This deliberately bypasses the editor route's FREE-plan gate: seeding a
// tenant at creation is provisioning by a super admin, not a tenant editing its
// own stages, and a new org is FREE by default (#547). The template is a
// pre-validated catalogue entry, so the validation the route does per request
// is already guaranteed here.
export async function provisionStagePreset(
  orgId: string,
  vertical: string,
  locale: Locale = 'en',
  client?: Prisma.TransactionClient,
): Promise<boolean> {
  const template = defaultTemplateForVertical(vertical);
  if (!template) return false;
  await replaceStages(orgId, templateStagePayload(template, locale).stages, client);
  return true;
}

/**
 * The stages an org of this vertical has without a change of its own: the
 * vertical's preset, else the canonical set. What "reset to defaults" means.
 */
export function builtInStages(vertical: string, locale: Locale = 'en'): ResolvedStage[] {
  const template = defaultTemplateForVertical(vertical);
  return template
    ? templateStagePayload(template, locale).stages.map((s) => ({ ...s, description: null, phase: null }))
    : defaultPipelineStages(locale);
}

// The outcome rule itself ("did this person finish?", #1882) is pure and lives
// in ./pipeline, so client components (the cohorts page, #1884) use the very
// same function; re-exported here for the server callers.
/** Resolve a tenant's stages and reduce them to the outcome sets above. */
export async function outcomeStageKeys(
  orgId: string | null | undefined,
  locale: Locale = 'en',
): Promise<OutcomeStageKeys> {
  return outcomeStageKeysFrom(await resolvePipelineStages(orgId, locale));
}
