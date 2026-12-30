import { NextResponse } from 'next/server';
import { requirePermission } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { settingsOrgOf } from '@/lib/settingsOrg';
import { currentPeriod, isPeriod, previousPeriod } from '@/lib/meteringRules';
import { getAiQuota } from '@/lib/aiGate';
import { loadMonthRows, loadMonthUsage } from '@/lib/ai/console';
import { toCsv } from '@/lib/reports/render';
import { csvDecimal, csvTime } from '@/lib/csvCell';
import { getServerDictionary } from '@/i18n/server';

// GET — AI usage and spend for the admin's organisation (#2030): a month
// (`?month=YYYY-MM`, default the current one) and the month before it, by
// task — calls, ok / parse_error / provider_error, tokens, list-price spend,
// p50/p95 latency — plus the monthly quota. `?format=csv` returns that
// month's metered calls as rows instead (the meter only: no user, no content).
// ADMIN only, checked here. Aggregated in SQL (src/lib/ai/console.ts).

export async function GET(request: Request) {
  const gate = await requirePermission('org.settings.read', { request });
  if ('error' in gate) return gate.error;
  const { session } = gate;
  const params = new URL(request.url).searchParams;
  const month = params.get('month') ?? currentPeriod();
  if (!isPeriod(month)) return NextResponse.json({ error: 'Invalid month' }, { status: 400 });

  return await withTenantScope(session, async () => {
    const orgId = await settingsOrgOf(session);
    if (params.get('format') === 'csv') {
      const rows = await loadMonthRows(orgId, month);
      const { locale, t } = await getServerDictionary();
      const h = t.fileText.aiCall;
      const tasks = t.adminAi.taskNames as Record<string, string>;
      const results: Record<string, string> = { ok: h.ok, parse_error: t.adminAi.colParse, provider_error: t.adminAi.colProvider };
      const csv = toCsv({
        name: `ai-usage-${month}`,
        columns: [h.time, t.adminAi.colTask, h.result, h.model, h.tokensIn, h.tokensOut, h.cost, h.duration, h.flags],
        rows: rows.map((r) => [
          csvTime(r.createdAt), tasks[r.scope] ?? r.scope, results[r.outcome] ?? r.outcome, r.model ?? '', r.inputTokens ?? '', r.outputTokens ?? '',
          r.costMicros === null ? '' : csvDecimal((r.costMicros / 1_000_000).toFixed(6), locale), r.latencyMs ?? '', r.flags ?? '',
        ]),
      }, locale);
      return new NextResponse(csv, {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="ai-usage-${month}.csv"`, 'Cache-Control': 'no-store' },
      });
    }
    const [current, previous, quota] = await Promise.all([loadMonthUsage(orgId, month), loadMonthUsage(orgId, previousPeriod(month)), getAiQuota(orgId)]);
    return NextResponse.json({ month, current, previous, quota: { quota: quota.quota, used: quota.used, remaining: quota.remaining } }, { headers: { 'Cache-Control': 'no-store' } });
  });
}
