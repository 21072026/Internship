'use client';

import { keyFrom } from '@/lib/technicalKey';
import { knownValue } from '@/lib/listUrlState';
import { useListState } from '@/lib/useListState';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { withStoredStage } from '@/lib/pipelineStagesClient';
import { useLocale, useT } from '@/i18n/client';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { APPROVAL_MODES, MAX_REVIEW_STEPS, REVIEWER_ROLES, type ReviewerRole } from '@/lib/documentReview';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { sendRequest } from '@/lib/sendRequest';
import { useSave } from '@/lib/useSave';
import { adminFailure } from '@/lib/adminFailure';
import { May } from '@/lib/adminTierClient';

interface Organization { id: string; name: string }
interface Stage { key: string; label: string }
interface Requirement {
  id: string; key: string; labels: { en: string; tr: string; de: string };
  appliesToStage: string | null; appliesToRole: string | null;
  mandatory: boolean; order: number; active: boolean;
  approvalMode: string; validityDays: number | null; reviewerRoles: { step: number; role: ReviewerRole; label?: string }[] | null;
}
type StepDraft = { role: ReviewerRole; label: string };
interface MissingRow {
  user: { id: string; fullName: string; email: string };
  stages: string[];
  missing: { id: string; label: string }[];
}

const ROLES = ['MENTEE', 'MENTOR', 'COMPANY', 'SOURCE', 'ADMIN'] as const;

const emptyForm = {
  key: '', en: '', tr: '', de: '', stage: '', role: 'MENTEE', mandatory: true, order: '0', active: true,
  // The review chain (#1859): NONE keeps "a file attached is done".
  approvalMode: 'NONE', validityDays: '', steps: [] as StepDraft[],
};

