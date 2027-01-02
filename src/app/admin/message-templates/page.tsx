'use client';

import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { MissingLanguages, TemplateList, TranslationTools, useTemplatePool, type Translations } from '@/components/admin/TemplatePool';
import { useT, useLocale } from '@/i18n/client';
import { MachineTranslatedChip } from '@/components/ai/TranslationFill';
import { afterEdit } from '@/lib/machineTranslation';
import { locales, type Locale } from '@/i18n/config';
import {
  MAX_TEMPLATE_BODY,
  MAX_TEMPLATE_SUBJECT,
  resolveMessageTemplateText,
  type MessageTemplateChannel,
  type MessageTemplateDto,
} from '@/lib/messageTemplates';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { May } from '@/lib/adminTierClient';

// Management for the org-wide canned-response pool (#1871). The mirror of
// /admin/goal-templates, one level up in length: a canned reply is a paragraph,
// so the three language fields are textareas rather than single-line inputs.
//
// A mentor picks these from the composer and gets the text in *their* language
// (src/lib/messageTemplates.ts) — which is why this screen wants all three
// filled in, and says which are missing when they are not.
//
// Two pools on one screen (#3908): the composer's canned replies and the
// e-mail templates: a sales rep opens one from a lead in their own mail program,
// and the mentee e-mail form (TargetedEmailComposer) fills itself from one. An
// e-mail template has a subject per language too, and may say {name},
// {company} and {sender}.

const emptyDraft: Translations = {};

