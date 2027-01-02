'use client';

import { OptionsError } from '@/components/ui/OptionsError';
import { Select } from '@/components/ui/Select';
import { useLocale, useT } from '@/i18n/client';
import { useWholeOrg } from '@/lib/adminTierClient';
import { attributeFilterValue, attributeLabel, parseAttributeFilter, type AttributeTarget } from '@/lib/orgAttributesRule';
import { useOptions } from '@/lib/useOptions';

export interface ListAttribute { id: string; key: string; labelEn: string; labelTr: string; labelDe: string; type: string; appliesTo: string; options: string[] }

/** The organisation's own attributes of people or of companies, for a list: its filter and its columns. */
export function useListAttributes(target: AttributeTarget) {
  const got = useOptions<ListAttribute>(useWholeOrg() ? '/api/admin/attributes' : null, 'attributes');
  return { ...got, items: got.items.filter((a) => a.appliesTo === target) };
}

/** One attribute as a table column. */
export type AttributeColumn = `attr:${string}`;
export const attributeColumn = (a: { key: string }): AttributeColumn => `attr:${a.key}`;
export const isAttributeColumn = (c: string): c is AttributeColumn => c.startsWith('attr:');
/** What a record holds for such a column. */
export const attributeCell = (c: AttributeColumn, values: { value: string; attribute: { key: string } }[] | undefined) =>
  values?.find((v) => attributeColumn(v.attribute) === c)?.value;

/**
 * Narrows a list to one value of one of the organisation's own list attributes
 * (`?attr=<key>:<value>`). Nothing is drawn where there is none to choose from.
 */
export function AttributeFilter({ of: got, value, onChange, className, compact }: { of: ReturnType<typeof useListAttributes>; value: string; onChange: (value: string) => void; className?: string; /** Beside the low controls of a toolbar. */ compact?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const options = got.items
    .filter((a) => a.type === 'SELECT')
    .flatMap((a) => a.options.map((o) => ({ value: attributeFilterValue(a.key, o), label: o, group: attributeLabel(a, locale) })));
  // From a link or a saved view: an option the list has lost since stays readable and clearable.
  const asked = parseAttributeFilter(value);
  if (asked && !options.some((o) => o.value === value)) options.push({ value, label: asked.value, group: asked.key });
  if (options.length === 0) return <OptionsError of={[got]} />;
  return (
    <div className={className}>
      <Select
        data-testid="attribute-filter"
        className={compact ? 'min-h-0 px-3 py-1.5' : undefined}
        aria-label={t.recordAttributes.title}
        options={[{ value: '', label: `${t.recordAttributes.title}: ${t.common.all}` }, ...options]}
        value={asked ? value : ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
