'use client';

import { focusFirstInvalid } from '@/lib/focusInvalid';
import { useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/i18n/client';
import { FormFieldInput, fieldError, localized, type RenderedField } from '@/components/forms/FormFieldInput';
import type { FormSurface } from '@/lib/forms/definitionRule';
import type { LocalizedText } from '@/lib/forms/schema';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

// The admin-defined questions of one surface, inside a form that already
// exists (#1803). ONE renderer for every surface: the host form owns its own
// fields and its submit button; this adds the published questions for the
// caller's role and saves the caller's own answers through
// PUT /api/forms/responses, which runs the same validateResponse().
//
// When no form is published for the surface the hook stays empty and the
// component renders nothing — the host form is exactly what it was before.

interface ActiveForm {
  id: string;
  key: string;
  title: LocalizedText | null;
  fields: RenderedField[];
}

export interface DynamicFieldsState {
  forms: ActiveForm[];
  answers: Record<string, Record<string, unknown>>;
  setAnswer: (formKey: string, fieldKey: string, value: unknown) => void;
  showErrors: boolean;
  /** The questions or the stored answers could not be read (#4208); `reload()` asks again. */
  loadFailed: boolean;
  reload: () => void;
  /**
   * Client-side check with the shared validator; reveals the messages. False
   * while the stored answers are unknown: `save()` sends every field, so it
   * would write blanks over them.
   */
  validate: () => boolean;
  /** Save every form's answers; null on success, else the API's code. */
  save: () => Promise<string | null>;
  /** The answers as a public form posts them, inside its own request (`formAnswers`). */
  payload: () => { definitionId: string; answers: Record<string, unknown> }[];
}

/**
 * `publicQuery` switches to a PUBLIC page (no account yet, #1803): the
 * questions come from `/api/forms/public?<publicQuery>`, nothing is read back,
 * and the host posts `payload()` with its own request instead of calling `save()`.
 */
export function useDynamicFields(surface: FormSurface, opts: { publicQuery?: string } = {}): DynamicFieldsState {
  const { publicQuery } = opts;
  const [forms, setForms] = useState<ActiveForm[]>([]);
  const [answers, setAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [showErrors, setShowErrors] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    void Promise.all([
      loadJson<{ forms?: ActiveForm[] }>(publicQuery ? `/api/forms/public?${publicQuery}` : `/api/forms/active?surface=${surface}`),
      publicQuery
        ? Promise.resolve({ state: 'closed' } as const)
        : loadJson<{ answers?: Record<string, Record<string, unknown>> }>(`/api/forms/responses?surface=${surface}`),
    ]).then(([asked, stored]) => {
      if (!live) return;
      setLoadFailed(asked.state === 'failed' || stored.state === 'failed');
      if (asked.state === 'failed' || stored.state === 'failed') return;
      setForms(asked.state === 'ok' && Array.isArray(asked.data.forms) ? asked.data.forms : []);
      setAnswers(stored.state === 'ok' && stored.data.answers && typeof stored.data.answers === 'object' ? stored.data.answers : {});
    });
    return () => {
      live = false;
    };
  }, [surface, publicQuery, attempt]);

  const setAnswer = useCallback((formKey: string, fieldKey: string, value: unknown) => {
    setAnswers((prev) => ({ ...prev, [formKey]: { ...prev[formKey], [fieldKey]: value } }));
  }, []);

  const validate = useCallback(() => {
    setShowErrors(true);
    // A public form stores nothing yet, and its own request is validated by the server.
    const ok = !(loadFailed && !publicQuery)
      && forms.every((f) => f.fields.every((field) => !fieldError(field, answers[f.key]?.[field.key])));
    if (!ok) focusFirstInvalid();
    return ok;
  }, [forms, answers, loadFailed, publicQuery]);

  const save = useCallback(async () => {
    for (const form of forms) {
      // Every asked field is sent, a cleared one as null — so clearing an
      // optional answer removes it rather than leaving the old one standing.
      const body = Object.fromEntries(form.fields.map((f) => [f.key, answers[form.key]?.[f.key] ?? null]));
      const res = await sendRequest('/api/forms/responses', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definitionId: form.id, answers: body }),
      });
      if (!res.ok) return ((await res.json().catch(() => ({}))) as { code?: string }).code ?? 'error';
    }
    return null;
  }, [forms, answers]);

  const payload = useCallback(
    () => forms.map((form) => ({ definitionId: form.id, answers: Object.fromEntries(form.fields.map((f) => [f.key, answers[form.key]?.[f.key] ?? null])) })),
    [forms, answers],
  );

  return { forms, answers, setAnswer, showErrors, loadFailed, reload, validate, save, payload };
}

export function DynamicFields({ state, testIdPrefix = 'custom-field' }: { state: DynamicFieldsState; testIdPrefix?: string }) {
  const t = useT();
  const locale = useLocale();
  if (state.loadFailed) return <LoadErrorLine onRetry={state.reload} testId="dynamic-fields-load-error" />;
  if (state.forms.length === 0) return null;
  return (
    <div className="space-y-6" data-testid="dynamic-fields">
      {state.forms.map((form) => (
        <fieldset key={form.id} className="space-y-4 border-t border-gray-200 pt-4 dark:border-gray-700">
          <legend className="text-sm font-semibold text-gray-900 dark:text-gray-100">{localized(form.title, locale) || t.dynamicFields.heading}</legend>
          {form.fields.map((field) => (
            <FormFieldInput
              key={field.key}
              field={field}
              value={state.answers[form.key]?.[field.key]}
              onChange={(v) => state.setAnswer(form.key, field.key, v)}
              showError={state.showErrors}
              testIdPrefix={testIdPrefix}
            />
          ))}
        </fieldset>
      ))}
    </div>
  );
}
