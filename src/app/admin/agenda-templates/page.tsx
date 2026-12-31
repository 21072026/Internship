'use client';

import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { MissingLanguages, TemplateList, useTemplatePool, type Translations } from '@/components/admin/TemplatePool';
import { useT, useLocale } from '@/i18n/client';
import { locales } from '@/i18n/config';
import { resolveTemplateText } from '@/lib/agendasRule';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { May } from '@/lib/adminTierClient';

// Management for the guided-conversation library (#1843): the session guides
// a pair picks from (AgendaPanel, #1841). A guide is a title, a "when to use
// it" line and an ordered list of prompts, each written in up to three
// languages, each prompt with an optional note for the person leading the
// session. Sessions instantiated from a guide read every prompt live, so a
// rewording here reaches them; retiring a guide archives it and leaves them
// exactly as they are.

interface PromptDraft {
  id?: string;
  translations: Translations;
  guidance: string;
}

interface Template {
  id: string;
  title: string;
  translations: Translations;
  summary: Translations;
  useCount: number;
  items: { id: string; order: number; prompt: string; translations: Translations; guidance: string | null }[];
}

interface Draft {
  translations: Translations;
  summary: Translations;
  items: PromptDraft[];
}

const emptyPrompt = (): PromptDraft => ({ translations: {}, guidance: '' });
const emptyDraft = (): Draft => ({ translations: {}, summary: {}, items: [emptyPrompt()] });

function draftOf(tpl: Template): Draft {
  return {
    // A guide written before it had translations only has `title`; seed the
    // editor with it under the default locale so it is not lost on save.
    translations: Object.keys(tpl.translations).length > 0 ? tpl.translations : { en: tpl.title },
    summary: tpl.summary,
    items: tpl.items.map((i) => ({
      id: i.id,
      translations: Object.keys(i.translations).length > 0 ? i.translations : { en: i.prompt },
      guidance: i.guidance ?? '',
    })),
  };
}

const filled = (t: Translations) => locales.some((l) => t[l]?.trim());

