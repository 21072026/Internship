'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { useLocale, useT } from '@/i18n/client';
import { pickLocalized } from '@/lib/surveySchema';
import { sendRequest } from '@/lib/sendRequest';
import { May } from '@/lib/adminTierClient';
import { NewSurveyCampaign, type SendableSurvey, type SurveyTriggerKey } from '@/components/admin/NewSurveyCampaign';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { useRefusal } from '@/hooks/useRefusal';

// The programme's survey campaigns (#1887): which survey goes out when, how
// many invitations it has sent, and the two things that may change afterwards,
// pause/resume and the name. The trigger stays fixed; the route says why. One
// that has invited nobody yet can be deleted and set up anew.

interface Campaign {
  id: string;
  name: string;
  trigger: SurveyTriggerKey;
  stageKey: string | null;
  dayOffset: number | null;
  everyDays: number | null;
  active: boolean;
  lastRunAt: string | null;
  survey: { title: unknown; status: 'DRAFT' | 'OPEN' | 'CLOSED' };
  _count: { sends: number };
}

export function SurveyCampaigns({ reload, surveys }: { reload: number; surveys: SendableSurvey[] }) {
  const t = useT();
  const refusal = useRefusal();
  const confirm = useConfirm();
  const c = t.surveyCampaigns;
  const locale = useLocale();
  const stageLabel = useStageLabel();
  const stages = useResolvedStages();
  const [rows, setRows] = useState<Campaign[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const res = await sendRequest('/api/admin/survey-campaigns');
    setFailed(!res.ok);
    if (res.ok) setRows((await res.json()).campaigns);
  }, []);
  useEffect(() => {
    void load();
  }, [load, reload]);

  const patch = async (id: string, body: { active?: boolean; name?: string }) => {
    setBusy(id);
    setError('');
    const res = await sendRequest(`/api/admin/survey-campaigns/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setBusy(null);
    if (!res.ok) return setError(await refusal(res));
    setRenaming(null);
    await load();
  };

  const remove = async (row: Campaign) => {
    if (!(await confirm({ message: interpolate(c.removeConfirm, { name: row.name }), confirmLabel: c.remove, danger: true }))) return;
    setBusy(row.id);
    setError('');
    const res = await sendRequest(`/api/admin/survey-campaigns/${row.id}`, { method: 'DELETE' });
    setBusy(null);
    if (!res.ok) setError(await refusal(res));
    await load();
  };

  const when = (row: Campaign) =>
    c[`trigger_${row.trigger}`]
      .replace('{n}', String((row.trigger === 'RECURRING' ? row.everyDays : row.dayOffset) ?? ''))
      .replace('{stage}', row.stageKey ? stageLabel(row.stageKey) : '');

  // Nothing to send yet: a survey comes first, in the form above.
  if (!failed && !rows?.length && !surveys.length) return null;

  return (
    <Card className="mb-6" data-testid="survey-campaigns">
      <CardHeader><CardTitle>{c.title}</CardTitle></CardHeader>
      <p className="mb-3 text-sm text-gray-500">{c.subtitle}</p>
      {failed && <LoadErrorLine onRetry={() => void load()} testId="survey-campaigns-error" />}
      {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
      <May permission="content.write"><NewSurveyCampaign surveys={surveys} onCreated={() => void load()} /></May>
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {(rows ?? []).map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 py-3" data-testid={`survey-campaign-${row.id}`}>
            {renaming?.id === row.id ? (
              <form
                className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void patch(row.id, { name: renaming.name.trim() });
                }}
              >
                <div className="min-w-0 flex-1">
                  <Input
                    id={`survey-campaign-name-${row.id}`}
                    aria-label={c.name}
                    value={renaming.name}
                    maxLength={120}
                    required
                    autoFocus
                    onChange={(e) => setRenaming({ id: row.id, name: e.target.value })}
                    data-testid="survey-campaign-name"
                  />
                </div>
                <Button type="submit" size="sm" loading={busy === row.id} disabled={!renaming.name.trim()} data-testid="survey-campaign-name-save">{t.common.save}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>{t.common.cancel}</Button>
              </form>
            ) : (
              <>
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <p className="break-words font-medium text-gray-900 dark:text-gray-100">{row.name}</p>
                  <p className="break-words text-sm text-gray-500">{pickLocalized(row.survey.title, locale)} · {when(row)}</p>
                  <p className="text-xs text-gray-500">
                    {c.sent.replace('{n}', String(row._count.sends))}
                    {row.lastRunAt && <> · {fillTemplate(c.lastRun, { when: <RelativeTime date={row.lastRunAt} /> })}</>}
                  </p>
                </div>
                <Badge variant={row.active ? 'success' : 'default'} data-testid="survey-campaign-state">{row.active ? c.active : c.paused}</Badge>
                {/* A campaign of a survey that is not open sends nothing, whatever its own switch says. */}
                {row.active && row.survey.status !== 'OPEN' && <Badge variant="warning">{c.surveyNotOpen}</Badge>}
                {/* Nobody can enter a stage that is gone, so this campaign invites nobody (#4845). */}
                {row.active && row.trigger === 'STAGE_ENTERED' && !stages.some((s) => s.key === row.stageKey) && <Badge variant="warning" data-testid="survey-campaign-stage-gone">{t.common.removedStage}</Badge>}
                <May permission="content.write"><Button type="button" size="sm" variant="outline" onClick={() => setRenaming({ id: row.id, name: row.name })} data-testid="survey-campaign-rename">{c.rename}</Button></May>
                <May permission="content.write"><Button type="button" size="sm" variant="outline" loading={busy === row.id} onClick={() => void patch(row.id, { active: !row.active })} data-testid="survey-campaign-toggle">
                  {row.active ? c.pause : c.resume}
                </Button></May>
                {row._count.sends === 0 && (
                  <May permission="content.write"><Button type="button" size="sm" variant="ghost" disabled={busy === row.id} onClick={() => void remove(row)} data-testid="survey-campaign-delete">{c.remove}</Button></May>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
