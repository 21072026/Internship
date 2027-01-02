// The attribute-value import (#1920, part 2) — the Prisma-aware half. The
// column mapping and row validation are pure in attributeImport.ts; this file
// supplies `resolve` (one batched read of the people or companies and their current values)
// and `apply` (one transaction per chunk) to the ONE engine, `runImport()` in
// src/lib/importPreview.ts. A preview is the same call with a writer that does
// not write — never a second code path (#1432).
//
// Idempotent by construction: every write is an upsert on
// @@unique([userId|companyId, attributeId]), so a re-run of the same file writes nothing
// new and two concurrent applies cannot duplicate a row — no lease is needed.

import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { CsvImportError } from '@/lib/csvImportError';
import { orgWhere, withinTenant } from '@/lib/tenantFilter';
import { parseDelimited, runImport, type ImportReport, type PlannedRow, type RowResult } from '@/lib/importPreview';
import type { AttributeTarget } from '@/lib/orgAttributesRule';
import {
  ATTRIBUTE_IMPORT_MAX_ROWS,
  changedAttributes,
  mapColumns,
  validateAttributeRow,
  type AttributeRowValue,
  type ColumnMap,
} from '@/lib/attributeImport';

interface Planned {
  /** The person or the company; '' when none was found. */
  recordId: string;
  values: AttributeRowValue;
}

/** The org's own records behind the keys of a file (another tenant's are simply not there), and what they hold. */
async function readRecords(orgId: string, target: AttributeTarget, keys: string[]) {
  if (keys.length === 0) return { found: [], current: [] };
  const tenant = await orgWhere(orgId);
  const select = { attributeId: true, value: true } as const;
  if (target === 'USER') {
    const users = await prisma.user.findMany({ where: withinTenant({ email: { in: keys } }, tenant), select: { id: true, email: true } });
    const values = await prisma.userAttributeValue.findMany({ where: { orgId, userId: { in: users.map((u) => u.id) } }, select: { ...select, userId: true } });
    return { found: users.map((u) => ({ id: u.id, key: u.email })), current: values.map((v) => ({ ...v, recordId: v.userId })) };
  }
  const companies = await prisma.company.findMany({ where: withinTenant({ name: { in: keys } }, tenant), select: { id: true, name: true } });
  const values = await prisma.companyAttributeValue.findMany({ where: { orgId, companyId: { in: companies.map((c) => c.id) } }, select: { ...select, companyId: true } });
  return { found: companies.map((c) => ({ id: c.id, key: c.name })), current: values.map((v) => ({ ...v, recordId: v.companyId })) };
}

export async function runAttributeImport(options: { orgId: string; target?: AttributeTarget; text: string; apply: boolean; delimiter?: string }): Promise<ImportReport<Planned>> {
  const { orgId, target = 'USER' } = options;
  const attributes = await prisma.orgAttribute.findMany({
    // A file is about people or about companies; the other kind's attributes have no column in it.
    where: { orgId, appliesTo: target },
    select: { id: true, key: true, labelEn: true, labelTr: true, labelDe: true, type: true, options: true },
  });
  const table = parseDelimited(options.text, { delimiter: options.delimiter });
  if (table.rows.length > ATTRIBUTE_IMPORT_MAX_ROWS) throw new CsvImportError('too_many_rows');
  const mapped = mapColumns(table.header, attributes, target);
  if (!mapped.ok) throw new CsvImportError(mapped.code, mapped.column);
  const map: ColumnMap = mapped.map;
  const keyOf = new Map(attributes.map((a) => [a.id, a.key]));

  return runImport<AttributeRowValue, Planned>({
    parse: () => table,
    validate: (row) => validateAttributeRow(row, map),
    async resolve(rows) {
      const { found, current } = await readRecords(orgId, target, [...new Set(rows.map((r) => r.key))]);
      const byKey = new Map<string, string[]>();
      for (const r of found) byKey.set(r.key.toLowerCase(), [...(byKey.get(r.key.toLowerCase()) ?? []), r.id]);
      const valuesOf = new Map<string, Map<string, string>>();
      for (const v of current) {
        if (!valuesOf.has(v.recordId)) valuesOf.set(v.recordId, new Map());
        valuesOf.get(v.recordId)!.set(v.attributeId, v.value);
      }
      const seen = new Set<string>();
      const plan: PlannedRow<Planned>[] = rows.map((r) => {
        const [recordId, second] = byKey.get(r.key.toLowerCase()) ?? [];
        // Two companies may carry one name: the file cannot say which of them it means.
        if (!recordId || second) return { row: r.row, key: r.key, status: 'SKIP', reason: second ? 'ambiguous' : 'not_found', value: { recordId: '', values: r.value } };
        if (seen.has(recordId)) return { row: r.row, key: r.key, status: 'SKIP', reason: 'duplicate_row', value: { recordId, values: r.value } };
        seen.add(recordId);
        const have = valuesOf.get(recordId) ?? new Map<string, string>();
        const changed = changedAttributes(r.value, have);
        if (changed.length === 0) return { row: r.row, key: r.key, status: 'UNCHANGED', value: { recordId, values: r.value }, targetId: recordId };
        const status = changed.some((id) => have.has(id)) ? 'UPDATE' : 'CREATE';
        return { row: r.row, key: r.key, status, changed: changed.map((id) => keyOf.get(id) ?? id), value: { recordId, values: r.value }, targetId: recordId };
      });
      return { plan, absent: [] };
    },
    async apply(chunk, { dryRun }) {
      const results: RowResult<Planned>[] = chunk.map((p) => ({ ...p }));
      if (dryRun) return results;
      const writes = chunk
        .filter((p) => p.status === 'CREATE' || p.status === 'UPDATE')
        .flatMap((p) =>
          Object.entries(p.value.values).map(([attributeId, value]): Prisma.PrismaPromise<unknown> => {
            const { recordId } = p.value;
            return target === 'USER'
              ? prisma.userAttributeValue.upsert({
                  where: { userId_attributeId: { userId: recordId, attributeId } },
                  create: { orgId, userId: recordId, attributeId, value },
                  update: { value },
                })
              : prisma.companyAttributeValue.upsert({
                  where: { companyId_attributeId: { companyId: recordId, attributeId } },
                  create: { orgId, companyId: recordId, attributeId, value },
                  update: { value },
                });
          })
        );
      if (writes.length) await prisma.$transaction(writes);
      return results;
    },
    dryRun: !options.apply,
  });
}
