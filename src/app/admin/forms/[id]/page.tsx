'use client';

import { STICKY_SAVE } from '@/components/ui/stickyBar';
import { RecordTitle } from '@/components/RecordTitle';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { OptionsError } from '@/components/ui/OptionsError';
import { useListAttributes, type ListAttribute } from '@/components/admin/AttributeFilter';
import { useLocale, useT } from '@/i18n/client';
import { attributeLabel } from '@/lib/orgAttributesRule';
import { canFill, optionsWithoutPlace } from '@/lib/forms/attributeLink';
import { canBeMatchable, FORM_FIELD_TYPES, type FormFieldType } from '@/lib/forms/schema';
import { FORM_KEY_RE, liveVersion } from '@/lib/forms/definitionRule';
import { firstText, keyFrom } from '@/lib/technicalKey';
import { diffFields, missingLocales, proxyWarnings } from '@/lib/forms/builderRule';
import { locales as FORM_LOCALES } from '@/i18n/config';
import { localized, questionText } from '@/lib/forms/answerRule';
import { FormFieldInput, type RenderedField } from '@/components/forms/FormFieldInput';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { RecordMissing } from '@/components/ui/RecordMissing';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { EditableFields, May } from '@/lib/adminTierClient';
import { useBasedSave } from '@/hooks/useBasedSave';

// The form builder (#1802). Fields in order, EN/TR/DE side by side, options for
// choice types, the required and matchable toggles, and a live preview that
// renders through FormFieldInput — the component the real forms use — and
// validates with the shared validateResponse(). Every rule is the server's
// (src/lib/forms/definitions.ts): a disabled toggle here is a courtesy, the API
// refuses the same thing. Saving a published version makes version N+1.

type Loc = (typeof FORM_LOCALES)[number];
type Text = Partial<Record<Loc, string>>;
interface Option {
  value: string;
  labels: Text;
  auto?: boolean;
}
interface Field {
  id?: string | null;
  key: string;
  /** Not named by hand yet: the key follows the question's text until the first save. */
  auto?: boolean;
  type: FormFieldType;
  labels: Text;
  helpText: Text;
  options: Option[];
  required: boolean;
  matchable: boolean;
  attributeKey?: string | null;
  archivedAt?: string | null;
}
interface FormDef {
  id: string;
  key: string;
  version: number;
  title: Text | null;
  publishedAt: string | null;
  archivedAt: string | null;
  fields: Field[];
}

const CHOICE = (t: string) => t === 'SELECT' || t === 'MULTI_SELECT';
/** The choices of a field as the options of a question, written the same in every language until someone translates them. */
const asOptions = (a: ListAttribute) => a.options.map((o) => ({ value: o.slice(0, 80), labels: Object.fromEntries(FORM_LOCALES.map((l) => [l, o])) as Text }));
/** An option without a text yet. */
const newOption = (beside: readonly Option[]): Option => ({ value: keyFrom(`option_${beside.length + 1}`, beside.map((o) => o.value)), labels: {}, auto: true });
/** Still the one empty option a new choice starts with. */
const untouched = (f: Field) => f.options.every((o) => Object.keys(clean(o.labels)).length === 0);