export default function AdminAgendaTemplatesPage() {
  const t = useT();
  const locale = useLocale();
  const L = t.agendaTemplateAdmin;
  const pool = useTemplatePool<Template>('/api/admin/agenda-templates', {
    codes: { title_required: L.needTitle, items_required: L.needPrompt, duplicate: L.duplicate },
  });
  const { templates, busy, error, setError, editingId, setEditingId, call } = pool;
  const newItem = useNewItem(!pool.loading && !pool.failed && templates.length === 0);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [edit, setEdit] = useState<Draft>(emptyDraft);

  const payload = (d: Draft) => ({
    translations: d.translations,
    summary: d.summary,
    items: d.items
      .filter((i) => filled(i.translations))
      .map((i) => ({ ...(i.id ? { id: i.id } : {}), translations: i.translations, guidance: i.guidance.trim() || undefined })),
  });

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filled(draft.translations)) { setError(L.needTitle); return; }
    if (!draft.items.some((i) => filled(i.translations))) { setError(L.needPrompt); return; }
    if (await call('POST', payload(draft), 'create')) {
      setDraft(emptyDraft());
      newItem.setOpen(false);
    }
  };

  const save = async (id: string) => {
    if (!filled(edit.translations)) { setError(L.needTitle); return; }
    if (!edit.items.some((i) => filled(i.translations))) { setError(L.needPrompt); return; }
    if (await call('PATCH', { id, ...payload(edit) }, id)) setEditingId(null);
  };

  const startEdit = (tpl: Template) => {
    setEdit(draftOf(tpl));
    setError('');
  };

  // One row of three locale inputs, used for the title, the summary and every prompt.
  const localeInputs = (
    value: Translations,
    onChange: (next: Translations) => void,
    label: string,
    idPrefix: string,
    maxLength: number
  ) => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {locales.map((l) => (
        <Input
          key={l}
          label={label.replace('{lang}', l.toUpperCase())}
          lang={l}
          value={value[l] ?? ''}
          maxLength={maxLength}
          onChange={(e) => onChange({ ...value, [l]: e.target.value })}
          data-testid={`${idPrefix}-${l}`}
        />
      ))}
    </div>
  );

  const editor = (value: Draft, onChange: (next: Draft) => void, idPrefix: string) => (
    <div className="space-y-4">
      {localeInputs(value.translations, (translations) => onChange({ ...value, translations }), L.titleLabel, `${idPrefix}`, TEXT_LIMITS.todoTitle)}
      {localeInputs(value.summary, (summary) => onChange({ ...value, summary }), L.summaryLabel, `${idPrefix}-summary`, TEXT_LIMITS.agendaSummary)}
      <div className="space-y-3">
        <p className="text-sm font-medium text-gray-700 dark:text-gray-200">{L.prompts}</p>
        {value.items.map((item, index) => (
          <div key={item.id ?? `new-${index}`} className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid={`${idPrefix}-prompt-${index}`}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                {localeInputs(
                  item.translations,
                  (translations) => onChange({ ...value, items: value.items.map((it, i) => (i === index ? { ...it, translations } : it)) }),
                  L.promptLabel.replace('{n}', String(index + 1)),
                  `${idPrefix}-item-${index}`,
                  TEXT_LIMITS.todoTitle
                )}
              </div>
              {value.items.length > 1 && (
                <button
                  type="button"
                  onClick={() => onChange({ ...value, items: value.items.filter((_, i) => i !== index) })}
                  aria-label={L.removePrompt.replace('{n}', String(index + 1))}
                  className="mt-7 text-gray-400 hover:text-red-600"
                  data-testid={`${idPrefix}-remove-item-${index}`}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Input
              label={L.guidanceLabel}
              value={item.guidance}
              maxLength={TEXT_LIMITS.agendaGuidance}
              onChange={(e) => onChange({ ...value, items: value.items.map((it, i) => (i === index ? { ...it, guidance: e.target.value } : it)) })}
              data-testid={`${idPrefix}-item-${index}-guidance`}
            />
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange({ ...value, items: [...value.items, emptyPrompt()] })}
          data-testid={`${idPrefix}-add-item`}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> {L.addPrompt}
        </Button>
      </div>
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>
        <p className="text-gray-500 mt-1">{L.subtitle}</p>
      </div>

      <May permission="content.write"><NewItemCard item={newItem} title={L.newTemplate} description={L.newTemplateHint} className="mb-6 max-w-4xl">
        <form onSubmit={create} className="space-y-4">
          {editor(draft, setDraft, 'new-agenda-template')}
          <div className="flex justify-end">
            <Button type="submit" loading={busy === 'create'} data-testid="create-agenda-template">
              <Plus className="mr-1 h-4 w-4" /> {L.add}
            </Button>
          </div>
        </form>
      </NewItemCard></May>
      {/* Outside the form: a refused delete has to be read with the form closed too. */}
      {error && !editingId && <p className="mb-4 text-sm text-red-600" role="alert">{error}</p>}

      <TemplateList
        pool={pool}
        name="agenda-template"
        title={L.library.replace('{n}', String(templates.length))}
        searchPlaceholder={L.searchPlaceholder}
        none={L.none}
        className="max-w-4xl"
        rowClassName="py-4"
        searchTexts={(tpl) => [tpl.title, ...Object.values(tpl.translations), ...tpl.items.flatMap((i) => [i.prompt, ...Object.values(i.translations)])]}
        renderRow={(tpl) => (
          <>
            <p className="break-words text-sm font-medium text-gray-900 dark:text-gray-100">
              {resolveTemplateText({ text: tpl.title, translations: tpl.translations }, locale)}
            </p>
            {resolveTemplateText({ text: '', translations: tpl.summary }, locale) && (
              <p className="mt-0.5 break-words text-xs text-gray-500">
                {resolveTemplateText({ text: '', translations: tpl.summary }, locale)}
              </p>
            )}
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-sm text-gray-700 dark:text-gray-300">
              {tpl.items.map((item) => (
                <li key={item.id} className="break-words">
                  {resolveTemplateText({ text: item.prompt, translations: item.translations }, locale)}
                  {item.guidance && <span className="ml-1 text-xs text-gray-400">— {item.guidance}</span>}
                </li>
              ))}
            </ol>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-400">
              <span>{L.promptsCount.replace('{n}', String(tpl.items.length))}</span>
              <MissingLanguages translations={tpl.translations} label={L.missingLangs} />
              {tpl.useCount > 0 && <span>{L.used.replace('{n}', String(tpl.useCount))}</span>}
            </div>
          </>
        )}
        renderEditor={(tpl) => (
          <>
            {editor(edit, setEdit, `edit-agenda-template-${tpl.id}`)}
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          </>
        )}
        confirmDelete={(tpl) => L.confirmDelete.replace('{title}', resolveTemplateText({ text: tpl.title, translations: tpl.translations }, locale))}
        onEdit={startEdit}
        onSave={save}
      />
    </div>
  );
}
