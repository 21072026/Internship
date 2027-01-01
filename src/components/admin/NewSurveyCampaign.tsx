'use client';

import { useState } from 'react';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useRefusal } from '@/hooks/useRefusal';
import { useLocale, useT } from '@/i18n/client';
import { useResolvedStages } from '@/lib/pipelineStagesClient';
import { sendRequest } from '@/lib/sendRequest';
import { pickLocalized } from '@/lib/surveySchema';

export interface SendableSurvey {
  id: string;
  title: unknown;
  status: 'DRAFT' | 'OPEN' | 'CLOSED';
}

// The triggers of docs/surveys.md § Campaigns, in the order an admin meets them.
export const SURVEY_TRIGGERS = ['MANUAL', 'STAGE_ENTERED', 'DAYS_AFTER_START', 'DAYS_BEFORE_END', 'DAYS_AFTER_END', 'RECURRING'] as const;
export type SurveyTriggerKey = (typeof SURVEY_TRIGGERS)[number];

/** Send a survey once, or whenever somebody reaches a point of the programme. */
export function NewSurveyCampaign({ surveys, onCreated }: { surveys: SendableSurvey[]; onCreated: () => void }) {
  const t = useT();
  const c = t.surveyCampaigns;
  const locale = useLocale();
  const refusal = useRefusal();
  const stages = useResolvedStages();
  const item = useNewItem(false);
  const [surveyId, setSurveyId] = useState('');
  const [trigger, setTrigger] = useState<SurveyTriggerKey>('MANUAL');
  const [stageKey, setStageKey] = useState('');
  const [days, setDays] = useState('30');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const choices = surveys.filter((s) => s.status !== 'CLOSED');
  const survey = choices.find((s) => s.id === surveyId) ?? choices[0];
  if (!survey) return null;
  const title = pickLocalized(survey.title, locale);
  const stage = stageKey || stages[0]?.key;
  const recurring = trigger === 'RECURRING';
  const counted = trigger !== 'MANUAL' && trigger !== 'STAGE_ENTERED';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await sendRequest('/api/admin/survey-campaigns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        surveyId: survey.id,
        name: name.trim() || title.slice(0, 120),
        trigger,
        ...(trigger === 'STAGE_ENTERED' ? { stageKey: stage } : {}),
        ...(counted ? { [recurring ? 'everyDays' : 'dayOffset']: Number(days) } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setError(await refusal(res));
    setName('');
    item.setOpen(false);
    onCreated();
  };

  return (
    <NewItemCard item={item} name="survey-campaign-new" title={c.newTitle} plain className="mb-4">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Select
          id="survey-campaign-survey"
          label={c.survey}
          value={survey.id}
          onChange={(e) => setSurveyId(e.target.value)}
          options={choices.map((s) => ({ value: s.id, label: `${pickLocalized(s.title, locale)}${s.status === 'DRAFT' ? ` (${t.surveyResults.status_DRAFT})` : ''}` }))}
        />
        <Input id="survey-campaign-new-name" label={c.name} placeholder={title} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        <Select
          id="survey-campaign-trigger"
          label={c.when}
          value={trigger}
          onChange={(e) => setTrigger(e.target.value as SurveyTriggerKey)}
          options={SURVEY_TRIGGERS.map((key) => ({ value: key, label: c[`when_${key}`] }))}
        />
        {trigger === 'STAGE_ENTERED' && (
          <Select id="survey-campaign-stage" label={c.stage} value={stage} onChange={(e) => setStageKey(e.target.value)} options={stages.map((s) => ({ value: s.key, label: s.label }))} />
        )}
        {counted && (
          <Input id="survey-campaign-days" label={c.days} type="number" min={recurring ? 7 : 0} max={recurring ? 365 : 730} required value={days} onChange={(e) => setDays(e.target.value)} />
        )}
        <div className="space-y-3 sm:col-span-2">
          {!recurring && <p className="text-sm text-gray-500 dark:text-gray-400">{trigger === 'MANUAL' ? c.manualHint : c.automaticHint}</p>}
          {survey.status === 'DRAFT' && <p className="text-sm text-gray-500 dark:text-gray-400">{c.draftHint}</p>}
          {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
          <Button type="submit" size="sm" loading={busy} data-testid="survey-campaign-create">{c.create}</Button>
        </div>
      </form>
    </NewItemCard>
  );
}
