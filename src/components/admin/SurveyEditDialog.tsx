'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useLocale, useT } from '@/i18n/client';
import { locales, type Locale } from '@/i18n/config';
import { SURVEY_MIN_RESPONSES } from '@/lib/surveyPrivacy';

export interface EditedSurvey {
  id: string;
  title: unknown;
  opensAt: string | null;
  closesAt: string | null;
  minResponses: number;
}

const two = (n: number) => String(n).padStart(2, '0');
/** The reader's own calendar day of an instant, as a date field holds it. */
const dayOf = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const instant = (day: string, time: string) => (day ? new Date(`${day}T${time}`).toISOString() : null);

/** A survey's name, the days it takes answers and how many answers open its results. */
export function SurveyEditDialog({ survey, onClose, onSaved }: { survey: EditedSurvey; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const s = t.surveyResults;
  const write = useAdminWrite();
  const language = new Intl.DisplayNames([useLocale()], { type: 'language' });
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);
  const [title, setTitle] = useState<Partial<Record<Locale, string>>>((survey.title ?? {}) as Partial<Record<Locale, string>>);
  const [opens, setOpens] = useState(dayOf(survey.opensAt));
  const [closes, setCloses] = useState(dayOf(survey.closesAt));
  const [floor, setFloor] = useState(String(survey.minResponses));
  const [saving, setSaving] = useState(false);
  const named = locales.some((l) => title[l]?.trim());

  const save = async () => {
    setSaving(true);
    try {
      const res = await write(`/api/admin/surveys/${survey.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: Object.fromEntries(locales.flatMap((l) => (title[l]?.trim() ? [[l, title[l]!.trim()]] : []))),
          // An untouched day keeps the instant it was stored with. The last day counts in full.
          ...(opens !== dayOf(survey.opensAt) ? { opensAt: instant(opens, '00:00:00') } : {}),
          ...(closes !== dayOf(survey.closesAt) ? { closesAt: instant(closes, '23:59:59') } : {}),
          minResponses: Number(floor),
        }),
      });
      // Refused: the dialog stays open with what was typed.
      if (!res.ok) return;
      onClose();
      onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="survey-edit-title" tabIndex={-1} className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 dark:bg-gray-900" data-testid="survey-edit">
        <h2 id="survey-edit-title" className="mb-4 text-lg font-bold text-gray-900 dark:text-gray-100">{s.editSurvey}</h2>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {locales.map((l) => (
            <Input
              key={l}
              id={`survey-title-${l}`}
              label={`${s.editName}: ${language.of(l) ?? l}`}
              value={title[l] ?? ''}
              maxLength={500}
              onChange={(e) => setTitle({ ...title, [l]: e.target.value })}
              data-testid={`survey-title-${l}`}
            />
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input id="survey-opens" type="date" label={s.editOpens} hint={s.editOpensHint} value={opens} max={closes || undefined} onChange={(e) => setOpens(e.target.value)} data-testid="survey-opens" />
            <Input id="survey-closes" type="date" label={s.editCloses} hint={s.editClosesHint} value={closes} min={opens || undefined} onChange={(e) => setCloses(e.target.value)} data-testid="survey-closes" />
          </div>
          <Input id="survey-floor" type="number" required min={SURVEY_MIN_RESPONSES} max={1000} step={1} label={s.editFloor} hint={s.editFloorHint} value={floor} onChange={(e) => setFloor(e.target.value)} data-testid="survey-floor" />
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose}>{t.common.cancel}</Button>
            <Button type="submit" loading={saving} disabled={!named} data-testid="survey-edit-save">{t.common.save}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
