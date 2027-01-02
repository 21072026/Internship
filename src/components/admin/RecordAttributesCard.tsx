'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { Select } from '@/components/ui/Select';
import { useLocale, useT } from '@/i18n/client';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { adminFailure } from '@/lib/adminFailure';
import { May } from '@/lib/adminTierClient';
import { MAX_VALUE_LENGTH, attributeLabel } from '@/lib/orgAttributesRule';
import type { RecordAttribute } from '@/lib/recordAttributes';
import { recordChanged } from '@/lib/recordChange';
import { formatDate } from '@/lib/relativeTime';
import { sendRequest } from '@/lib/sendRequest';
import { usePanelData } from '@/lib/usePanelData';

/**
 * The organisation's own attributes on one person or company. Nothing is drawn
 * where the organisation keeps none for that kind of record.
 */
export function RecordAttributesCard({ className, ...of }: { className?: string } & ({ userId: string } | { companyId: string })) {
  const t = useT();
  const locale = useLocale();
  const c = t.recordAttributes;
  const url = 'userId' in of ? `/api/admin/people/${of.userId}/attributes` : `/api/admin/companies/${of.companyId}/attributes`;
  const { data, failed, reload } = usePanelData<{ attributes: RecordAttribute[] }>(url);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const attributes = data?.attributes ?? [];
  const changed = Object.fromEntries(Object.entries(draft ?? {}).filter(([id, value]) => value.trim() !== (attributes.find((a) => a.id === id)?.value ?? '')));
  useUnsavedChanges(Object.keys(changed).length > 0);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await sendRequest(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: changed }) });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError({ id: body.attributeId ?? '', text: adminFailure(res, body, t, { codes: { ...c.refused } }) });
        return;
      }
      setDraft(null);
      reload();
      recordChanged();
    } finally {
      setSaving(false);
    }
  };

  if (failed) return <LoadErrorLine onRetry={reload} testId="record-attributes-load-error" />;
  if (attributes.length === 0) return null;

  const shown = (a: RecordAttribute) => (a.value === null ? t.common.none : a.type === 'DATE' ? formatDate(a.value, locale) : a.type === 'NUMBER' ? Number(a.value).toLocaleString(locale, { maximumFractionDigits: 20 }) : a.value);
  const field = (a: RecordAttribute) => {
    const props = {
      label: attributeLabel(a, locale),
      value: draft?.[a.id] ?? '',
      error: error?.id === a.id ? error.text : undefined,
      'data-testid': `record-attribute-${a.key}-input`,
    };
    const change = (value: string) => setDraft((d) => ({ ...d, [a.id]: value }));
    if (a.type !== 'SELECT') {
      return <Input key={a.id} {...props} type={a.type === 'DATE' ? 'date' : 'text'} inputMode={a.type === 'NUMBER' ? 'decimal' : undefined} maxLength={a.type === 'DATE' ? undefined : MAX_VALUE_LENGTH} onChange={(e) => change(e.target.value)} />;
    }
    // A value the list no longer offers stays until another is chosen.
    const options = a.value !== null && !a.options.includes(a.value) ? [a.value, ...a.options] : a.options;
    return <Select key={a.id} {...props} options={[{ value: '', label: t.common.none }, ...options.map((o) => ({ value: o, label: o }))]} onChange={(e) => change(e.target.value)} />;
  };

  return (
    <Card className={className} data-testid="record-attributes">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <CardTitle>{c.title}</CardTitle>
          {!draft && (
            <May permission={'userId' in of ? 'user.write' : 'company.write'}>
              <Button size="sm" variant="outline" onClick={() => { setError(null); setDraft(Object.fromEntries(attributes.map((a) => [a.id, a.value ?? '']))); }} data-testid="record-attributes-edit">{t.common.edit}</Button>
            </May>
          )}
        </div>
      </CardHeader>
      {draft ? (
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{attributes.map(field)}</div>
          {error && !attributes.some((a) => a.id === error.id) && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error.text}</p>}
          <div className="flex gap-2">
            <Button type="submit" size="sm" loading={saving} disabled={Object.keys(changed).length === 0} data-testid="record-attributes-save">{t.common.save}</Button>
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setDraft(null)}>{t.common.cancel}</Button>
          </div>
        </form>
      ) : (
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {attributes.map((a) => (
            <div key={a.id} className="min-w-0" data-testid={`record-attribute-${a.key}`}>
              <dt className="text-xs text-gray-500">{attributeLabel(a, locale)}</dt>
              <dd className="break-words text-sm text-gray-900 dark:text-gray-100">{shown(a)}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}
