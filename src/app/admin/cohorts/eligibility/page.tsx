'use client';

import { fieldKeys } from '@/components/ui/fieldKeys';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useLocale, useT } from '@/i18n/client';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { operatorsFor } from '@/lib/eligibilityRule';
import { matchesSearch } from '@/lib/searchText';
import { interpolate } from '@/lib/interpolate';

// The programme eligibility builder (#1945): one scope at a time — the whole
// organisation, or one programme (a Cohort row). Every rule is server-side
// (src/lib/eligibilityRule.ts, enforced by POST /api/mentorship, the apply form,
// SSO JIT and the matching loaders); this page only renders what the API
// answers. The "who does this admit?" line is a dry run against the current
// roster, recomputed for the draft before anything is saved.

interface Rule {
  id: string;
  programId: string | null;
  effect: 'ALLOW' | 'DENY';
  attribute: string;
  operator: string;
  value: unknown;
  priority: number;
  active: boolean;
  // MENTEE | MENTOR | BOTH (#3423); older rows read MENTEE.
  appliesTo?: string;
}
interface Attr { key: string; labelEn: string; labelTr: string; labelDe: string; type: string; options?: unknown }
interface Program { id: string; name: string; eligibilityMode: string }
interface Scope {
  orgMode: string;
  program: Program | null;
  programs: Program[];
  rules: Rule[];
  inheritedRules: Rule[];
  fields: string[];
  operators: string[];
  attributes: Attr[];
  /** What people have in each field, most common first; empty for the administrator of one programme. */
  values?: Record<string, string[]>;
}

// `picked` are values chosen from the ones on offer (a value may hold a comma);
// `value` is what was typed, or true/false for "is set".
const EMPTY_DRAFT = { effect: 'ALLOW', attribute: 'department', operator: 'IN', value: '', picked: [] as string[], priority: 0, appliesTo: 'MENTEE' };
const CHOICES_SHOWN = 24;
const isList = (operator: string) => operator === 'IN' || operator === 'NOT_IN';

const inputClass = 'rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900';

// useSearchParams() needs a Suspense boundary to prerender.
export default function EligibilityPageShell() {
  return (
    <Suspense>
      <EligibilityPage />
    </Suspense>
  );
}