/** The organisation's own field the answer also fills. Not drawn where no field takes this kind of answer. */
function FillsField({ field, index, of, onChange }: { field: Field; index: number; of: ReturnType<typeof useListAttributes>; onChange: (patch: Partial<Field>) => void }) {
  const F = useT().formsAdmin;
  const locale = useLocale();
  const fitting = of.items.filter((a) => canFill(field.type, a.type));
  const chosen = fitting.find((a) => a.key === field.attributeKey);
  if (fitting.length === 0 && !field.attributeKey) return null;
  const lost = chosen ? optionsWithoutPlace(field, chosen) : [];
  return (
    <div className="mt-3 max-w-md">
      <Select
        label={F.fills}
        value={field.attributeKey ?? ''}
        options={[
          { value: '', label: F.fillsNone },
          ...fitting.map((a) => ({ value: a.key, label: attributeLabel(a, locale) })),
          // Until the fields are read, the bare key.
          ...(field.attributeKey && !chosen ? [{ value: field.attributeKey, label: of.items.length > 0 ? F.fillsGone.replace('{key}', field.attributeKey) : field.attributeKey }] : []),
        ]}
        onChange={(e) => {
          const next = of.items.find((a) => a.key === e.target.value);
          onChange({ attributeKey: next?.key ?? null, ...(next?.type === 'SELECT' && untouched(field) ? { options: asOptions(next) } : {}) });
        }}
        data-testid={`builder-fills-${index}`}
      />
      <OptionsError of={[of]} />
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{F.fillsHint}</p>
      {lost.length > 0 && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400" data-testid={`builder-fills-lost-${index}`}>{F.fillsLost.replace('{options}', lost.join(', '))}</p>}
    </div>
  );
}

const clean = (x: Text): Text => Object.fromEntries(Object.entries(x).filter(([, v]) => typeof v === 'string' && v.trim())) as Text;

export default function FormBuilderPage() {
  const t = useT();
  const F = t.formsAdmin;
  const locale = useLocale();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [form, setForm] = useState<FormDef | null>(null);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false);
  const [fields, setFields] = useState<Field[]>([]);
  const [published, setPublished] = useState<Field[] | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [base, setBase] = useState<string>();
  const saveBased = useBasedSave();
  const [confirm, setConfirm] = useState(false);
  const [previewLocale, setPreviewLocale] = useState<Loc>('en');
  const [showErrors, setShowErrors] = useState(false);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});

  const attributes = useListAttributes('USER');

  const markSaved = useUnsavedChanges(form ? fields : null);

  const load = useCallback(async () => {
    const got = await loadJson<{ form: FormDef; base?: string }>(`/api/admin/forms/${id}`);
    setFailed(got.state === 'failed');
    setMissing(got.state === 'closed');
    if (got.state !== 'ok') return;
    const def = got.data.form;
    setForm(def);
    setBase(got.data.base);
    setFields(def.fields.filter((f) => !f.archivedAt).map((f) => ({ ...f, helpText: f.helpText ?? {}, options: f.options ?? [] })));
    markSaved();
    // The live version to diff a publish against, when it is another one.
    const list = await loadJson<{ forms: FormDef[] }>('/api/admin/forms');
    // Without the live version the publish question could not say what changes.
    if (list.state !== 'ok') { setForm(null); setFailed(true); return; }
    const live = liveVersion(list.data.forms.filter((x) => x.key === def.key));
    if (!live || live.id === def.id) { setPublished(null); return; }
    const published = await loadJson<{ form: FormDef }>(`/api/admin/forms/${live.id}`);
    if (published.state !== 'ok') { setForm(null); setFailed(true); return; }
    setPublished(published.data.form.fields);
  }, [id, markSaved]);
  useEffect(() => { load(); }, [load]);

  /** A question by its text; its technical name only while it has none. */
  const nameOf = (key: string) => {
    const field = fields.find((f) => f.key === key) ?? published?.find((f) => f.key === key);
    return (field && questionText(field, locale)) || key;
  };
  const errorText = (body: { code?: string; key?: string; fields?: { key: string }[] }) => {
    const tpl = F.errors[body.code as keyof typeof F.errors] ?? F.errors.generic;
    return tpl.replace('{key}', nameOf(body.key ?? '')).replace('{keys}', (body.fields ?? []).map((f) => nameOf(f.key)).join(', '));
  };

  const set = (i: number, patch: Partial<Field>) => setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: number) => setFields((fs) => {
    const j = i + d;
    if (j < 0 || j >= fs.length) return fs;
    const next = [...fs];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
  const addField = (type: FormFieldType) =>
    setFields((fs) => [...fs, { key: keyFrom(`field_${fs.length + 1}`, fs.map((f) => f.key)), auto: true, type, labels: {}, helpText: {}, options: CHOICE(type) ? [newOption([])] : [], required: false, matchable: false }]);
  const label = (i: number, l: Loc, text: string) => setFields((fs) => fs.map((f, j) => {
    if (j !== i) return f;
    const labels = { ...f.labels, [l]: text };
    return { ...f, labels, ...(f.auto && { key: keyFrom(firstText(labels), fs.filter((_, k) => k !== i).map((x) => x.key)) || f.key }) };
  }));
  const optionLabel = (i: number, oi: number, l: Loc, text: string) => setFields((fs) => fs.map((f, j) => (j !== i ? f : {
    ...f,
    options: f.options.map((o, k) => {
      if (k !== oi) return o;
      const labels = { ...o.labels, [l]: text };
      return { ...o, labels, ...(o.auto && { value: keyFrom(firstText(labels), f.options.filter((_, n) => n !== oi).map((x) => x.value)) || o.value }) };
    }),
  })));

  const payload = () => ({
    fields: fields.map((f) => ({
      ...(f.id ? { id: f.id } : {}),
      key: f.key,
      type: f.type,
      labels: clean(f.labels),
      helpText: Object.keys(clean(f.helpText)).length ? clean(f.helpText) : null,
      options: CHOICE(f.type) ? f.options.map((o) => ({ value: o.value, labels: clean(o.labels) })) : null,
      required: f.required,
      matchable: canBeMatchable(f) ? f.matchable : false,
      attributeKey: f.attributeKey || null,
    })),
  });

  /** Save; returns the id the edit now lives under (a new one when it became version N+1). */
  const save = async (): Promise<string | null> => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await saveBased(`/api/admin/forms/${id}`, payload(), base);
      if (!res) return null;
      const body = await res.json().catch(() => ({}));
      if (!res.ok) { setMessage({ ok: false, text: errorText(body) }); return null; }
      if (body.newVersion) {
        setMessage({ ok: true, text: F.savedNewVersion.replace('{n}', String(body.form.version)) });
        router.replace(`/admin/forms/${body.form.id}`);
        return body.form.id;
      }
      setMessage({ ok: true, text: F.saved });
      await load();
      return id;
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    setConfirm(false);
    const target = await save();
    if (!target) return;
    const res = await sendRequest(`/api/admin/forms/${target}/publish`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setMessage({ ok: false, text: errorText(body) }); return; }
    setMessage({ ok: true, text: `${F.live} ${F.version.replace('{n}', String(body.form.version))}` });
    if (target === id) await load();
  };

  // What publishing changes against the live version (#1802, builderRule.ts).
  const diff = useMemo(() => {
    if (!published) return null;
    const changes = diffFields(published, payload().fields);
    const keys = (c: 'added' | 'removed' | 'changed') => changes.filter((x) => x.change === c).map((x) => nameOf(x.key));
    return { added: keys('added'), removed: keys('removed'), changed: keys('changed') };
  }, [published, fields]); // eslint-disable-line react-hooks/exhaustive-deps
  // The same list the server refuses a publish over (missing_locales).
  const untranslated = useMemo(() => missingLocales(payload().fields), [fields]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed && !form) return <LoadErrorCard onRetry={() => void load()} />;
  if (missing) return <RecordMissing list="/admin/forms" />;
  if (!form) return <Card><SkeletonRows rows={4} /></Card>;
  const isPublished = !!form.publishedAt;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/forms" className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-blue-600"><ArrowLeft className="h-4 w-4" />{F.back}</Link>
        <RecordTitle name={form.key} />
        <h1 className="mt-2 flex flex-wrap items-center gap-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
          <code>{form.key}</code>
          <Badge variant={isPublished && !form.archivedAt ? 'success' : 'default'} data-testid="form-version-badge">{form.archivedAt ? F.retired : isPublished ? F.live : F.draft} {F.version.replace('{n}', String(form.version))}</Badge>
        </h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <EditableFields permission="content.write" className="min-w-0 space-y-4">
          {/* Closed while a save runs: the answer reloads the fields, so a word typed in between would vanish. */}
          <fieldset disabled={saving} className="min-w-0 space-y-4">
          {fields.map((f, i) => (
            <Card key={`${f.id ?? 'new'}-${i}`} data-testid={`builder-field-${i}`}>
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <div className="min-w-[10rem] flex-1">
                  <Select label={F.fieldType} value={f.type} onChange={(e) => set(i, { type: e.target.value as FormFieldType, matchable: false, attributeKey: null })} options={FORM_FIELD_TYPES.map((x) => ({ value: x, label: F.types[x] }))} disabled={!!f.id && isPublished} data-testid={`builder-type-${i}`} />
                </div>
                <May permission="content.write"><button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={F.moveUp} title={F.moveUp} className="p-2 text-gray-400 hover:text-blue-600 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === fields.length - 1} aria-label={F.moveDown} title={F.moveDown} className="p-2 text-gray-400 hover:text-blue-600 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                <button type="button" onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))} aria-label={F.remove} title={F.remove} className="p-2 text-gray-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></May>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {FORM_LOCALES.map((l) => (
                  <Input key={l} label={F.label.replace('{locale}', l.toUpperCase())} value={f.labels[l] ?? ''} maxLength={500} onChange={(e) => label(i, l, e.target.value)} id={`builder-label-${i}-${l}`} data-testid={`builder-label-${i}-${l}`} />
                ))}
                {FORM_LOCALES.map((l) => (
                  <Input key={`h-${l}`} id={`builder-help-${i}-${l}`} label={F.help.replace('{locale}', l.toUpperCase())} value={f.helpText[l] ?? ''} maxLength={500} onChange={(e) => set(i, { helpText: { ...f.helpText, [l]: e.target.value } })} />
                ))}
              </div>
              {proxyWarnings(f).length > 0 && (
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-800" role="note" data-testid={`builder-proxy-warning-${i}`}>
                  <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />{F.proxyWarning}
                </p>
              )}
              {CHOICE(f.type) && (
                <div className="mt-3 space-y-2">
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-200">{F.options}</p>
                  {f.options.map((o, oi) => (
                    <div key={oi} className="flex items-end gap-2">
                      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-3">
                      {FORM_LOCALES.map((l) => (
                        <Input key={l} label={F.optionLabel.replace('{locale}', l.toUpperCase())} value={o.labels[l] ?? ''} onChange={(e) => optionLabel(i, oi, l, e.target.value)} id={`builder-option-${i}-${oi}-${l}`} data-testid={`builder-option-${i}-${oi}-${l}`} />
                      ))}
                      </div>
                      <May permission="content.write"><button type="button" onClick={() => set(i, { options: f.options.filter((_, k) => k !== oi) })} disabled={f.options.length === 1} aria-label={F.removeOption} title={F.removeOption} className="p-2 text-gray-400 hover:text-red-600 disabled:opacity-30" data-testid={`builder-remove-option-${i}-${oi}`}><Trash2 className="h-4 w-4" aria-hidden /></button></May>
                    </div>
                  ))}
                  <May permission="content.write"><Button type="button" size="sm" variant="outline" onClick={() => set(i, { options: [...f.options, newOption(f.options)] })} data-testid={`builder-add-option-${i}`}>{F.addOption}</Button></May>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-4 text-sm text-gray-700 dark:text-gray-200">
                <label className="flex items-center gap-2"><input type="checkbox" checked={f.required} onChange={(e) => set(i, { required: e.target.checked })} data-testid={`builder-required-${i}`} />{F.required}</label>
                <label className="flex items-center gap-2" title={canBeMatchable(f) ? undefined : F.matchableText}>
                  <input type="checkbox" checked={canBeMatchable(f) && f.matchable} disabled={!canBeMatchable(f)} onChange={(e) => set(i, { matchable: e.target.checked })} data-testid={`builder-matchable-${i}`} />
                  {F.matchable}
                </label>
              </div>
              {!canBeMatchable(f) && <p className="mt-1 text-xs text-gray-500">{F.matchableText}</p>}
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-gray-500" data-testid={`builder-technical-${i}`}>{t.common.technicalNames}</summary>
                <p className="my-2 text-xs text-gray-500">{t.common.technicalHint}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input label={F.fieldKey} value={f.key} pattern={FORM_KEY_RE.source} onChange={(e) => set(i, { key: e.target.value.trim(), auto: false })} id={`builder-key-${i}`} data-testid={`builder-key-${i}`} disabled={!!f.id && isPublished} />
                  {CHOICE(f.type) && f.options.map((o, oi) => (
                    <Input key={oi} label={`${F.optionValue}: ${localized(o.labels, locale) || oi + 1}`} value={o.value} onChange={(e) => set(i, { options: f.options.map((x, k) => (k === oi ? { ...x, value: e.target.value.trim(), auto: false } : x)) })} id={`builder-option-${i}-${oi}-value`} data-testid={`builder-option-${i}-${oi}-value`} />
                  ))}
                </div>
              </details>
              <FillsField field={f} index={i} of={attributes} onChange={(patch) => set(i, patch)} />
            </Card>
          ))}
          <May permission="content.write"><Card>
            <CardHeader><CardTitle>{F.addField}</CardTitle></CardHeader>
            <div className="flex flex-wrap gap-2">
              {FORM_FIELD_TYPES.map((x) => <Button key={x} type="button" size="sm" variant="outline" onClick={() => addField(x)} data-testid={`builder-add-${x}`}>{F.types[x]}</Button>)}
            </div>
          </Card></May>
          {untranslated.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-400" data-testid="builder-missing-locales">
              {F.missingLocales.replace('{fields}', untranslated.map((m) => `${nameOf(m.key)} (${m.locales.map((l) => l.toUpperCase()).join(', ')})`).join('; '))}
            </p>
          )}
          <div className={`${STICKY_SAVE} rounded-lg px-3`}>
          {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-sm text-green-700' : 'text-sm text-red-600'} data-testid="builder-message">{message.text}</p>}
          <May permission="content.write"><div className="flex flex-wrap gap-2">
            <Button onClick={save} loading={saving} data-testid="builder-save">{F.save}</Button>
            <Button variant="outline" onClick={() => setConfirm(true)} disabled={saving || isPublished || untranslated.length > 0} data-testid="builder-publish">{F.publish}</Button>
          </div></May>
          </div>
        </fieldset></EditableFields>

        <div className="lg:sticky lg:top-4 lg:self-start">
          <Card data-testid="builder-preview">
            <CardHeader><CardTitle>{F.preview}</CardTitle></CardHeader>
            <p className="mb-3 text-sm text-gray-500">{F.previewHint}</p>
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <Select label={F.previewLocale} value={previewLocale} onChange={(e) => setPreviewLocale(e.target.value as Loc)} options={FORM_LOCALES.map((l) => ({ value: l, label: l.toUpperCase() }))} data-testid="builder-preview-locale" />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showErrors} onChange={(e) => setShowErrors(e.target.checked)} data-testid="builder-preview-errors" />{F.showErrors}</label>
            </div>
            <div className="space-y-4">
              {fields.map((f) => {
                const rendered: RenderedField = { key: f.key, type: f.type, required: f.required, labels: f.labels, helpText: f.helpText, options: CHOICE(f.type) ? f.options : null };
                return <FormFieldInput key={f.key} field={rendered} value={answers[f.key]} onChange={(v) => setAnswers((a) => ({ ...a, [f.key]: v }))} showError={showErrors} locale={previewLocale} testIdPrefix="preview" />;
              })}
            </div>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirm}
        title={F.publishTitle.replace('{n}', String(form.version))}
        message={[
          diff ? [
            diff.added.length ? F.diffAdded.replace('{keys}', diff.added.join(', ')) : '',
            diff.removed.length ? F.diffRemoved.replace('{keys}', diff.removed.join(', ')) : '',
            diff.changed.length ? F.diffChanged.replace('{keys}', diff.changed.join(', ')) : '',
          ].filter(Boolean).join(' · ') || F.diffNone : '',
          F.publishKeeps,
        ].filter(Boolean).join(' — ')}
        cancelLabel={t.common.cancel}
        confirmLabel={F.publish}
        loading={saving}
        onConfirm={publish}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}
