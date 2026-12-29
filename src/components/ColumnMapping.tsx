'use client';

import { useMemo, useState } from 'react';
import { useT } from '@/i18n/client';
import { parseDelimited } from '@/lib/importPreview';
import { applyMapping, hasHeaderRow, matchColumns, type ColumnMapping as Mapping, type ImportColumn } from '@/lib/importColumns';

/**
 * The columns of the list in the text box, and the text as it is sent (#4371).
 * The names are matched on their own; what the admin changes stays until the
 * header row itself changes.
 */
export function useColumnMapping(text: string, columns: readonly ImportColumn[]) {
  const table = useMemo(() => (text.trim() ? parseDelimited(text) : null), [text]);
  const headerId = table ? table.header.join('\u0000') : '';
  const [edits, setEdits] = useState<{ headerId: string; mapping: Mapping }>({ headerId: '', mapping: {} });
  // Without one known name the first line may still be a header in words of its
  // own; only a line that holds an address is certainly a person.
  const mappable = !!table && table.rows.length > 0 && table.header.length > 1 && (hasHeaderRow(table, columns) || !table.header.some((h) => h.includes('@')));
  const matched: Mapping = useMemo(() => (table ? matchColumns(table.header, columns) : {}), [table, columns]);
  const mapping: Mapping = useMemo(
    () => ({ ...matched, ...(edits.headerId === headerId ? edits.mapping : {}) }),
    [matched, edits, headerId],
  );
  return {
    header: mappable ? table.header : null,
    sample: table?.rows[0]?.values ?? [],
    mapping,
    /** What was recognized before any correction: a field stays in its place while it is being changed. */
    matched,
    set: (field: string, at: number | null) =>
      setEdits((prev) => {
        const next: Mapping = { ...(prev.headerId === headerId ? prev.mapping : {}), [field]: at };
        // One column of the file is one field.
        if (at !== null) for (const [other, taken] of Object.entries(mapping)) if (other !== field && taken === at) next[other] = null;
        return { headerId, mapping: next };
      }),
    /** What the server gets. */
    mapped: () => (mappable ? applyMapping(text, columns, mapping) : text),
    missing: mappable ? columns.filter((c) => c.required && mapping[c.field] === null) : [],
  };
}

const GRID = 'mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

export function ColumnMapping({ state, columns, labels }: {
  state: ReturnType<typeof useColumnMapping>;
  columns: readonly ImportColumn[];
  labels: Record<string, string>;
}) {
  const t = useT();
  const f = t.importFile;
  const { header, mapping, sample, missing } = state;
  if (!header) return null;
  const used = new Set(Object.values(mapping));
  const unused = header.filter((h, i) => h && !used.has(i));
  const count = columns.filter((c) => mapping[c.field] !== null).length;
  const first = columns.filter((c) => c.required || state.matched[c.field] !== null);
  const rest = columns.filter((c) => !first.includes(c));

  const field = (c: ImportColumn) => {
      const at = mapping[c.field];
      return (
        <label key={c.field} className="block min-w-0">
          <span className="block text-xs text-gray-600 dark:text-gray-400">
            {labels[c.field] ?? c.field}
            {c.required && ' *'}
          </span>
          <select
            value={at ?? ''}
            onChange={(e) => state.set(c.field, e.target.value === '' ? null : Number(e.target.value))}
            data-testid={`column-mapping-${c.field}`}
            className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900"
          >
            <option value="">{f.columnNone}</option>
            {header.map((h, i) => (
              <option key={i} value={i}>
                {h || f.columnUnnamed.replace('{n}', String(i + 1))}
              </option>
            ))}
          </select>
          {at !== null && sample[at] && <span className="mt-0.5 block truncate text-xs text-gray-500 dark:text-gray-400">{sample[at]}</span>}
        </label>
      );
  };

  return (
    <details
      className="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-700"
      data-testid="column-mapping"
      open={missing.length > 0 || unused.length > 0 || undefined}
    >
      <summary className="cursor-pointer font-medium text-gray-800 dark:text-gray-200">
        {f.columnsTitle} · {f.columnsMatched.replace('{n}', String(count)).replace('{total}', String(header.filter(Boolean).length))}
      </summary>
      {missing.length > 0 && (
        <p role="alert" className="mt-2 text-red-700 dark:text-red-400" data-testid="column-mapping-missing">
          {f.columnsMissing.replace('{fields}', missing.map((c) => labels[c.field] ?? c.field).join(', '))}
        </p>
      )}
      {unused.length > 0 && (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400" data-testid="column-mapping-unused">
          {f.columnsUnused.replace('{columns}', unused.join(', '))}
        </p>
      )}
      <div className={GRID}>{first.map(field)}</div>
      {rest.length > 0 && (
        <details className="mt-3" data-testid="column-mapping-rest">
          <summary className="cursor-pointer text-gray-700 dark:text-gray-300">{f.columnsRest.replace('{n}', String(rest.length))}</summary>
          <div className={GRID}>{rest.map(field)}</div>
        </details>
      )}
    </details>
  );
}
