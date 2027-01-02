// Org-defined segmentation attributes (#1920) — the Prisma-aware half. The
// rules (types, keys, value shapes, tenure) are pure in orgAttributesRule.ts;
// this file reads the org's attributes with their value counts and handles the
// one thing deletion must not do: leave a saved view or a scheduled report
// pointing at a dimension that no longer exists. docs/analytics.md.

import { prisma } from '@/lib/prisma';
import { scheduledAnnouncementsByAttribute } from '@/lib/scheduledAudience';
import { parseAttributeFilter } from '@/lib/orgAttributesRule';

export interface OrgAttributeDto {
  id: string;
  key: string;
  labelEn: string;
  labelTr: string;
  labelDe: string;
  type: string;
  options: string[];
  appliesTo: string;
  isSegmentable: boolean;
  sortOrder: number;
  /** How many people, or companies, carry a value. */
  valueCount: number;
}

const select = {
  id: true,
  key: true,
  labelEn: true,
  labelTr: true,
  labelDe: true,
  type: true,
  options: true,
  appliesTo: true,
  isSegmentable: true,
  sortOrder: true,
} as const;

/** The org's attributes in display order, each with its value count — three queries in all. */
export async function listOrgAttributes(orgId: string): Promise<OrgAttributeDto[]> {
  const [attributes, counts, companyCounts] = await Promise.all([
    prisma.orgAttribute.findMany({ where: { orgId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select }),
    prisma.userAttributeValue.groupBy({ by: ['attributeId'], where: { orgId }, _count: { _all: true } }),
    prisma.companyAttributeValue.groupBy({ by: ['attributeId'], where: { orgId }, _count: { _all: true } }),
  ]);
  const byId = new Map([...counts, ...companyCounts].map((c) => [c.attributeId, c._count._all]));
  return attributes.map((a) => ({
    ...a,
    options: Array.isArray(a.options) ? (a.options as unknown[]).filter((o): o is string => typeof o === 'string') : [],
    valueCount: byId.get(a.id) ?? 0,
  }));
}

/** The segmentation parameter a saved view's filters or a subscription's params may carry. */
export const SEGMENT_PARAM = 'segmentBy';
const SEGMENT_VALUE_PARAM = 'segment';

/** A report sliced by the attribute, or a list narrowed by one of its values (`?attr=`). */
const slicedBy = (json: Record<string, unknown>, key: string) => json[SEGMENT_PARAM] === key;
const narrowedBy = (json: Record<string, unknown>, key: string) => typeof json.attr === 'string' && parseAttributeFilter(json.attr)?.key === key;

function refersTo(json: unknown, key: string): boolean {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return false;
  const filters = json as Record<string, unknown>;
  return slicedBy(filters, key) || narrowedBy(filters, key);
}

function withoutAttribute(json: unknown, key: string): Record<string, unknown> {
  const out = { ...(json as Record<string, unknown>) };
  // Left in place, the list would ask for a value nobody can have and stay empty.
  if (narrowedBy(out, key)) delete out.attr;
  if (slicedBy(out, key)) {
    delete out[SEGMENT_PARAM];
    delete out[SEGMENT_VALUE_PARAM];
  }
  return out;
}

/**
 * What names the attribute `key` in the org. All of them hold the key, not the
 * row, so the match is done here over the org's rows: a handful per org, read
 * only when an admin is about to delete an attribute.
 *
 * `eligibilityRules` is the one that must be empty before a delete (#4845): with
 * the attribute gone, a "do not admit" rule matches nobody and the people it
 * kept out are let in by the next rule.
 */
export async function attributeReferences(orgId: string, key: string) {
  const [views, subscriptions, ruleSets, mappings, eligibilityRules, announcements] = await Promise.all([
    prisma.savedView.findMany({ where: { orgId }, select: { id: true, filters: true } }),
    prisma.reportSubscription.findMany({ where: { orgId }, select: { id: true, params: true } }),
    prisma.matchRuleSet.count({ where: { orgId, archivedAt: null, rules: { some: { dimension: `attribute:${key}` } } } }),
    prisma.ssoAttributeMapping.count({ where: { orgId, target: `attr:${key}` } }),
    prisma.programEligibilityRule.findMany({ where: { orgId, attribute: `attr:${key}` }, select: { program: { select: { id: true, name: true } } } }),
    scheduledAnnouncementsByAttribute(orgId, key),
  ]);
  return {
    views: views.filter((v) => refersTo(v.filters, key)),
    subscriptions: subscriptions.filter((s) => refersTo(s.params, key)),
    ruleSets,
    mappings,
    eligibilityRules,
    /** Left as they are: without the criterion they would go to more people than were chosen. */
    announcements,
  };
}

/**
 * Delete an attribute (its values go with it, by cascade), drop the directory
 * mapping that fills it, and degrade every saved view and subscription that
 * sliced or filtered by it to the one without it, in one transaction, so a scheduled
 * send never reads a half-deleted state. The report loader treats an unknown
 * `segmentBy` as unsegmented as well, so a reference written in between still
 * cannot 500. A matching rule set keeps its line, which then counts for nobody
 * and is marked in its editor.
 */
export async function deleteOrgAttribute(orgId: string, attributeId: string, key: string) {
  const refs = await attributeReferences(orgId, key);
  await prisma.$transaction([
    ...refs.views.map((v) => prisma.savedView.update({ where: { id: v.id }, data: { filters: withoutAttribute(v.filters, key) as object } })),
    ...refs.subscriptions.map((s) => prisma.reportSubscription.update({ where: { id: s.id }, data: { params: withoutAttribute(s.params, key) as object } })),
    prisma.ssoAttributeMapping.deleteMany({ where: { orgId, target: `attr:${key}` } }),
    prisma.orgAttribute.deleteMany({ where: { id: attributeId, orgId } }),
  ]);
  return { views: refs.views.length, subscriptions: refs.subscriptions.length };
}