export function DocumentRequirementsAdmin() {
  const t = useT();
  const locale = useLocale();
  const confirm = useConfirm();
  const sendSave = useSave();
  const d = t.documentRequirements;
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [orgId, setOrgId] = useState('');
  const [stages, setStages] = useState<Stage[]>([]);
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [missing, setMissing] = useState<MissingRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState('');
  const { values, set, page, setPage } = useListState({ stage: '', role: 'MENTEE', q: '', page: '1' });
  const { stage: stageFilter, q: search } = values;
  const roleFilter = knownValue<string>(values.role, ROLES, 'MENTEE');
  const [eligibleUserCount, setEligibleUserCount] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/admin/organizations').then((r) => r.json()).then((body) => {
      const values = body.organizations ?? [];
      setOrgs(values);
      if (values[0]) setOrgId(values[0].id);
    }).catch(() => setError(d.loadFailed));
  }, [d.loadFailed]);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    if (!orgId) return;
    setError('');
    try {
      const [requirementsRes, missingRes, stagesRes] = await Promise.all([
        fetch(`/api/admin/document-requirements?orgId=${encodeURIComponent(orgId)}`),
        fetch(`/api/admin/documents/missing?orgId=${encodeURIComponent(orgId)}&role=${encodeURIComponent(roleFilter)}&stage=${encodeURIComponent(stageFilter)}&search=${encodeURIComponent(search)}&page=${page}&pageSize=50`),
        fetch(`/api/admin/organizations/${orgId}/pipeline-stages`),
      ]);
      if (!isLatest()) return;
      // A stage from an old link that the pipeline no longer has: every stage, not an error.
      if (missingRes.status === 400 && stageFilter) { set({ stage: '' }); return; }
      if (!requirementsRes.ok || !missingRes.ok || !stagesRes.ok) throw new Error();
      setRequirements((await requirementsRes.json()).requirements ?? []);
      const missingBody = await missingRes.json();
      setMissing(missingBody.rows ?? []);
      setEligibleUserCount(missingBody.eligibleUserCount ?? 0);
      setHasNextPage(Boolean(missingBody.hasNextPage));
      setStages((await stagesRes.json()).stages ?? []);
    } catch {
      if (!isLatest()) return;
      setError(d.loadFailed);
    }
  }, [orgId, stageFilter, roleFilter, search, page, d.loadFailed, beginRequest, set]);
  useEffect(() => { load(); }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError('');
    const body = {
      orgId, key: form.key.trim() || keyFrom(form.en, requirements.map((r) => r.key)) || keyFrom('document', requirements.map((r) => r.key)), labels: { en: form.en, tr: form.tr, de: form.de },
      appliesToStage: form.stage || null, appliesToRole: form.role || null,
      mandatory: form.mandatory, order: Number(form.order), active: form.active,
      approvalMode: form.approvalMode,
      validityDays: form.validityDays ? Number(form.validityDays) : null,
      reviewerRoles: form.steps.map((step) => ({ role: step.role, ...(step.label.trim() ? { label: step.label.trim() } : {}) })),
    };
    const res = await sendRequest(editingId ? `/api/admin/document-requirements/${editingId}` : '/api/admin/document-requirements', {
      method: editingId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (res.ok) { setForm(emptyForm); setEditingId(''); await load(); }
    else setError(adminFailure(res, await res.json().catch(() => ({})), t, { fallback: d.saveFailed }));
    setSaving(false);
  };

  const edit = (requirement: Requirement) => {
    setEditingId(requirement.id);
    setForm({ key: requirement.key, en: requirement.labels.en, tr: requirement.labels.tr, de: requirement.labels.de, stage: requirement.appliesToStage || '', role: requirement.appliesToRole || '', mandatory: requirement.mandatory, order: String(requirement.order), active: requirement.active,
      approvalMode: requirement.approvalMode || 'NONE', validityDays: requirement.validityDays ? String(requirement.validityDays) : '',
      steps: (requirement.reviewerRoles ?? []).map((step) => ({ role: step.role, label: step.label ?? '' })) });
  };

  const remove = async (requirement: Requirement) => {
    const message = interpolate(d.deleteConfirm, { name: requirement.labels[locale] || requirement.labels.en });
    if (!(await confirm({ message, confirmLabel: t.common.delete, danger: true }))) return;
    const res = await sendSave(`/api/admin/document-requirements/${requirement.id}?orgId=${encodeURIComponent(orgId)}`, { method: 'DELETE' });
    if (res.ok && editingId === requirement.id) { setEditingId(''); setForm(emptyForm); }
    await load();
  };

  const toggle = async (requirement: Requirement) => {
    await sendSave(`/api/admin/document-requirements/${requirement.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgId, active: !requirement.active }),
    });
    await load();
  };

  const stageName = (key: string) => stages.find((stage) => stage.key === key)?.label || key;

  return <div className="mt-8 space-y-6" data-testid="document-requirements-admin">
    {orgs.length > 1 && <div className="flex flex-wrap items-end gap-3">
      <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{d.organization}
        <select value={orgId} onChange={(e) => { setPage(1); setOrgId(e.target.value); }} className="mt-1 block rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">
          {orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
        </select>
      </label>
    </div>}
    {error && <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>}

    <Card>
      <CardHeader><CardTitle>{d.configurationTitle}</CardTitle></CardHeader>
      <May permission="content.write"><form onSubmit={save} className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
        <Input label={d.labelEn} lang="en" required value={form.en} onChange={(e) => setForm({ ...form, en: e.target.value })} />
        <Input label={d.labelTr} lang="tr" required value={form.tr} onChange={(e) => setForm({ ...form, tr: e.target.value })} />
        <Input label={d.labelDe} lang="de" required value={form.de} onChange={(e) => setForm({ ...form, de: e.target.value })} />
        <label className="text-sm text-gray-700 dark:text-gray-300">{d.stage}<select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className="mt-1 block w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2"><option value="">{d.allStages}</option>{withStoredStage(stages.map((stage) => ({ value: stage.key, label: stage.label })), form.stage, t.common.removedStage).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        <label className="text-sm text-gray-700 dark:text-gray-300">{d.role}<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="mt-1 block w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2"><option value="">{d.allRoles}</option>{ROLES.map((role) => <option key={role} value={role}>{d.roles[role]}</option>)}</select></label>
        <Input label={d.order} type="number" min={0} value={form.order} onChange={(e) => setForm({ ...form, order: e.target.value })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.mandatory} onChange={(e) => setForm({ ...form, mandatory: e.target.checked })} />{d.mandatory}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />{d.active}</label>
        <label className="text-sm text-gray-700 dark:text-gray-300">{d.approvalMode}<select value={form.approvalMode} onChange={(e) => setForm({ ...form, approvalMode: e.target.value })} className="mt-1 block w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2" data-testid="requirement-approval-mode">{APPROVAL_MODES.map((mode) => <option key={mode} value={mode}>{d.approvalModes[mode]}</option>)}</select></label>
        <Input label={d.validityDays} hint={d.validityHint} type="number" min={1} value={form.validityDays} onChange={(e) => setForm({ ...form, validityDays: e.target.value })} data-testid="requirement-validity-days" />
        {form.approvalMode !== 'NONE' && (
          <fieldset className="md:col-span-3 space-y-2 rounded-lg border border-gray-200 dark:border-gray-700 p-3" data-testid="requirement-review-steps">
            <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">{d.reviewSteps}</legend>
            <p className="text-xs text-gray-600 dark:text-gray-400">{form.approvalMode === 'SINGLE' ? d.singleHint : d.chainHint}</p>
            {form.steps.map((step, index) => (
              <div key={index} className="flex flex-wrap items-end gap-2">
                <span className="pb-2 text-sm text-gray-700 dark:text-gray-300">{d.stepNumber.replace('{n}', String(index + 1))}</span>
                <label className="text-sm text-gray-700 dark:text-gray-300">{d.reviewerRole}
                  <select value={step.role} onChange={(e) => setForm({ ...form, steps: form.steps.map((s, i) => (i === index ? { ...s, role: e.target.value as ReviewerRole } : s)) })} className="mt-1 block rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2" data-testid={`requirement-step-role-${index}`}>
                    {REVIEWER_ROLES.map((role) => <option key={role} value={role}>{d.reviewerRoles[role]}</option>)}
                  </select>
                </label>
                <div className="w-56"><Input label={d.stepLabel} value={step.label} maxLength={80} onChange={(e) => setForm({ ...form, steps: form.steps.map((s, i) => (i === index ? { ...s, label: e.target.value } : s)) })} /></div>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, steps: form.steps.filter((_, i) => i !== index) })}>{d.removeStep}</Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={form.steps.length >= MAX_REVIEW_STEPS} onClick={() => setForm({ ...form, steps: [...form.steps, { role: 'ADMIN', label: '' }] })} data-testid="requirement-add-step">{d.addStep}</Button>
          </fieldset>
        )}
        <details className="md:col-span-3 text-sm">
          <summary className="cursor-pointer text-gray-500">{t.common.technicalNames}</summary>
          <p className="my-2 text-xs text-gray-500">{t.common.technicalHint}</p>
          <div className="max-w-sm"><Input label={d.key} value={form.key} placeholder={keyFrom(form.en)} onChange={(e) => setForm({ ...form, key: e.target.value })} data-testid="requirement-key" /></div>
        </details>
        <div className="md:col-span-3 flex gap-2"><Button type="submit" data-testid="requirement-save" loading={saving}>{editingId ? d.save : d.add}</Button>{editingId && <Button type="button" variant="outline" onClick={() => { setEditingId(''); setForm(emptyForm); }}>{t.common.cancel}</Button>}</div>
      </form></May>
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {requirements.length === 0 && <p className="py-4 text-sm text-gray-500">{d.noneConfigured}</p>}
        {requirements.map((requirement) => <div key={requirement.id} className="flex flex-wrap items-center gap-3 py-3">
          <span className="font-medium text-gray-900 dark:text-gray-100">{requirement.labels[locale] || requirement.labels.en}</span>
          {requirement.appliesToStage && (stages.length === 0 || stages.some((stage) => stage.key === requirement.appliesToStage)
            ? <Badge variant="info">{stageName(requirement.appliesToStage)}</Badge>
            : <Badge variant="danger" data-testid={`requirement-stage-gone-${requirement.key}`}>{t.common.removedStage}: {requirement.appliesToStage}</Badge>)}
          {requirement.approvalMode && requirement.approvalMode !== 'NONE' && <Badge variant="purple">{d.approvalModes[requirement.approvalMode as keyof typeof d.approvalModes] ?? requirement.approvalMode}</Badge>}
          {requirement.mandatory && <Badge variant="warning">{d.mandatory}</Badge>}
          <span className="text-xs text-gray-500">#{requirement.order}</span>
          <div className="ml-auto flex flex-wrap justify-end gap-2"><May permission="content.write"><Button size="sm" variant="outline" onClick={() => edit(requirement)}>{d.edit}</Button>
            <Button size="sm" variant="outline" onClick={() => toggle(requirement)}>{requirement.active ? d.disable : d.enable}</Button>
            <Button size="sm" variant="outline" onClick={() => remove(requirement)} data-testid={`requirement-delete-${requirement.key}`}>{t.common.delete}</Button></May></div>
        </div>)}
      </div>
    </Card>

    <Card data-testid="admin-missing-documents">
      <CardHeader><CardTitle>{d.missingTitle}</CardTitle></CardHeader>
      <div className="mb-4 flex flex-wrap gap-3">
        <select aria-label={d.stageFilter} value={stageFilter} onChange={(e) => { set({ stage: e.target.value }); }} className="max-w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm"><option value="">{d.allStages}</option>{stages.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}</select>
        <select aria-label={d.role} value={roleFilter} onChange={(e) => { set({ role: e.target.value }); }} className="max-w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm">{ROLES.map((role) => <option key={role} value={role}>{d.roles[role]}</option>)}</select>
        <Input aria-label={d.search} placeholder={d.search} value={search} onChange={(e) => { set({ q: e.target.value }); }} className="max-w-xs" />
      </div>
      {missing.length === 0 ? <p className="text-sm text-gray-500">{d.noneMissing}</p> : <div className="divide-y divide-gray-100 dark:divide-gray-800">{missing.map((row) => <div key={row.user.id} className="py-3">
        <Link href={`/admin/candidates/${row.user.id}`} className="font-medium text-blue-600 hover:underline">{row.user.fullName}</Link>
        <p className="text-xs text-gray-500">{row.stages.map(stageName).join(', ') || d.noStage}</p>
        <div className="mt-2 flex flex-wrap gap-2">{row.missing.map((requirement) => <Badge key={requirement.id} variant="warning">{requirement.label}</Badge>)}</div>
      </div>)}</div>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-gray-800" data-testid="missing-documents-pagination">
        <p className="text-sm text-gray-500 dark:text-gray-400">{d.eligibleUsers.replace('{count}', String(eligibleUserCount))} · {d.page.replace('{page}', String(page))}</p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{t.common.prev}</Button>
          <Button type="button" variant="outline" size="sm" disabled={!hasNextPage} onClick={() => setPage((current) => current + 1)}>{t.common.next}</Button>
        </div>
      </div>
    </Card>
  </div>;
}
