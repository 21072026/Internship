import { withRequestScope } from '@/lib/requestContext';
import { ATTRIBUTE_IMPORT_MAX_CHARS, ATTRIBUTE_IMPORT_MAX_ROWS } from '@/lib/attributeImport';
import { runAttributeImport } from '@/lib/attributeImportStore';
import { runCsvImportRoute } from '@/lib/csvImportRoute';
import { requirePermission } from '@/lib/authz';

// POST /api/admin/attributes/import — attribute values by CSV (#1920, part 2).
// One row per person, matched on `email` within the admin's org, or with
// `?target=COMPANY` one per company, matched on its name; every other
// column names an attribute by key or label. `apply` absent/false is the
// preview: the SAME runImport() call with a writer that does not write
// (src/lib/attributeImportStore.ts), so the preview cannot diverge from the
// run (#1432). Unmatched addresses come back as SKIP `not_found`, invalid
// cells as ERROR naming the column; an empty cell never clears a value.
//
// Bounds: ADMIN only; the text is capped (ATTRIBUTE_IMPORT_MAX_CHARS) and so is
// the row count; rate-limited per admin. The activity log gets counts only.

export async function POST(request: Request) {
  return withRequestScope(request, async () => {
    const gate = await requirePermission('content.write', { request });
    if ('error' in gate) return gate.error;
    const target = new URL(request.url).searchParams.get('target') === 'COMPANY' ? 'COMPANY' as const : 'USER' as const;
    return runCsvImportRoute(request, gate.session, {
      bucket: 'attribute-import',
      name: 'attributes',
      maxChars: ATTRIBUTE_IMPORT_MAX_CHARS,
      maxRows: ATTRIBUTE_IMPORT_MAX_ROWS,
      run: (input) => runAttributeImport({ ...input, target }),
    });
  });
}
