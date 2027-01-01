'use client';

// /admin/nudges (#1686): the org's nudge rules — on/off, trigger, sends in the
// last 30 days, last scan — and a new-rule form. A rule is created switched
// off; it is switched on from its own page, after a dry run.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useT } from '@/i18n/client';
import { EMPTY_NUDGE, NudgeEditor, NudgeGuardrails, nudgeDraftOf, useEventLabel, type NudgeDraft, type NudgeOptions } from '@/components/admin/NudgeEditor';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { interpolate } from '@/lib/interpolate';

interface RuleRow {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { kind: 'scan' } | { kind: 'event'; event: string } | null;
  lastEvaluatedAt: string | null;
  sentLast30Days: number;
  missingLocales: string[];
  missing: boolean;
}

export default function NudgesPage() {
  const t = useT();
  const router = useRouter();
  const eventLabel = useEventLabel();
  const [rules, setRules] = useState<RuleRow[] | null>(null);
  const [options, setOptions] = useState<NudgeOptions | null>(null);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState<NudgeDraft | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<{ rules?: RuleRow[]; options?: NudgeOptions }>('/api/admin/nudges');
    if (got.state !== 'ok') { setFailed(true); return; }
    const d = got.data;
    setRules(d.rules ?? []);
    setOptions(d.options ?? null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // `?copy=<id>`, from a rule's own page: a new one, off, with what that one says.
  const copyOf = t.common.copyOf;
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('copy');
    if (!id) return;
    void (async () => {
      const got = await loadJson<{ rule: Record<string, unknown> }>(`/api/admin/nudges/${encodeURIComponent(id)}`);
      if (got.state !== 'ok') { setFailed(true); return; }
      const draft = nudgeDraftOf(got.data.rule);
      setCreating({ ...draft, enabled: false, name: interpolate(copyOf, { name: draft.name }).slice(0, 120) });
    })();
  }, [copyOf]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.nudges.title}</h1>
        <p className="mt-1 text-gray-500">{t.nudges.subtitle}</p>
      </div>
      <NudgeGuardrails />

      <Card>
        <div className="flex items-start justify-between gap-3">
          <CardHeader><CardTitle>{t.nudges.title}</CardTitle></CardHeader>
          {!creating && <Button size="sm" onClick={() => setCreating(EMPTY_NUDGE)} data-testid="nudge-new">{t.nudges.newRule}</Button>}
        </div>
        {creating && options && (
          <div className="mb-6 border-b border-gray-100 pb-6 dark:border-gray-800">
            <NudgeEditor initial={creating} options={options} onSaved={(id) => router.push(`/admin/nudges/${id}`)} />
          </div>
        )}
        {failed ? <LoadErrorLine onRetry={() => void load()} /> : rules === null ? null : rules.length === 0 ? (
          <p className="text-sm text-gray-400">{t.nudges.noRules}</p>
        ) : (
          <div className="overflow-x-auto">
            <table role="table" className="stack-table w-full text-sm" data-testid="nudge-list">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-gray-500 dark:text-gray-400">
                  <th role="columnheader" className="py-1 pr-3 font-medium">{t.nudges.colName}</th>
                  <th role="columnheader" className="py-1 pr-3 font-medium">{t.nudges.colTrigger}</th>
                  <th role="columnheader" className="py-1 pr-3 font-medium">{t.nudges.colStatus}</th>
                  <th role="columnheader" className="py-1 pr-3 font-medium">{t.nudges.colSent30}</th>
                  <th role="columnheader" className="py-1 font-medium">{t.nudges.colLastRun}</th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-gray-100 dark:divide-gray-800">
                {rules.map((r) => (
                  <tr role="row" key={r.id} data-testid={`nudge-row-${r.id}`}>
                    <td role="cell" className="py-2 pr-3"><Link href={`/admin/nudges/${r.id}`} className="text-blue-600 hover:underline">{r.name}</Link>{r.missing && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400" data-testid={`nudge-missing-${r.id}`}>{t.nudges.missingRef}</p>}</td>
                    <td role="cell" data-label={t.nudges.colTrigger} className="py-2 pr-3">
                      {r.trigger?.kind === 'event' ? `${t.nudges.triggerEventPrefix} ${eventLabel(r.trigger.event)}` : t.nudges.triggerScan}
                    </td>
                    <td role="cell" data-label={t.nudges.colStatus} className="py-2 pr-3"><Badge variant={r.enabled ? 'success' : 'default'}>{r.enabled ? t.nudges.on : t.nudges.off}</Badge></td>
                    <td role="cell" data-label={t.nudges.colSent30} className="py-2 pr-3">{r.sentLast30Days}</td>
                    <td role="cell" data-label={t.nudges.colLastRun} className="py-2">{r.lastEvaluatedAt ? <RelativeTime date={r.lastEvaluatedAt} /> : t.nudges.never}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
