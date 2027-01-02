'use client';

import { useState } from 'react';
import type { useListAttributes } from '@/components/admin/AttributeFilter';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useLocale, useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { May } from '@/lib/adminTierClient';
import { MAX_VALUE_LENGTH, attributeLabel, type AttributeTarget } from '@/lib/orgAttributesRule';
import { sendRequest } from '@/lib/sendRequest';

const BOX = 'min-h-9 max-w-[14rem] rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-900';

/** In a list's selection bar: one of the organisation's own attributes set, or taken off, on every ticked record. */
export function BulkAttribute({ target, attributes, ids, onDone }: {
  target: AttributeTarget;
  attributes: ReturnType<typeof useListAttributes>['items'];
  ids: string[];
  onDone: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const c = t.recordAttributes;
  const toast = useToast();
  const [id, setId] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState<'set' | 'clear' | null>(null);
  const attribute = attributes.find((a) => a.id === id);
  if (attributes.length === 0) return null;

  const run = async (how: 'set' | 'clear') => {
    setBusy(how);
    const res = await sendRequest(`/api/admin/attributes/values${target === 'COMPANY' ? '?target=COMPANY' : ''}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, attributeId: id, value: how === 'set' ? value : '' }),
    });
    setBusy(null);
    if (!res.ok) {
      toast(adminFailure(res, await res.json().catch(() => ({})), t, { codes: { ...c.refused } }), 'error');
      return;
    }
    const { changed } = (await res.json()) as { changed: number };
    toast((how === 'set' ? c.bulkDone : c.bulkCleared).replace('{n}', String(changed)), 'success');
    setId('');
    setValue('');
    onDone();
  };

  return (
    <May permission={target === 'USER' ? 'user.write' : 'company.write'}>
      <select aria-label={c.title} data-testid="bulk-attribute" value={id} onChange={(e) => { setId(e.target.value); setValue(''); }} className={BOX}>
        <option value="">{c.title}</option>
        {attributes.map((a) => <option key={a.id} value={a.id}>{attributeLabel(a, locale)}</option>)}
      </select>
      {attribute && (
        <>
          {attribute.type === 'SELECT' ? (
            <select aria-label={attributeLabel(attribute, locale)} data-testid="bulk-attribute-value" value={value} onChange={(e) => setValue(e.target.value)} className={BOX}>
              <option value="">{attributeLabel(attribute, locale)}</option>
              {attribute.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input
              aria-label={attributeLabel(attribute, locale)}
              data-testid="bulk-attribute-value"
              type={attribute.type === 'DATE' ? 'date' : 'text'}
              inputMode={attribute.type === 'NUMBER' ? 'decimal' : undefined}
              maxLength={attribute.type === 'DATE' ? undefined : MAX_VALUE_LENGTH}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className={BOX}
            />
          )}
          <Button size="sm" variant="outline" disabled={!value.trim() || busy !== null} loading={busy === 'set'} onClick={() => void run('set')} data-testid="bulk-attribute-set">{c.bulkSet}</Button>
          <Button size="sm" variant="outline" disabled={busy !== null} loading={busy === 'clear'} onClick={() => void run('clear')} data-testid="bulk-attribute-clear">{c.bulkClear}</Button>
        </>
      )}
    </May>
  );
}
