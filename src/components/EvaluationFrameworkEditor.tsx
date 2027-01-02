'use client';

// The org's competency framework, editable without a code change (#822).
//
// Two rubrics — what a mentor scores a mentee on, and what a mentee scores a
// mentor on — each a list of criteria with a stable key and a label per
// language. An org that has not touched this sees the built-in four in each
// list and keeps them until it saves something of its own; emptying a list puts
// the built-ins back.

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useT } from '@/i18n/client';
import { firstText, keyFrom } from '@/lib/technicalKey';
import { locales, type Locale } from '@/i18n/config';
import { EVALUATION_SCOPES, type EvaluationScope } from '@/lib/evaluation';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError, shownMessage } from '@/lib/apiFailure';
import { May } from '@/lib/adminTierClient';
import { useBasedSave } from '@/hooks/useBasedSave';

interface Row {
  key: string;
  labels: Partial<Record<Locale, string>>;
  // Built-in rows arrive with no labels of their own; their wording comes from
  // the dictionary until an admin edits them into the tenant's own framework.
  builtIn: boolean;
}

type ScopeState = { isCustom: boolean; rows: Row[]; base?: string };

export function EvaluationFrameworkEditor() {
  const t = useT();
  const locale = useLocale();
  const [state, setState] = useState<Record<EvaluationScope, ScopeState>>({
    MENTEE: { isCustom: false, rows: [] },
    MENTOR: { isCustom: false, rows: [] },
  });
  const saveBased = useBasedSave();
  const [saving, setSaving] = useState<EvaluationScope | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const builtInLabel = (key: string) => (t.evaluation.criteria as Record<string, string>)[key] ?? key;

  // Saving a list that did not load would retire every criterion.
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');

  // `only`: after a save, the list that was saved. The other one may hold edits
  // of its own that nobody has saved yet.
  const load = useCallback(async (only?: EvaluationScope) => {
    const got = await loadJson<{ scopes: Record<string, { isCustom?: boolean; base?: string; criteria?: { key: string; labels: Record<string, string> | null }[] } | undefined> }>('/api/admin/evaluation-templates');
    // A reload after a save that failed keeps what is on the screen: it was just stored.
    if (got.state !== 'ok') return setLoaded((was) => (was === 'ready' ? was : 'failed'));
    const { scopes } = got.data;
    const next = {} as Record<EvaluationScope, ScopeState>;
    for (const scope of EVALUATION_SCOPES) {
      const s = scopes[scope];
      next[scope] = {
        isCustom: !!s?.isCustom,
        base: s?.base,
        rows: (s?.criteria ?? []).map((c: { key: string; labels: Record<string, string> | null }) => ({
          key: c.key,
          labels: c.labels ?? {},
          builtIn: !c.labels,
        })),
      };
    }
    setState((was) => (only ? { ...was, [only]: next[only] } : next));
    setLoaded('ready');
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const patchRow = (scope: EvaluationScope, i: number, patch: Partial<Row>) =>
    setState((p) => ({
      ...p,
      [scope]: { ...p[scope], rows: p[scope].rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) },
    }));

  const removeRow = (scope: EvaluationScope, i: number) =>
    setState((p) => ({ ...p, [scope]: { ...p[scope], rows: p[scope].rows.filter((_, j) => j !== i) } }));

  const addRow = (scope: EvaluationScope) =>
    setState((p) => ({ ...p, [scope]: { ...p[scope], rows: [...p[scope].rows, { key: '', labels: {}, builtIn: false }] } }));

  const save = async (scope: EvaluationScope) => {
    setSaving(scope);
    setError(null);
    setFlash(null);
    try {
      // A built-in row the admin never edited is sent with the dictionary
      // wording in every language — the moment a framework becomes the org's
      // own, its labels have to live in the org's own data.
      // A new one is named after its text; the same text as a retired one brings that back.
      const taken = state[scope].rows.map((r) => r.key).filter(Boolean);
      const named = state[scope].rows.flatMap((r) => {
        if (r.key) return [r];
        const text = firstText(r.labels);
        if (!text) return [];
        const key = keyFrom(text, taken) || keyFrom('criterion', taken);
        taken.push(key);
        return [{ ...r, key }];
      });
      const criteria = named
        .map((r, i) => ({
          key: r.key,
          labels: r.builtIn && !Object.values(r.labels).some((v) => v?.trim())
            ? Object.fromEntries(locales.map((l) => [l, builtInLabel(r.key)]))
            : Object.fromEntries(
                Object.entries(r.labels)
                  .filter(([, v]) => v?.trim())
                  .map(([l, v]) => [l, v!.trim()])
              ),
          order: i,
        }));
      const res = await saveBased('/api/admin/evaluation-templates', { scope, criteria }, state[scope].base);
      if (!res) return;
      const data = await res.json();
      if (!res.ok) throw new ShownError(adminFailure(res, data, t));
      setFlash(t.settings.saved);
      await load(scope);
    } catch (e) {
      setError(shownMessage(e, t.common.error));
    } finally {
      setSaving(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.evaluationFramework.title}</CardTitle>
      </CardHeader>
      <p className="text-sm text-gray-500 mb-4">{t.evaluationFramework.subtitle}</p>
      {flash && <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">{flash}</div>}
      {error && <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}

      {loaded === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="framework-load-error" />}
      {/* Closed while a save runs: the answer reloads the fields, so a word typed in between would vanish. */}
      <fieldset disabled={saving !== null} className="min-w-0 space-y-8">
        {EVALUATION_SCOPES.map((scope) => (
          <section key={scope} data-testid={`framework-${scope}`}>
            <div className="flex items-baseline justify-between gap-2 mb-2">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                {scope === 'MENTEE' ? t.evaluationFramework.onMentee : t.evaluationFramework.onMentor}
              </h3>
              <span className="text-xs text-gray-400">
                {state[scope].isCustom ? t.evaluationFramework.custom : t.evaluationFramework.builtIn}
              </span>
            </div>

            <div className="space-y-2">
              {state[scope].rows.map((row, i) => (
                <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="min-w-0 truncate text-sm font-medium text-gray-700 dark:text-gray-200">{row.builtIn ? builtInLabel(row.key) : row.labels[locale]?.trim() || firstText(row.labels) || i + 1}</span>
                    <May permission="org.settings.write"><button
                      type="button"
                      onClick={() => removeRow(scope, i)}
                      aria-label={t.evaluationFramework.remove}
                      title={t.evaluationFramework.remove}
                      className="-m-1 p-1.5 ml-auto text-gray-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button></May>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {locales.map((l) => (
                      <label key={l} className="text-xs text-gray-500">
                        {l.toUpperCase()}
                        <input
                          lang={l}
                          value={row.labels[l] ?? ''}
                          onChange={(e) => patchRow(scope, i, { labels: { ...row.labels, [l]: e.target.value } })}
                          placeholder={row.builtIn ? builtInLabel(row.key) : ''}
                          className="mt-0.5 block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-2 py-1 text-sm"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center gap-2">
              <May permission="org.settings.write"><Button type="button" size="sm" variant="secondary" onClick={() => addRow(scope)}>
                <Plus className="h-4 w-4" />
                {t.evaluationFramework.add}
              </Button>
              <Button
                type="button"
                size="sm"
                loading={saving === scope}
                disabled={loaded !== 'ready'}
                onClick={() => save(scope)}
                data-testid={`framework-save-${scope}`}
              >
                {t.common.save}
              </Button></May>
            </div>
            <p className="mt-2 text-xs text-gray-500">{t.evaluationFramework.retireHint}</p>
          </section>
        ))}
      </fieldset>
    </Card>
  );
}