function EligibilityPage() {
  const t = useT();
  const confirm = useConfirm();
  const e = t.eligibility;
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const programId = params.get('programId');
  const [scope, setScope] = useState<Scope | null>(null);
  const [failed, setFailed] = useState(false);
  const [mode, setMode] = useState('OPEN');
  const [preview, setPreview] = useState<{ total: number; admitted: number; mentors?: { total: number; admitted: number } } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState(EMPTY_DRAFT);
  useUnsavedChanges(editing ? draft !== opened : draft.picked.length > 0 || (draft.operator !== 'EXISTS' && draft.value.trim() !== ''));

  const api = `/api/admin/eligibility${programId ? `?programId=${encodeURIComponent(programId)}` : ''}`;
  const load = useCallback(async () => {
    setFailed(false);
    const got = await loadJson<Scope>(api);
    if (got.state !== 'ok') { setFailed(true); return; }
    const data = got.data;
    setScope(data);
    setMode(programId ? data.program?.eligibilityMode ?? 'OPEN' : data.orgMode);
  }, [api, programId]);
  useEffect(() => {
    load();
  }, [load]);

  const savedMode = programId ? scope?.program?.eligibilityMode ?? 'OPEN' : scope?.orgMode ?? 'OPEN';
  const fixed = scope?.attributes.some((a) => `attr:${a.key}` === draft.attribute && a.type === 'SELECT') ?? false;
  const draftValue = useMemo(() => {
    if (draft.operator === 'EXISTS') return draft.value !== 'false';
    // A fixed list takes only what it offers; what is typed there searches it.
    if (fixed) return isList(draft.operator) ? draft.picked : draft.picked[0] ?? '';
    if (isList(draft.operator)) return [...new Set([...draft.picked, ...draft.value.split(',').map((v) => v.trim()).filter(Boolean)])];
    return draft.picked[0] ?? draft.value.trim();
  }, [draft, fixed]);
  const draftValid = draft.operator === 'EXISTS' || (Array.isArray(draftValue) ? draftValue.length > 0 : draftValue !== '');

  const ruleBody = useMemo(
    () => ({ effect: draft.effect, attribute: draft.attribute, operator: draft.operator, value: draftValue, priority: draft.priority, appliesTo: draft.appliesTo }),
    [draft, draftValue],
  );

  // The dry run: the scope's saved rules, the pending mode and — when filled
  // in — the rule about to be added. Debounced; it reads, never writes.
  useEffect(() => {
    if (!scope) return;
    const rules = [
      ...scope.rules.filter((r) => r.id !== editing).map((r) => ({ effect: r.effect, attribute: r.attribute, operator: r.operator, value: r.value, priority: r.priority, active: r.active, appliesTo: r.appliesTo ?? 'MENTEE' })),
      ...(draftValid ? [ruleBody] : []),
    ];
    const handle = setTimeout(async () => {
      const res = await sendRequest('/api/admin/eligibility/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ programId, mode, rules }),
      });
      setPreview(res.ok ? await res.json() : null);
    }, 300);
    return () => clearTimeout(handle);
  }, [scope, mode, ruleBody, draftValid, programId, editing]);

  const labelOf = (attribute: string) => {
    if (attribute.startsWith('attr:')) {
      const a = scope?.attributes.find((x) => `attr:${x.key}` === attribute);
      return a ? attributeLabel(a, locale) : e.attributeGone.replace('{key}', attribute.slice(5));
    }
    return (e.fields as Record<string, string>)[attribute] ?? attribute;
  };
  const opLabel = (op: string) => (e.operators as Record<string, string>)[op] ?? op;
  const valueText = (r: Rule) => (typeof r.value === 'boolean' ? (r.value ? e.yes : e.no) : Array.isArray(r.value) ? r.value.join(', ') : String(r.value));

  const call = async (init: RequestInit, url = '/api/admin/eligibility') => {
    setBusy(true);
    setError('');
    try {
      const res = await sendRequest(url, { headers: { 'Content-Type': 'application/json' }, ...init });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError((e.errors as Record<string, string>)[body.code] ?? e.errors.generic);
        return false;
      }
      await load();
      return true;
    } finally {
      setBusy(false);
    }
  };

  const addRule = async () => {
    const ok = editing
      ? await call({ method: 'PATCH', body: JSON.stringify({ ruleId: editing, rule: ruleBody }) })
      : await call({ method: 'POST', body: JSON.stringify({ programId, ...ruleBody }) });
    if (!ok) return;
    setDraft((d) => (editing ? EMPTY_DRAFT : { ...d, value: '', picked: [] }));
    setEditing(null);
  };

  const attributeOf = (attribute: string) => scope?.attributes.find((a) => `attr:${a.key}` === attribute);
  const choicesOf = (attribute: string): string[] => {
    const a = attributeOf(attribute);
    if (a?.type !== 'SELECT') return scope?.values?.[attribute] ?? [];
    return Array.isArray(a.options) ? a.options.filter((o): o is string => typeof o === 'string') : [];
  };

  const edit = (r: Rule) => {
    const stored = typeof r.value === 'boolean' ? [] : (Array.isArray(r.value) ? r.value : [r.value]).map(String);
    // A stored value may hold a comma, so it is shown as chosen, never as typed text.
    const typed = ['GTE', 'LTE'].includes(r.operator) || ['NUMBER', 'DATE'].includes(attributeOf(r.attribute)?.type ?? '');
    const was = {
      effect: r.effect,
      attribute: r.attribute,
      operator: r.operator,
      value: typeof r.value === 'boolean' ? String(r.value) : typed ? stored[0] ?? '' : '',
      picked: typed ? [] : stored,
      priority: r.priority,
      appliesTo: r.appliesTo ?? 'MENTEE',
    };
    setDraft(was);
    setOpened(was);
    setEditing(r.id);
    setError('');
    document.getElementById('eligibility-form')?.scrollIntoView({ block: 'center' });
  };
  const stopEditing = () => { setEditing(null); setDraft(EMPTY_DRAFT); setError(''); };

  const choices = choicesOf(draft.attribute);
  const typedPart = (draft.value.split(',').pop() ?? '').trim();
  // What is chosen always shows, even a value nobody has any more.
  const found = choices.filter((v) => !draft.picked.includes(v) && (!typedPart || matchesSearch(typedPart, [v])));
  const offered = [...draft.picked, ...found.slice(0, CHOICES_SHOWN)];
  const asksValue = draft.operator !== 'EXISTS' && !['NUMBER', 'DATE'].includes(attributeOf(draft.attribute)?.type ?? '') && !['GTE', 'LTE'].includes(draft.operator);
  const toggle = (value: string) => {
    const on = draft.picked.includes(value);
    if (!isList(draft.operator)) return setDraft({ ...draft, picked: on ? [] : [value], value: '' });
    // The half-typed word was the search for this value.
    const rest = draft.value.includes(',') ? draft.value.slice(0, draft.value.lastIndexOf(',') + 1) : '';
    setDraft({ ...draft, picked: on ? draft.picked.filter((v) => v !== value) : [...draft.picked, value], value: on ? draft.value : rest });
  };
  const operators = (() => {
    const fitting: string[] = operatorsFor(attributeOf(draft.attribute)?.type);
    return fitting.includes(draft.operator) ? fitting : [...fitting, draft.operator];
  })();

  const deleteRule = async (r: Rule) => {
    if (!(await confirm({ message: interpolate(e.deleteConfirm, { attribute: labelOf(r.attribute), active: e.active }), confirmLabel: t.common.delete, danger: true }))) return;
    if (editing === r.id) stopEditing();
    await call({ method: 'DELETE' }, `/api/admin/eligibility?ruleId=${encodeURIComponent(r.id)}`);
  };

  const ruleRow = (r: Rule, editable: boolean) => (
    <tr role="row" key={r.id} data-testid={`eligibility-rule-${r.id}`} className="border-t border-gray-100 dark:border-gray-800">
      <td role="cell" className="py-1.5 pr-3">
        <Badge variant={r.effect === 'ALLOW' ? 'success' : 'danger'}>{r.effect === 'ALLOW' ? e.allow : e.deny}</Badge>
      </td>
      <td role="cell" data-label={e.appliesTo} className="py-1.5 pr-3" data-testid={`eligibility-rule-target-${r.id}`}>{(e.targets as Record<string, string>)[r.appliesTo ?? 'MENTEE'] ?? r.appliesTo}</td>
      <td role="cell" data-label={e.attribute} className="py-1.5 pr-3">{labelOf(r.attribute)}</td>
      <td role="cell" data-label={e.operator} className="py-1.5 pr-3">{opLabel(r.operator)}</td>
      <td role="cell" data-label={e.value} className="py-1.5 pr-3 break-all">{valueText(r)}</td>
      <td role="cell" data-label={e.priority} className="py-1.5 pr-3">{r.priority}</td>
      <td role="cell" data-label={e.active} className="py-1.5 pr-3">
        {editable ? (
          <input
            type="checkbox"
            aria-label={e.active}
            checked={r.active}
            disabled={busy}
            onChange={(ev) => call({ method: 'PATCH', body: JSON.stringify({ ruleId: r.id, active: ev.target.checked }) })}
          />
        ) : r.active ? e.yes : e.no}
      </td>
      <td role="cell" className="py-1.5 text-right">
        {editable && (
          <span className="inline-flex gap-1">
          <button type="button" aria-label={interpolate(e.editRule, { attribute: labelOf(r.attribute) })} title={t.common.edit} disabled={busy} className="p-1.5 text-gray-400 hover:text-blue-600" data-testid={`eligibility-edit-${r.id}`} onClick={() => edit(r)}>
            <Pencil className="h-4 w-4" />
          </button>
          <button type="button" aria-label={t.common.delete} title={t.common.delete} disabled={busy} className="p-1.5 text-gray-400 hover:text-red-600" onClick={() => deleteRule(r)}>
            <Trash2 className="h-4 w-4" />
          </button>
          </span>
        )}
      </td>
    </tr>
  );

  const table = (rules: Rule[], editable: boolean, testId: string) => (
    <table role="table" className="stack-table w-full text-sm" data-testid={testId}>
      <thead role="rowgroup">
        <tr role="row" className="text-left text-xs text-gray-500">
          <th role="columnheader" className="py-1 pr-3">{e.effect}</th>
          <th role="columnheader" className="py-1 pr-3">{e.appliesTo}</th>
          <th role="columnheader" className="py-1 pr-3">{e.attribute}</th>
          <th role="columnheader" className="py-1 pr-3">{e.operator}</th>
          <th role="columnheader" className="py-1 pr-3">{e.value}</th>
          <th role="columnheader" className="py-1 pr-3">{e.priority}</th>
          <th role="columnheader" className="py-1 pr-3">{e.active}</th>
          <td role="cell" />
        </tr>
      </thead>
      <tbody role="rowgroup">{rules.map((r) => ruleRow(r, editable))}</tbody>
    </table>
  );

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/cohorts" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-blue-600">
          <ArrowLeft className="h-4 w-4" /> {e.back}
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900 dark:text-gray-100">{e.title}</h1>
        <p className="mt-1 text-gray-500">{e.subtitle}</p>
      </div>

      <Card>
        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          {e.scope}
          <select
            data-testid="eligibility-scope"
            className={`${inputClass} max-w-sm`}
            value={programId ?? ''}
            onChange={(ev) => router.push(ev.target.value ? `/admin/cohorts/eligibility?programId=${encodeURIComponent(ev.target.value)}` : '/admin/cohorts/eligibility')}
          >
            <option value="">{e.orgWide}</option>
            {scope?.programs.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      </Card>

      {/* Without the saved rules the form would start from a guess. */}
      {failed ? <LoadErrorCard onRetry={() => void load()} /> : <>
      <Card>
        <CardHeader><CardTitle>{e.modeTitle}</CardTitle></CardHeader>
        <div className="space-y-2 text-sm">
          {(['OPEN', 'RULES'] as const).map((m) => (
            <label key={m} className="flex items-start gap-2">
              <input type="radio" name="eligibility-mode" data-testid={`eligibility-mode-${m}`} checked={mode === m} onChange={() => setMode(m)} className="mt-1" />
              <span>
                {m === 'OPEN' ? e.modeOpen : e.modeRules}
                <span className="block text-xs text-gray-500">{m === 'OPEN' ? e.modeOpenHint : e.modeRulesHint}</span>
              </span>
            </label>
          ))}
          {programId && scope?.orgMode === 'RULES' && <p className="text-xs text-amber-700 dark:text-amber-400">{e.orgGated}</p>}
          <Button type="button" size="sm" data-testid="eligibility-mode-save" disabled={busy || mode === savedMode} onClick={() => call({ method: 'PATCH', body: JSON.stringify({ programId, mode }) })}>
            {e.saveMode}
          </Button>
        </div>
      </Card>

      <Card>
        <CardHeader><CardTitle>{e.rulesTitle}</CardTitle></CardHeader>
        {programId && scope && scope.inheritedRules.length > 0 && (
          <div className="mb-4">
            <p className="mb-1 text-xs font-medium text-gray-500">{e.inherited}</p>
            {table(scope.inheritedRules, false, 'eligibility-inherited')}
          </div>
        )}
        {scope && scope.rules.length === 0 ? (
          <p className="text-sm text-gray-500" data-testid="eligibility-empty">{e.none}</p>
        ) : (
          scope && table(scope.rules, true, 'eligibility-rules')
        )}

        <div id="eligibility-form" onKeyDown={fieldKeys} className="mt-4 flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
            {e.effect}
            <select data-testid="eligibility-effect" className={inputClass} value={draft.effect} onChange={(ev) => setDraft({ ...draft, effect: ev.target.value })}>
              <option value="ALLOW">{e.allow}</option>
              <option value="DENY">{e.deny}</option>
            </select>
          </label>
          <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
            {e.appliesTo}
            <select data-testid="eligibility-applies-to" className={inputClass} value={draft.appliesTo} onChange={(ev) => setDraft({ ...draft, appliesTo: ev.target.value })}>
              {(['MENTEE', 'MENTOR', 'BOTH'] as const).map((k) => <option key={k} value={k}>{e.targets[k]}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
            {e.attribute}
            <select data-testid="eligibility-attribute" className={inputClass} value={draft.attribute} onChange={(ev) => setDraft({ ...draft, attribute: ev.target.value, operator: operatorsFor(attributeOf(ev.target.value)?.type).includes(draft.operator as never) ? draft.operator : operatorsFor(attributeOf(ev.target.value)?.type)[0], value: '', picked: [] })}>
              {scope?.fields.map((f) => <option key={f} value={f}>{labelOf(f)}</option>)}
              {scope?.attributes.map((a) => <option key={a.key} value={`attr:${a.key}`}>{attributeLabel(a, locale)}</option>)}
            </select>
          </label>
          <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
            {e.operator}
            <select data-testid="eligibility-operator" className={inputClass} value={draft.operator} onChange={(ev) => setDraft({ ...draft, operator: ev.target.value, value: '', picked: isList(ev.target.value) || ev.target.value === 'EQUALS' ? draft.picked.slice(0, isList(ev.target.value) ? undefined : 1) : [] })}>
              {operators.map((o) => <option key={o} value={o}>{opLabel(o)}</option>)}
            </select>
          </label>
          {draft.operator === 'EXISTS' ? (
            <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
              {e.value}
              <select data-testid="eligibility-value" className={inputClass} value={draft.value || 'true'} onChange={(ev) => setDraft({ ...draft, value: ev.target.value })}>
                <option value="true">{e.yes}</option>
                <option value="false">{e.no}</option>
              </select>
            </label>
          ) : !asksValue ? (
            <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
              {e.value}
              <input
                data-testid="eligibility-value"
                type={attributeOf(draft.attribute)?.type === 'DATE' ? 'date' : 'text'}
                inputMode={attributeOf(draft.attribute)?.type === 'DATE' ? undefined : 'decimal'}
                className={inputClass}
                value={draft.value}
                onChange={(ev) => setDraft({ ...draft, value: ev.target.value })}
              />
            </label>
          ) : null}
          <label className="flex flex-col text-xs text-gray-600 dark:text-gray-300">
            {e.priority}
            <input
              data-testid="eligibility-priority"
              type="number"
              className={`${inputClass} w-20`}
              value={draft.priority}
              onChange={(ev) => setDraft({ ...draft, priority: Number(ev.target.value) || 0 })}
            />
          </label>
          {asksValue && (
            <div role="group" aria-label={e.value} className="basis-full space-y-2" data-testid="eligibility-values">
              {offered.length > 0 && (
                <>
                  <p className="text-xs text-gray-600 dark:text-gray-300">{fixed ? e.valuesPick : isList(draft.operator) ? e.valuesMany : e.valuesOne}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {offered.map((v) => {
                      const on = draft.picked.includes(v);
                      return (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(v)}
                          className={`max-w-full truncate rounded-full border px-3 py-1 text-sm ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 text-gray-700 hover:border-blue-500 dark:border-gray-700 dark:text-gray-300'}`}
                        >
                          {v}
                        </button>
                      );
                    })}
                  </div>
                  {found.length > CHOICES_SHOWN && <p className="text-xs text-gray-500">{interpolate(e.valuesMore, { n: found.length - CHOICES_SHOWN })}</p>}
                </>
              )}
              {(!fixed || choices.length > CHOICES_SHOWN) && (
                <label className="flex max-w-sm flex-col text-xs text-gray-600 dark:text-gray-300">
                  {fixed ? e.valuesSearch : isList(draft.operator) ? e.valuesOther : e.value}
                  <input
                    data-testid="eligibility-value"
                    className={inputClass}
                    value={draft.value}
                    placeholder={!fixed && isList(draft.operator) ? e.listPlaceholder : ''}
                    onChange={(ev) => setDraft({ ...draft, value: ev.target.value, picked: fixed || isList(draft.operator) ? draft.picked : [] })}
                  />
                </label>
              )}
            </div>
          )}
          <Button type="button" size="sm" data-enter data-testid="eligibility-add" loading={busy} disabled={!draftValid} onClick={addRule}>
            {editing ? e.saveRule : e.add}
          </Button>
          {editing && <Button type="button" size="sm" variant="outline" data-escape onClick={stopEditing}>{t.common.cancel}</Button>}
        </div>
        {error && <p className="mt-2 text-xs text-red-600" role="alert">{error}</p>}
        <p className="mt-2 text-xs text-gray-500">{e.precedence}</p>
      </Card>

      <Card>
        <p data-testid="eligibility-preview" className="text-sm text-gray-800 dark:text-gray-200">
          {preview ? e.preview.replace('{admitted}', String(preview.admitted)).replace('{total}', String(preview.total)) : e.previewPending}
        </p>
        {preview?.mentors && (
          <p data-testid="eligibility-preview-mentors" className="mt-1 text-sm text-gray-800 dark:text-gray-200">
            {e.previewMentors.replace('{admitted}', String(preview.mentors.admitted)).replace('{total}', String(preview.mentors.total))}
          </p>
        )}
        <p className="mt-1 text-xs text-gray-500">{e.mentorRulesHint}</p>
      </Card>
      </>}
    </div>
  );
}
