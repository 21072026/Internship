'use client';

import { useMemo, useState } from 'react';
import { XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { SkillsField } from '@/components/ui/SkillsField';
import { Textarea } from '@/components/ui/Textarea';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useT } from '@/i18n/client';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { changedFields } from '@/lib/changedFields';
import { notArchived } from '@/lib/notArchived';
import { splitSkillInput, REQUISITION_SKILL_LIMITS } from '@/lib/skills';
import { SCREENING_LIMITS, SCREENING_QUESTION_TYPES, parseScreeningQuestions, type ScreeningQuestion, type ScreeningQuestionType } from '@/lib/screeningQuestions';

// The one form a role is written in: from the list (admin and company) and from
// the role's own page.

export type RequisitionCompany = { id: string; name: string; verificationStatus?: string; archivedAt?: string | null };
export type RequisitionOwner = { id: string; fullName: string; companyId: string | null };
export type RequisitionRecord = {
  id: string; companyId: string; title: string; description: string | null; status: string;
  openings: number; filled: number; requiredSkills: unknown; city: string | null;
  workMode: string | null; startDate: string | null; ownerId: string | null;
  screeningQuestions?: unknown;
  owner: { id: string; fullName: string; isActive: boolean } | null;
};

export const REQUISITION_STATUSES = ['DRAFT', 'OPEN', 'ON_HOLD', 'FILLED', 'CANCELLED'] as const;

// The screening-question editor's draft (#1832): one option per line, because an option may hold a comma.
type QuestionDraft = { id: string; type: ScreeningQuestionType; en: string; tr: string; de: string; options: string; required: boolean };
const toDraft = (q: ScreeningQuestion): QuestionDraft => ({ id: q.id, type: q.type, en: q.label.en, tr: q.label.tr, de: q.label.de, options: (q.options ?? []).join('\n'), required: q.required });
const fromDraft = (d: QuestionDraft): ScreeningQuestion => ({
  id: d.id, type: d.type, label: { en: d.en.trim(), tr: d.tr.trim(), de: d.de.trim() }, required: d.required,
  ...(d.type === 'SELECT' ? { options: d.options.split(/\r?\n/).map((o) => o.trim()).filter(Boolean) } : {}),
});

const emptyForm = { companyId: '', title: '', description: '', status: 'DRAFT', openings: '1', filled: '0', requiredSkills: '', city: '', workMode: '', startDate: '', ownerId: '' };

/** The form as the API takes it. */
const payloadOf = (form: typeof emptyForm, questions: QuestionDraft[]) => ({
  ...form, openings: Number(form.openings), filled: Number(form.filled),
  requiredSkills: splitSkillInput(form.requiredSkills),
  description: form.description || null, city: form.city || null, workMode: form.workMode || null,
  startDate: form.startDate ? new Date(`${form.startDate}T00:00:00.000Z`).toISOString() : null,
  ownerId: form.ownerId || null,
  screeningQuestions: questions.map(fromDraft),
});

const formOf = (item: RequisitionRecord): typeof emptyForm => ({
  companyId: item.companyId, title: item.title, description: item.description ?? '', status: item.status,
  openings: String(item.openings), filled: String(item.filled),
  requiredSkills: Array.isArray(item.requiredSkills) ? item.requiredSkills.join(', ') : '',
  city: item.city ?? '', workMode: item.workMode ?? '', startDate: item.startDate?.slice(0, 10) ?? '', ownerId: item.ownerId ?? '',
});

/** The same role again: a draft with nothing filled, and without a start day that has passed or a person who has left. */
const copyOf = (item: RequisitionRecord, companies: RequisitionCompany[]): typeof emptyForm => {
  const form = formOf(item);
  return {
    ...form, status: 'DRAFT', filled: '0',
    companyId: notArchived(companies).some((c) => c.id === item.companyId) ? item.companyId : '',
    startDate: form.startDate >= new Date().toISOString().slice(0, 10) ? form.startDate : '',
    ownerId: item.owner?.isActive ? form.ownerId : '',
  };
};

