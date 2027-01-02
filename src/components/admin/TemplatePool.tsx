'use client';

import { fieldKeys } from '@/components/ui/fieldKeys';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { DraftFromBrief, TranslationFillButton } from '@/components/ai/TranslationFill';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { NoMatches } from '@/components/ui/NoMatches';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { useT } from '@/i18n/client';
import { locales, type Locale } from '@/i18n/config';
import { adminFailure } from '@/lib/adminFailure';
import { matchesSearch } from '@/lib/searchText';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { May } from '@/lib/adminTierClient';

// What the three template screens share (goals, canned replies, session
// guides): the pool read from one endpoint and written back to it, and the
// searchable list whose rows open in place for editing. What a template IS —
// its fields, its editor, how a row reads — stays in each page.

export type Translations = Partial<Record<Locale, string>>;

export interface TemplatePool<T> {
  templates: T[];
  loading: boolean;
  /** The read failed: the list says so instead of "no templates". */
  failed: boolean;
  reload: () => Promise<void>;
  setLoading: (loading: boolean) => void;
  /** The template being written, `'create'`, or empty. */
  busy: string;
  error: string;
  setError: (error: string) => void;
  editingId: string | null;
  setEditingId: (id: string | null) => void;
  search: string;
  setSearch: (search: string) => void;
  /** Writes, then reads the pool again. False when refused; `error` says why. */
  call: (method: string, body: unknown, key: string) => Promise<boolean>;
}

export function useTemplatePool<T>(
  endpoint: string,
  { query = '', codes }: { query?: string; codes?: Record<string, string> } = {},
): TemplatePool<T> {
  const t = useT();
  const [templates, setTemplates] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    const got = await loadJson<{ templates?: T[] }>(`${endpoint}${query}`);
    setFailed(got.state !== 'ok');
    if (got.state === 'ok') setTemplates(got.data.templates ?? []);
    setLoading(false);
  }, [endpoint, query]);
  useEffect(() => { load(); }, [load]);

  const call = async (method: string, body: unknown, key: string) => {
    setBusy(key);
    setError('');
    try {
      const res = await sendRequest(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(adminFailure(res, await res.json().catch(() => ({})), t, { codes }));
        return false;
      }
      await load();
      return true;
    } finally {
      setBusy('');
    }
  };

  return { templates, loading, failed, reload: load, setLoading, busy, error, setError, editingId, setEditingId, search, setSearch, call };
}

/** Names the languages a template is not written in yet; nothing when it has them all. */
export function MissingLanguages({ translations, label }: { translations: Translations; label: string }) {
  const missing = locales.filter((l) => !translations[l]);
  if (missing.length === 0) return null;
  return (
    <span className="text-amber-600 dark:text-amber-500">
      {label.replace('{langs}', missing.map((l) => l.toUpperCase()).join(', '))}
    </span>
  );
}

/** The two AI helpers above a set of language fields. */
export function TranslationTools({
  value,
  machine,
  purpose,
  onFilled,
  idPrefix,
}: {
  value: Translations;
  machine: Locale[];
  purpose: 'goal_template' | 'message_template';
  onFilled: (next: Translations, machine: Locale[]) => void;
  idPrefix: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <DraftFromBrief value={value} purpose={purpose} onDrafted={onFilled} testId={`${idPrefix}-draft`} />
      <TranslationFillButton value={value} machine={machine} purpose={purpose} onFilled={onFilled} testId={`${idPrefix}-translate`} />
    </div>
  );
}

export function TemplateList<T extends { id: string }>({
  pool,
  name,
  actionName = name,
  title,
  searchPlaceholder,
  none,
  className,
  rowClassName = 'py-3',
  searchTexts,
  renderRow,
  renderEditor,
  confirmDelete,
  onEdit,
  onSave,
}: {
  pool: TemplatePool<T>;
  /** Test-id stem: `<name>-<id>`, `<name>-search`, `<name>s-empty`. */
  name: string;
  /** Stem of the edit / save / delete buttons where it differs from `name`. */
  actionName?: string;
  title: string;
  searchPlaceholder: string;
  none: string;
  className: string;
  rowClassName?: string;
  searchTexts: (tpl: T) => string[];
  renderRow: (tpl: T) => ReactNode;
  renderEditor: (tpl: T) => ReactNode;
  /** The question asked before this template goes. */
  confirmDelete: (tpl: T) => string;
  /** Fill the page's editor with this template; the row opens by itself. */
  onEdit: (tpl: T) => void;
  onSave: (id: string) => void;
}) {
  const t = useT();
  const { templates, loading, failed, reload, busy, editingId, setEditingId, search, setSearch, call } = pool;
  const [pendingDelete, setPendingDelete] = useState<{ id: string; message: string } | null>(null);

  const confirmRemove = async () => {
    if (!pendingDelete || busy === pendingDelete.id) return;
    await call('DELETE', { id: pendingDelete.id }, pendingDelete.id);
    setPendingDelete(null);
  };

  const q = search.trim();
  const filtered = templates.filter((tpl) => matchesSearch(q, searchTexts(tpl)));

  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && q !== '' ? resultCountMessage(t.a11y, filtered.length) : null);

  return (
    <>
      <Card className={className}>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <div className="mb-3">
          {/* AdminNav renders its own search input on every admin page, so the
              specs target this one by its test id. */}
          <Input
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            data-testid={`${name}-search`}
          />
        </div>

        {loading ? (
          <SkeletonRows rows={5} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void reload()} />
        ) : filtered.length === 0 ? (
          q ? <NoMatches onClear={() => setSearch('')} /> : <EmptyState testId={`${name}s`} title={none} />
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {filtered.map((tpl) => (
              <li key={tpl.id} className={rowClassName} data-testid={`${name}-${tpl.id}`}>
                {editingId === tpl.id ? (
                  <div onKeyDown={fieldKeys} className="space-y-3">
                    {renderEditor(tpl)}
                    <div className="flex justify-end gap-2">
                      <Button type="button" size="sm" variant="ghost" data-escape onClick={() => setEditingId(null)}>
                        <X className="mr-1 h-3.5 w-3.5" /> {t.common.cancel}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        loading={busy === tpl.id}
                        data-enter
                        onClick={() => onSave(tpl.id)}
                        data-testid={`save-${actionName}-${tpl.id}`}
                      >
                        <Check className="mr-1 h-3.5 w-3.5" /> {t.common.save}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">{renderRow(tpl)}</div>
                    <May permission="content.write"><button
                      type="button"
                      onClick={() => {
                        setEditingId(tpl.id);
                        onEdit(tpl);
                      }}
                      aria-label={t.common.edit}
                      title={t.common.edit}
                      className="text-gray-400 hover:text-blue-600"
                      data-testid={`edit-${actionName}-${tpl.id}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete({ id: tpl.id, message: confirmDelete(tpl) })}
                      disabled={busy === tpl.id}
                      aria-label={t.common.delete}
                      title={t.common.delete}
                      className="text-gray-400 hover:text-red-600"
                      data-testid={`delete-${actionName}-${tpl.id}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button></May>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={pendingDelete !== null}
        message={pendingDelete?.message ?? ''}
        cancelLabel={t.common.cancel}
        confirmLabel={t.common.delete}
        variant="danger"
        loading={pendingDelete ? busy === pendingDelete.id : false}
        onConfirm={confirmRemove}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}
