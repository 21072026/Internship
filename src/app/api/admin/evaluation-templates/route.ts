import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { EVALUATION_SCOPES, defaultCriteria, isEvaluationScope } from '@/lib/evaluation';
import { locales } from '@/i18n/config';
import { requirePermission } from '@/lib/authz';
import { requireCapability } from '@/lib/capabilityGate';
import { baseSchema, contentVersion, editedMeanwhile } from '@/lib/contentVersion';

// Admin management of the org's competency framework (#822).
//
// One active template per scope. A save replaces the criteria *set* of that
// template, but a criterion that disappears from the payload is DEACTIVATED,
// never deleted: evaluations scored against it still have to render its label.
// Keys are equally permanent — renaming a criterion changes its labels, since
// the key is what lives inside Evaluation.scores.
//
// Saving an EMPTY list is how an org goes back to the built-in rubric: every
// criterion is retired, the template resolves to nothing active, and the
// fallback in evaluationTemplates.ts takes over.
//
// Both handlers run inside withTenantScope (#1559): `EvaluationTemplate` is
// registered in TENANT_MODELS, so with isolation on the middleware narrows every
// query here to the caller's tenant as well. The explicit `orgId` from
// `resolveOrgId(session)` stays — it is the only filter with the flag off, it is
// the same value the middleware would inject, and the column is REQUIRED, so the
// create below must name it whether or not a context happens to be bound.

const labelsSchema = z.partialRecord(z.enum(locales as unknown as [string, ...string[]]), z.string().max(80));

const criterionSchema = z.object({
  // Stored inside Evaluation.scores, so it stays machine-shaped and stable.
  key: z.string().min(1).max(64).regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, 'Use letters, digits and underscores'),
  labels: labelsSchema,
  order: z.number().int().min(0).max(999).optional(),
});

const bodySchema = z.object({
  scope: z.string().refine(isEvaluationScope, 'Unknown scope'),
  name: z.string().trim().min(1).max(120).optional(),
  criteria: z.array(criterionSchema).max(30),
  base: baseSchema,
});

const criteriaVersion = (rows: { key: string; labels: unknown; order: number }[]) =>
  contentVersion(rows.map(({ key, labels, order }) => ({ key, labels, order })));

export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Evaluation criteria are the evaluations module (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'evaluations');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const orgId = resolveOrgId(session);
    const templates = orgId
      ? await prisma.evaluationTemplate.findMany({
          where: { orgId, active: true },
          orderBy: { createdAt: 'desc' },
          include: { criteria: { orderBy: { order: 'asc' } } },
        })
      : [];

    // Always answer with both scopes, filled from the org's template when it has
    // one and from the built-ins when it does not — so the editor opens on what
    // is actually in force rather than on an empty form.
    const byScope = Object.fromEntries(
      EVALUATION_SCOPES.map((scope) => {
        const tpl = templates.find((t) => t.scope === scope);
        const criteria = tpl?.criteria.filter((c) => c.active) ?? [];
        return [
          scope,
          {
            templateId: tpl?.id ?? null,
            name: tpl?.name ?? null,
            isCustom: criteria.length > 0,
            base: criteriaVersion(criteria),
            criteria:
              criteria.length > 0
                ? criteria.map((c) => ({ key: c.key, labels: c.labels, order: c.order }))
                : defaultCriteria(scope).map((c) => ({ key: c.key, labels: null, order: c.order })),
          },
        ];
      })
    );

    return NextResponse.json({ scopes: byScope });
  });
}

export async function PUT(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  // Evaluation criteria are the evaluations module (P3, MKT-6).
  const capGate = await requireCapability(session.user.orgId, 'evaluations');
  if (capGate) return capGate;
  return await withTenantScope(session, async () => {
    const orgId = resolveOrgId(session);
    if (!orgId) return NextResponse.json({ error: 'No organization' }, { status: 400 });

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: z.flattenError(parsed.error) }, { status: 400 });
    }
    const { scope, criteria } = parsed.data;

    const duplicates = criteria.map((c) => c.key).filter((k, i, all) => all.indexOf(k) !== i);
    if (duplicates.length > 0) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'duplicate_keys', details: { formErrors: [`Duplicate keys: ${[...new Set(duplicates)].join(', ')}`] } },
        { status: 400 }
      );
    }
    // Every criterion needs at least one language, or it would render as its key.
    const unlabelled = criteria.filter((c) => !Object.values(c.labels).some((v) => v?.trim()));
    if (unlabelled.length > 0) {
      return NextResponse.json(
        { error: 'Validation failed', code: 'label_missing', details: { formErrors: [`Missing label: ${unlabelled.map((c) => c.key).join(', ')}`] } },
        { status: 400 }
      );
    }

    const existing = await prisma.evaluationTemplate.findFirst({
      where: { orgId, scope, active: true },
      orderBy: { createdAt: 'desc' },
      include: { criteria: { where: { active: true }, orderBy: { order: 'asc' } } },
    });
    const refused = editedMeanwhile(parsed.data.base, criteriaVersion(existing?.criteria ?? []));
    if (refused) return refused;

    const template =
      existing ??
      (await prisma.evaluationTemplate.create({
        data: { orgId, scope, name: parsed.data.name || `${scope} rubric` },
      }));

    const keep = new Set(criteria.map((c) => c.key));
    await prisma.$transaction([
      // Gone from the payload → retired, not removed.
      prisma.evaluationCriterion.updateMany({
        where: { templateId: template.id, key: { notIn: [...keep] } },
        data: { active: false },
      }),
      ...criteria.map((c, i) =>
        prisma.evaluationCriterion.upsert({
          where: { templateId_key: { templateId: template.id, key: c.key } },
          update: { labels: c.labels, order: c.order ?? i, active: true },
          create: { templateId: template.id, key: c.key, labels: c.labels, order: c.order ?? i, active: true },
        })
      ),
    ]);

    await logActivity({
      action: 'evaluation_template.updated',
      actorId: session.user.id,
      actorEmail: session.user.email ?? null,
      targetType: 'evaluationTemplate',
      targetId: template.id,
      detail: `${scope} · ${criteria.length} criteria`,
      request,
    });

    return NextResponse.json({ ok: true, templateId: template.id });
  });
}
