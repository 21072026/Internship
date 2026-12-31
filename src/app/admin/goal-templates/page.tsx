'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { MissingLanguages, TemplateList, TranslationTools, useTemplatePool, type Translations } from '@/components/admin/TemplatePool';
import { useT, useLocale } from '@/i18n/client';
import { MachineTranslatedChip } from '@/components/ai/TranslationFill';
import { afterEdit } from '@/lib/machineTranslation';
import { locales, type Locale } from '@/i18n/config';
import { resolveTemplateTitle } from '@/lib/goalTemplates';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { May } from '@/lib/adminTierClient';

// Management for the shared goal-template pool (#51 follow-up). Every project
// sees these on top of its own, and a mentor hands them to a new member in one
// click — so the wording is worth editing rather than living with whatever the
// seeder wrote. Each goal can be written in all three languages; a member reads
// it in theirs.

interface Template {
  id: string;
  title: string;
  translations: Translations;
  /** Locales a machine filled and nobody reviewed yet (#2055). */
  machineTranslated?: Locale[];
  useCount: number;
}

const emptyDraft: Translations = {};

export default function AdminGoalTemplatesPage() {
  const t = useT();
  const locale = useLocale();
  const pool = useTemplatePool<Template>('/api/admin/goal-templates');
  const { templates, busy, error, setError, setEditingId, call } = pool;
  const newItem = useNewItem(!pool.loading && !pool.failed && templates.length === 0);
  const [draft, setDraft] = useState<Translations>(emptyDraft);
  const [edit, setEdit] = useState<Translations>(emptyDraft);
  const [draftMachine, setDraftMachine] = useState<Locale[]>([]);
  const [editMachine, setEditMachine] = useState<Locale[]>([]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locales.some((l) => draft[l]?.trim())) { setError(t.adminErrors.text_required); return; }
    if (await call('POST', { translations: draft, machineTranslated: draftMachine }, 'create')) {
      setDraft(emptyDraft);
      setDraftMachine([]);
      newItem.setOpen(false);
    }
  };

  const save = async (id: string) => {
    if (await call('PATCH', { id, translations: edit, machineTranslated: editMachine }, id)) setEditingId(null);
  };

  const startEdit = (tpl: Template) => {
    // A template written before it had translations only has `title`; seed the
    // editor with it under the default locale so it is not lost on save.
    setEdit(Object.keys(tpl.translations).length > 0 ? tpl.translations : { en: tpl.title });
    setEditMachine(tpl.machineTranslated ?? []);
  };

  const localeInputs = (value: Translations, onChange: (next: Translations) => void, idPrefix: string, machine: Locale[], setMachine: (m: Locale[]) => void) => (
    <div className="space-y-2">
      <TranslationTools
        value={value}
        machine={machine}
        purpose="goal_template"
        onFilled={(next, m) => { onChange(next); setMachine(m); }}
        idPrefix={idPrefix}
      />
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {locales.map((l) => (
        <Input
          key={l}
          label={t.goalTemplateAdmin.langLabel.replace('{lang}', l.toUpperCase())}
          lang={l}
          value={value[l] ?? ''}
          onChange={(e) => {
            const next = { ...value, [l]: e.target.value };
            // An edited machine locale is the admin's now (#2055).
            setMachine(afterEdit(value, next, machine));
            onChange(next);
          }}
          data-testid={`${idPrefix}-${l}`}
        />
      ))}
    </div>
    {machine.length > 0 && (
      <div className="flex flex-wrap gap-2">
        {machine.map((l) => (
          <MachineTranslatedChip key={l} label={l.toUpperCase()} onConfirm={() => setMachine(machine.filter((x) => x !== l))} testId={`${idPrefix}-${l}-machine`} />
        ))}
      </div>
    )}
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.goalTemplateAdmin.title}</h1>
        <p className="text-gray-500 mt-1">{t.goalTemplateAdmin.subtitle}</p>
      </div>

      <May permission="content.write"><NewItemCard item={newItem} title={t.goalTemplateAdmin.newTemplate} description={t.goalTemplateAdmin.newTemplateHint} className="mb-6 max-w-3xl">
        <form onSubmit={create} className="space-y-3">
          {localeInputs(draft, setDraft, 'new-template', draftMachine, setDraftMachine)}
          <div className="flex justify-end">
            <Button type="submit" loading={busy === 'create'} data-testid="create-template">
              <Plus className="mr-1 h-4 w-4" /> {t.goalTemplateAdmin.add}
            </Button>
          </div>
        </form>
      </NewItemCard></May>
      {/* Outside the form: a refused delete has to be read with the form closed too. */}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <TemplateList
        pool={pool}
        name="goal-template"
        actionName="template"
        title={t.goalTemplateAdmin.pool.replace('{n}', String(templates.length))}
        searchPlaceholder={t.goalTemplateAdmin.searchPlaceholder}
        none={t.goalTemplateAdmin.none}
        className="max-w-3xl"
        searchTexts={(tpl) => [tpl.title, ...Object.values(tpl.translations)]}
        renderRow={(tpl) => (
          <>
            <p className="break-words text-sm text-gray-900 dark:text-gray-100">
              {resolveTemplateTitle(tpl, locale)}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-400">
              {locales
                .filter((l) => l !== locale && tpl.translations[l])
                .map((l) => (
                  <span key={l} className="break-words">
                    <span className="uppercase">{l}</span> · {tpl.translations[l]}
                  </span>
                ))}
              <MissingLanguages translations={tpl.translations} label={t.goalTemplateAdmin.missingLangs} />
              {tpl.useCount > 0 && <span>{t.projects.templateUsed.replace('{n}', String(tpl.useCount))}</span>}
            </div>
          </>
        )}
        renderEditor={(tpl) => localeInputs(edit, setEdit, `edit-template-${tpl.id}`, editMachine, setEditMachine)}
        confirmDelete={(tpl) => t.goalTemplateAdmin.confirmDelete.replace('{title}', resolveTemplateTitle(tpl, locale))}
        onEdit={startEdit}
        onSave={save}
      />
    </div>
  );
}