export function RequisitionFormDialog({ admin, item, copy = false, companyId = '', companies, owners, onClose, onSaved }: {
  admin: boolean;
  /** The role to edit, or with `copy` the one a new role starts from. */
  item: RequisitionRecord | null;
  copy?: boolean;
  /** The company a new role is for, when the way here named one. */
  companyId?: string;
  companies: RequisitionCompany[];
  owners: RequisitionOwner[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const t = useT();
  const r = t.requisitions;
  const editing = copy ? null : item;
  const [form, setForm] = useState(() => (!item ? { ...emptyForm, companyId: admin ? companyId : companies[0]?.id ?? '' } : copy ? copyOf(item, companies) : formOf(item)));
  const [questions, setQuestions] = useState<QuestionDraft[]>(() => parseScreeningQuestions(item?.screeningQuestions ?? []).map(toDraft));
  const [opened] = useState(() => payloadOf(form, questions));
  const [saving, setSaving] = useState(false);
  // The form is a dialog over the page, so its refusal is said inside it (#4195).
  const [formError, setFormError] = useState('');
  const formDialogRef = useModalFocus<HTMLFormElement>(true, onClose);
  const statusLabel = (status: string) => r.statuses[status as keyof typeof r.statuses] ?? status;
  const availableOwners = useMemo(() => owners.filter((o) => !form.companyId || o.companyId === form.companyId), [owners, form.companyId]);
  // The one who is responsible today stays a choice after leaving: without it
  // the form read "nobody" over a requisition that still names them.
  const goneOwner = editing?.owner && !editing.owner.isActive ? editing.owner : null;
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setFormError('');
    const payload = payloadOf(form, questions);
    // A company user's requisition is their own company's: the server knows which.
    // Sending it refused the save when the form was opened before the list had loaded.
    if (editing || !admin) delete (payload as Partial<typeof payload>).companyId;
    // An edit sends only what changed here: an accepted offer may have filled a
    // place, or a colleague changed the status, while the form was open.
    const body = editing && opened ? changedFields(payload, opened) : payload;
    if (Object.keys(body).length === 0) { onClose(); return; }
    try {
      const res = await fetch(editing ? `/api/requisitions/${editing.id}` : '/api/requisitions', {
        method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, data, t, { fallback: r.errors.saveFailed, codes: { filled_exceeds_openings: r.validation.filledExceedsOpenings, invalid_owner: r.validation.ownerInvalid, company_not_verified: r.validation.companyNotVerified, invalid_required_skills: r.validation.requiredSkillsInvalid } }));
      onClose(); await onSaved();
    } catch (e) { setFormError(shownMessage(e, r.errors.saveFailed)); }
    finally { setSaving(false); }
  };

  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><form ref={formDialogRef} role="dialog" aria-modal="true" aria-labelledby="requisition-form-title" tabIndex={-1} onSubmit={save} className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 dark:bg-gray-900">
      <div className="flex items-center justify-between"><h2 id="requisition-form-title" className="text-xl font-bold text-gray-900 dark:text-gray-100">{editing ? r.edit : r.create}</h2><button type="button" aria-label={r.cancel} onClick={() => onClose()}><XCircle className="h-5 w-5" /></button></div>
      {admin && !editing && <SearchSelect required label={r.company} testId="requisition-company" value={form.companyId} onChange={(companyId) => setForm({ ...form, companyId, ownerId: '' })} options={notArchived(companies).map((c) => ({ value: c.id, label: c.name }))} placeholder={r.validation.companyRequired} />}
      <Input required label={r.requisitionTitle} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
      <div><label htmlFor="requisitions-manager-description" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{r.description}</label><Textarea id="requisitions-manager-description" maxLength={2000} showCounter value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Select label={r.status} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} options={REQUISITION_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} /><Input required type="number" min={1} label={r.openings} value={form.openings} onChange={(e) => setForm({ ...form, openings: e.target.value })} /><Input required type="number" min={0} label={r.filled} value={form.filled} onChange={(e) => setForm({ ...form, filled: e.target.value })} /></div>
      <SkillsField
        label={r.requiredSkills}
        hint={r.skillsHint}
        value={splitSkillInput(form.requiredSkills)}
        onChange={(next) => setForm({ ...form, requiredSkills: next.join(', ') })}
        max={REQUISITION_SKILL_LIMITS.maxSkills}
        maxLength={REQUISITION_SKILL_LIMITS.maxSkillLength}
        testId="requisition-skills"
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><Input label={r.city} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /><Input label={r.workMode} value={form.workMode} onChange={(e) => setForm({ ...form, workMode: e.target.value })} /><Input type="date" label={r.startDate} value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} /></div>
      <Select label={r.owner} value={form.ownerId} onChange={(e) => setForm({ ...form, ownerId: e.target.value })} options={[{ value: '', label: r.noOwner }, ...(goneOwner ? [{ value: goneOwner.id, label: `${goneOwner.fullName} (${t.common.accountOff})` }] : []), ...availableOwners.map((o) => ({ value: o.id, label: o.fullName }))]} />
      <fieldset className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="requisition-screening">
        <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">{r.screening.title}</legend>
        <p className="text-xs text-gray-600 dark:text-gray-400">{r.screening.hint}</p>
        {questions.map((q, index) => {
          const patch = (change: Partial<QuestionDraft>) => setQuestions((all) => all.map((x, i) => (i === index ? { ...x, ...change } : x)));
          return (
            <div key={q.id} className="space-y-2 rounded-md bg-gray-50 p-2 dark:bg-gray-800/60" data-testid={`requisition-question-${index}`}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <Input label={r.screening.labelEn} lang="en" value={q.en} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ en: e.target.value })} data-testid={`requisition-question-${index}-en`} />
                <Input label={r.screening.labelTr} lang="tr" value={q.tr} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ tr: e.target.value })} data-testid={`requisition-question-${index}-tr`} />
                <Input label={r.screening.labelDe} lang="de" value={q.de} maxLength={SCREENING_LIMITS.label} onChange={(e) => patch({ de: e.target.value })} data-testid={`requisition-question-${index}-de`} />
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-40"><Select label={r.screening.type} value={q.type} onChange={(e) => patch({ type: e.target.value as ScreeningQuestionType })} options={SCREENING_QUESTION_TYPES.map((type) => ({ value: type, label: r.screening.types[type] }))} /></div>
                {q.type === 'SELECT' && <label className="min-w-48 flex-1 text-sm font-medium text-gray-700 dark:text-gray-300">
                  {r.screening.options}
                  <textarea rows={3} value={q.options} onChange={(e) => patch({ options: e.target.value })} data-testid={`requisition-question-options-${q.id}`} className="mt-1.5 block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-normal text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100" />
                </label>}
                <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={q.required} onChange={(e) => patch({ required: e.target.checked })} />{r.screening.required}</label>
                <Button type="button" variant="outline" size="sm" onClick={() => setQuestions((all) => all.filter((_, i) => i !== index))}>{r.screening.remove}</Button>
              </div>
            </div>
          );
        })}
        <Button type="button" variant="outline" size="sm" disabled={questions.length >= SCREENING_LIMITS.questions}
          onClick={() => setQuestions((all) => [...all, { id: `q${Date.now().toString(36)}${all.length}`, type: 'TEXT', en: '', tr: '', de: '', options: '', required: false }])}
          data-testid="requisition-add-question">{r.screening.add}</Button>
      </fieldset>
      {formError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300" data-testid="requisition-form-error">{formError}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => onClose()}>{r.cancel}</Button><Button type="submit" loading={saving}>{r.save}</Button></div>
    </form></div>;
}