export default function AdminMessageTemplatesPage() {
  const t = useT();
  const locale = useLocale();
  const [channel, setChannel] = useState<MessageTemplateChannel>('message');
  const pool = useTemplatePool<MessageTemplateDto>('/api/admin/message-templates', { query: `?channel=${channel}` });
  const { templates, busy, error, setError, setEditingId, call } = pool;
  const newItem = useNewItem(!pool.loading && !pool.failed && templates.length === 0);
  const [draft, setDraft] = useState<Translations>(emptyDraft);
  const [edit, setEdit] = useState<Translations>(emptyDraft);
  const [draftMachine, setDraftMachine] = useState<Locale[]>([]);
  const [editMachine, setEditMachine] = useState<Locale[]>([]);
  const [draftSubjects, setDraftSubjects] = useState<Translations>(emptyDraft);
  const [editSubjects, setEditSubjects] = useState<Translations>(emptyDraft);
  const email = channel === 'email';
  // The new text, and the one being edited, each as it would be saved.
  useUnsavedChanges(!busy && newItem.open && locales.some((l) => draft[l]?.trim() || draftSubjects[l]?.trim()));
  useUnsavedChanges(!pool.editingId ? null : { edit, editSubjects });

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locales.some((l) => draft[l]?.trim())) { setError(t.adminErrors.text_required); return; }
    if (await call('POST', { translations: draft, machineTranslated: draftMachine, channel, ...(email ? { subjects: draftSubjects } : {}) }, 'create')) {
      setDraft(emptyDraft);
      setDraftSubjects(emptyDraft);
      setDraftMachine([]);
      newItem.setOpen(false);
    }
  };

  const save = async (id: string) => {
    if (await call('PATCH', { id, translations: edit, machineTranslated: editMachine, ...(email ? { subjects: editSubjects } : {}) }, id)) setEditingId(null);
  };

  const startEdit = (tpl: MessageTemplateDto) => {
    // A row stored before it had translations only has `title`; seed the editor
    // with it under the default locale so saving does not drop the wording.
    setEdit(Object.keys(tpl.translations).length > 0 ? tpl.translations : { en: tpl.title });
    setEditMachine(tpl.machineTranslated ?? []);
    setEditSubjects(tpl.subjects ?? {});
  };

  // An e-mail template's subject line, one per language (#3908).
  const subjectFields = (value: Translations, onChange: (next: Translations) => void, idPrefix: string) => (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {locales.map((l) => (
        <Input
          key={l}
          id={`${idPrefix}-subject-${l}`}
          label={t.messageTemplateAdmin.subjectLabel.replace('{lang}', l.toUpperCase())}
          lang={l}
          maxLength={MAX_TEMPLATE_SUBJECT}
          value={value[l] ?? ''}
          onChange={(e) => onChange({ ...value, [l]: e.target.value })}
          data-testid={`${idPrefix}-subject-${l}`}
        />
      ))}
    </div>
  );

  const localeFields = (value: Translations, onChange: (next: Translations) => void, idPrefix: string, machine: Locale[], setMachine: (m: Locale[]) => void) => (
    <div className="space-y-2">
      <TranslationTools
        value={value}
        machine={machine}
        purpose="message_template"
        onFilled={(next, m) => { onChange(next); setMachine(m); }}
        idPrefix={idPrefix}
      />
    <div className="space-y-3">
      {locales.map((l) => (
        <label key={l} className="block">
          <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
            {t.messageTemplateAdmin.langLabel.replace('{lang}', l.toUpperCase())}
          </span>
          <Textarea
            rows={3}
            maxLength={MAX_TEMPLATE_BODY}
            showCounter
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
          {machine.includes(l) && (
            <MachineTranslatedChip onConfirm={() => setMachine(machine.filter((x) => x !== l))} testId={`${idPrefix}-${l}-machine`} />
          )}
        </label>
      ))}
    </div>
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.messageTemplateAdmin.title}</h1>
        <p className="text-gray-500 mt-1">{t.messageTemplateAdmin.subtitle}</p>
      </div>

      <div role="group" aria-label={t.messageTemplateAdmin.channelLabel} className="mb-4 inline-flex rounded-md border border-gray-200 p-0.5 text-sm dark:border-gray-700" data-testid="message-template-channel">
        {(['message', 'email'] as const).map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={channel === c}
            onClick={() => {
              if (c === channel) return;
              pool.setLoading(true);
              setEditingId(null);
              pool.setSearch('');
              setChannel(c);
            }}
            className={`rounded px-3 py-1 font-medium ${channel === c ? 'bg-blue-600 text-white' : 'text-gray-600 hover:text-gray-900 dark:text-gray-300'}`}
            data-testid={`message-template-channel-${c}`}
          >
            {c === 'email' ? t.messageTemplateAdmin.channelEmail : t.messageTemplateAdmin.channelMessage}
          </button>
        ))}
      </div>

      <May permission="content.write"><NewItemCard item={newItem} title={t.messageTemplateAdmin.newTemplate} description={email ? t.messageTemplateAdmin.emailHint : t.messageTemplateAdmin.newTemplateHint} className="mb-6 max-w-3xl">
        <form onSubmit={create} className="space-y-3">
          {email && subjectFields(draftSubjects, setDraftSubjects, 'new-message-template')}
          {localeFields(draft, setDraft, 'new-message-template', draftMachine, setDraftMachine)}
          <div className="flex justify-end">
            <Button type="submit" loading={busy === 'create'} data-testid="create-message-template">
              <Plus className="mr-1 h-4 w-4" /> {t.messageTemplateAdmin.add}
            </Button>
          </div>
        </form>
      </NewItemCard></May>
      {/* Outside the form: a refused delete has to be read with the form closed too. */}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <TemplateList
        pool={pool}
        name="message-template"
        title={t.messageTemplateAdmin.pool.replace('{n}', String(templates.length))}
        searchPlaceholder={t.messageTemplateAdmin.searchPlaceholder}
        none={t.messageTemplateAdmin.none}
        className="max-w-3xl"
        searchTexts={(tpl) => [tpl.title, ...Object.values(tpl.translations)]}
        renderRow={(tpl) => (
          <>
            {email && (
              <p className="text-sm font-semibold text-gray-900 dark:text-gray-100" data-testid={`message-template-subject-${tpl.id}`}>
                {tpl.subjects[locale] ?? tpl.subjects.en ?? Object.values(tpl.subjects)[0] ?? ''}
              </p>
            )}
            <p className="whitespace-pre-wrap break-words text-sm text-gray-900 dark:text-gray-100">
              {resolveMessageTemplateText(tpl, locale)}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-400">
              <MissingLanguages translations={tpl.translations} label={t.messageTemplateAdmin.missingLangs} />
              {tpl.useCount > 0 && (
                <span>{t.messageTemplateAdmin.used.replace('{n}', String(tpl.useCount))}</span>
              )}
            </div>
          </>
        )}
        renderEditor={(tpl) => (
          <>
            {email && subjectFields(editSubjects, setEditSubjects, `edit-message-template-${tpl.id}`)}
            {localeFields(edit, setEdit, `edit-message-template-${tpl.id}`, editMachine, setEditMachine)}
          </>
        )}
        confirmDelete={() => t.messageTemplateAdmin.confirmDelete}
        onEdit={startEdit}
        onSave={save}
      />
    </div>
  );
}
