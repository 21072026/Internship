import { logAdminChange, titleText } from '@/lib/activity';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant } from '@/lib/tenantFilter';
import { z } from 'zod';
import { createSurvey, createSurveySchema } from '@/lib/surveys';
import { allowedAudiences, surveyInputFromTemplate } from '@/lib/surveyTemplateInput';
import { listSurveyTemplates, renderSurveyTemplate } from '@/lib/surveyTemplates';
import { orgSurveyTexts } from '@/lib/surveyTexts';
import { emailDictionary } from '@/i18n/emailDictionary';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { getLocale } from '@/i18n/server';
import { requirePermission } from '@/lib/authz';

// The survey engine's admin surface (#1879): list and create. A survey is
// created either from a built-in instrument (#1877 — `{ templateKey, audience,
// anonymity }`, the wording resolved on the server in all three languages) or
// from a full question list. Both land on the same write boundary, the rules
// in src/lib/surveys.ts.

const fromTemplateSchema = z.strictObject({
  templateKey: z.string().min(1).max(80),
  audience: z.enum(['MENTEE', 'MENTOR', 'BOTH']).optional(),
  anonymity: z.enum(['IDENTIFIED', 'CONFIDENTIAL', 'ANONYMOUS']).optional(),
});

export async function GET(request: Request) {
  const gate = await requirePermission('content.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const locale = await getLocale();
  // The picker's choices, resolved here so the browser never ships the three
  // dictionaries the template selectors read.
  // The wording and the choice follow the organization's product (#4624).
  const orgId = resolveOrgId(session);
  const [texts, capabilities] = await Promise.all([emailDictionary(locale, orgId), shellCapabilities(orgId)]);
  const instruments = listSurveyTemplates(capabilities).map((template) => {
    const r = renderSurveyTemplate(template, texts);
    return { key: template.key, title: r.title, description: r.description, questions: r.questions.length, audiences: allowedAudiences(template), anonymityDefault: template.anonymityDefault };
  });
  return withTenantScope(session, async () => {
    const surveys = await prisma.survey.findMany({
      where: withinTenant({}, await tenantWhere(session)),
      orderBy: { createdAt: 'desc' },
      select: { id: true, key: true, title: true, audience: true, anonymity: true, status: true, opensAt: true, closesAt: true, minResponses: true, _count: { select: { invitations: true, responses: true } } },
    });
    return NextResponse.json({ surveys, instruments });
  });
}

export async function POST(request: Request) {
  const gate = await requirePermission('content.write', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const body = await request.json().catch(() => null);
  let input: unknown = body;
  if (body && typeof body === 'object' && !('questions' in body)) {
    const picked = fromTemplateSchema.safeParse(body);
    if (!picked.success) return NextResponse.json({ error: 'Invalid input', issues: picked.error.issues }, { status: 400 });
    const orgId = resolveOrgId(session);
    const offered = listSurveyTemplates(await shellCapabilities(orgId)).some((t) => t.key === picked.data.templateKey);
    input = offered ? surveyInputFromTemplate(picked.data.templateKey, await orgSurveyTexts(orgId), picked.data) : null;
    // An instrument this product does not have, or an audience it cannot address as one survey.
    if (!input) return NextResponse.json({ error: 'unsupported_template', code: 'unsupported_template' }, { status: 400 });
  }
  const parsed = createSurveySchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input', issues: parsed.error.issues }, { status: 400 });
  return withTenantScope(session, async () => {
    const survey = await createSurvey(resolveOrgId(session), parsed.data);
    await logAdminChange(session, request, 'survey.create', { type: 'Survey', id: survey.id }, titleText(survey.title));
    return NextResponse.json({ survey }, { status: 201 });
  });
}
