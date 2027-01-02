// The organisation's own attributes on ONE record: a person's or a company's
// values, read and written where the record is open. Definitions are
// src/lib/orgAttributes.ts, value shapes src/lib/orgAttributesRule.ts; many
// people at once come from the import (src/lib/attributeImportStore.ts).
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Sheet } from '@/lib/reports/render';
import { attributeLabel, normalizeOptions, normalizeValue, type AttributeTarget } from '@/lib/orgAttributesRule';

export interface RecordAttribute {
  id: string;
  key: string;
  labelEn: string;
  labelTr: string;
  labelDe: string;
  type: string;
  options: string[];
  value: string | null;
}

export interface RecordRef {
  target: AttributeTarget;
  id: string;
}

async function valuesOf(orgId: string, of: RecordRef): Promise<Map<string, string>> {
  const select = { attributeId: true, value: true } as const;
  const rows = of.target === 'USER'
    ? await prisma.userAttributeValue.findMany({ where: { orgId, userId: of.id }, select })
    : await prisma.companyAttributeValue.findMany({ where: { orgId, companyId: of.id }, select });
  return new Map(rows.map((r) => [r.attributeId, r.value]));
}

/** Every attribute the organisation keeps for this kind of record, filled in or not. */
export async function recordAttributes(orgId: string, of: RecordRef): Promise<RecordAttribute[]> {
  const [attributes, values] = await Promise.all([
    prisma.orgAttribute.findMany({
      where: { orgId, appliesTo: of.target },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, key: true, labelEn: true, labelTr: true, labelDe: true, type: true, options: true },
    }),
    valuesOf(orgId, of),
  ]);
  return attributes.map((a) => ({ ...a, options: normalizeOptions(a.options), value: values.get(a.id) ?? null }));
}

export type SaveResult =
  | { ok: true; changed: string[] }
  | { ok: false; attributeId: string; code: string };

/**
 * Write the values sent, by attribute id; an empty one clears it. All or none.
 * A value that is not being changed is not judged again: a list may have lost
 * that option since.
 */
export async function saveRecordAttributes(orgId: string, of: RecordRef, sent: Record<string, string>): Promise<SaveResult> {
  const own = await recordAttributes(orgId, of);
  const set: { attributeId: string; value: string }[] = [];
  const clear: string[] = [];
  const changed: string[] = [];
  for (const [attributeId, raw] of Object.entries(sent)) {
    const attribute = own.find((a) => a.id === attributeId);
    if (!attribute) return { ok: false, attributeId, code: 'unknown_attribute' };
    if (raw.trim() === (attribute.value ?? '')) continue;
    if (!raw.trim()) clear.push(attributeId);
    else {
      const got = normalizeValue(attribute, raw);
      if (!got.ok) return { ok: false, attributeId, code: got.code };
      set.push({ attributeId, value: got.value });
    }
    changed.push(attribute.key);
  }
  if (changed.length > 0) {
    const writes: Prisma.PrismaPromise<unknown>[] = of.target === 'USER'
      ? [
          prisma.userAttributeValue.deleteMany({ where: { orgId, userId: of.id, attributeId: { in: clear } } }),
          ...set.map((v) => prisma.userAttributeValue.upsert({
            where: { userId_attributeId: { userId: of.id, attributeId: v.attributeId } },
            create: { orgId, userId: of.id, ...v },
            update: { value: v.value },
          })),
        ]
      : [
          prisma.companyAttributeValue.deleteMany({ where: { orgId, companyId: of.id, attributeId: { in: clear } } }),
          ...set.map((v) => prisma.companyAttributeValue.upsert({
            where: { companyId_attributeId: { companyId: of.id, attributeId: v.attributeId } },
            create: { orgId, companyId: of.id, ...v },
            update: { value: v.value },
          })),
        ];
    await prisma.$transaction(writes);
  }
  return { ok: true, changed };
}

/** A list file with one more column per attribute; `ids` are the records behind its rows, in order. */
export async function withAttributeColumns(sheet: Sheet, orgId: string, target: AttributeTarget, ids: string[], locale: string): Promise<Sheet> {
  const attributes = await prisma.orgAttribute.findMany({
    where: { orgId, appliesTo: target },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, key: true, labelEn: true, labelTr: true, labelDe: true, type: true },
  });
  if (attributes.length === 0) return sheet;
  const rows = target === 'USER'
    ? (await prisma.userAttributeValue.findMany({ where: { orgId, userId: { in: ids } }, select: { userId: true, attributeId: true, value: true } })).map((r) => ({ ...r, of: r.userId }))
    : (await prisma.companyAttributeValue.findMany({ where: { orgId, companyId: { in: ids } }, select: { companyId: true, attributeId: true, value: true } })).map((r) => ({ ...r, of: r.companyId }));
  const values = new Map(rows.map((r) => [`${r.of} ${r.attributeId}`, r.value]));
  return {
    ...sheet,
    columns: [...sheet.columns, ...attributes.map((a) => attributeLabel(a, locale))],
    rows: sheet.rows.map((row, i) => [
      ...row,
      ...attributes.map((a) => {
        const value = values.get(`${ids[i]} ${a.id}`) ?? '';
        return value && a.type === 'NUMBER' ? Number(value) : value;
      }),
    ]),
  };
}
