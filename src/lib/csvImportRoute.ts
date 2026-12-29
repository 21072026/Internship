import { NextResponse } from 'next/server';
import type { Session } from 'next-auth';
import { z } from 'zod';
import { logActivity } from '@/lib/activity';
import { CsvImportError } from '@/lib/csvImportError';
import type { ImportReport } from '@/lib/importPreview';
import { logger } from '@/lib/logger';
import { withTenantScope } from '@/lib/orgContext';
import { enforceRateLimit } from '@/lib/rateLimit';
import { settingsOrgOf } from '@/lib/settingsOrg';

// The body of the admin routes that write values onto existing people from a
// pasted CSV (attribute values #1920, mentor load limits #1808). The route keeps
// what is its own: who may call it, the limits and the import itself. `apply`
// absent/false is the preview. The activity log gets counts only.

const RATE_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };

export interface CsvImportRoute {
  /** Rate-limit bucket, per admin. */
  bucket: string;
  /** Prefix of the activity action (`<name>.imported`) and of the error log line. */
  name: string;
  maxChars: number;
  maxRows: number;
  /** A further refusal once the org is known, e.g. a product capability. */
  gate?: (orgId: string) => Promise<NextResponse | null>;
  run: (input: { orgId: string; text: string; apply: boolean; delimiter?: string }) => Promise<ImportReport<unknown>>;
}

export async function runCsvImportRoute(request: Request, session: Session, route: CsvImportRoute): Promise<NextResponse> {
  const { maxChars, maxRows } = route;
  const limited = enforceRateLimit(request, route.bucket, { ...RATE_LIMIT, subject: session.user.id });
  if (limited) return limited;
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxChars * 6 + 1024) {
    return NextResponse.json({ code: 'file_too_large', maxChars }, { status: 413 });
  }
  const bodySchema = z.object({
    text: z.string().min(1).max(maxChars),
    apply: z.boolean().optional(),
    delimiter: z.enum([',', ';', '\t', '|']).optional(),
  });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ code: 'invalid', error: 'Validation failed' }, { status: 400 });
  const orgId = await settingsOrgOf(session);
  const denied = await route.gate?.(orgId);
  if (denied) return denied;

  return withTenantScope(session, async () => {
    try {
      const report = await route.run({ orgId, text: parsed.data.text, apply: parsed.data.apply === true, delimiter: parsed.data.delimiter });
      if (!report.dryRun) {
        await logActivity({
          action: `${route.name}.imported`,
          actorId: session.user.id,
          actorEmail: session.user.email ?? null,
          targetType: 'Organization',
          targetId: orgId,
          detail: `rows=${report.total} ${Object.entries(report.counts).map(([s, n]) => `${s}=${n}`).join(' ')}`,
          request,
        });
      }
      return NextResponse.json({
        dryRun: report.dryRun,
        total: report.total,
        counts: report.counts,
        rows: report.rows.map((r) => ({
          row: r.row,
          key: r.key,
          status: r.status,
          ...(r.reason ? { reason: r.reason } : {}),
          ...(r.changed && r.changed.length ? { changed: r.changed } : {}),
        })),
      });
    } catch (error) {
      if (error instanceof CsvImportError) {
        return NextResponse.json(
          { code: error.code, ...(error.column ? { column: error.column } : {}), ...(error.code === 'too_many_rows' ? { maxRows } : {}) },
          { status: error.code === 'too_many_rows' ? 413 : 400 }
        );
      }
      // Never the message: a Prisma error can quote a value from the file.
      logger.error(`${route.name}.import_failed`, { error: error instanceof Error ? error.name : 'unknown' });
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }
  });
}
