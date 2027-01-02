'use client';

import { useCallback, useEffect, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { QuickDays } from '@/components/ui/QuickDays';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useT, useLocale } from '@/i18n/client';
import { useShortList } from '@/components/ui/ShortList';
import { resolveTemplateTitle } from '@/lib/goalTemplates';
import { TEXT_LIMITS } from '@/lib/textLimits';
import type { Locale } from '@/i18n/config';
import { TodoRow, type Todo } from '@/components/todos/TodoRow';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { loadJson } from '@/lib/loadJson';
import { useOptions } from '@/lib/useOptions';
import { OptionsError } from '@/components/ui/OptionsError';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useMay, useWholeOrg } from '@/lib/adminTierClient';

// One person's to-do list as their mentor (or an admin) sees it, plus the box to
// put something on it (#1113).
//
// Two things a mentor could not do before: hand someone a to-do without a project
// to hang it on, and see everything they are carrying in one list. Both live here.
// What they *cannot* see is a line the person wrote for themselves — the API
// leaves those out of someone else's view.
//
// A to-do sent from the shared pool keeps a reference to it, so rewording the
// pool entry later reaches this person too, in their own language.

interface PoolTemplate {
  id: string;
  title: string;
  translations: Partial<Record<Locale, string>>;
  useCount: number;
}

export function PersonTodos({
  userId,
  fullName,
  className,
}: {
  userId: string;
  fullName?: string;
  className?: string;
}) {
  const t = useT();
  const mayWrite = useMay('relation.write');
  const wholeOrg = useWholeOrg();
  const locale = useLocale();
  const [todos, setTodos] = useState<Todo[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [showPool, setShowPool] = useState(false);
  const poolOptions = useOptions<PoolTemplate>(showPool ? '/api/todos/templates' : null, 'templates');
  const pool = poolOptions.items;
  const [draft, setDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const name = fullName ?? '';
  const list = useShortList(todos, 8, 'person-todos-more');

  const load = useCallback(async () => {
    const got = await loadJson<{ todos?: Todo[] }>(`/api/todos?userId=${encodeURIComponent(userId)}`);
    if (got.state === 'ok') setTodos(got.data.todos ?? []);
    setLoadFailed(got.state === 'failed');
    setLoaded(true);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const call = async (url: string, method: string, body: unknown, key: string) => {
    setBusy(key);
    setError('');
    try {
      const res = await fetch(url, {
        method,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      if (!res.ok) throw new ShownError(apiFailure(res, await res.json().catch(() => ({})), t));
      await load();
      return true;
    } catch (e) {
      setError(shownMessage(e, t.common.error));
      return false;
    } finally {
      setBusy('');
    }
  };

  const assign = async () => {
    const title = draft.trim();
    if (!title) return;
    // The deadline travels with the to-do (#2440); an empty field is no date.
    if (await call('/api/todos', 'POST', { title, assigneeId: userId, dueDate: dueDraft || null }, 'assign')) {
      setDraft('');
      setDueDraft('');
      list.open();
    }
  };

  const sendPicked = async () => {
    if (picked.length === 0) return;
    if (
      await call(
        '/api/todos',
        'POST',
        { templateIds: picked, assigneeId: userId, dueDate: dueDraft || null },
        'pool'
      )
    ) {
      setPicked([]);
      setDueDraft('');
      list.open();
    }
  };

  const toggle = (todo: Todo) => call(`/api/project-tasks/${todo.id}`, 'PATCH', { done: !todo.done }, todo.id);
  const remove = (todo: Todo) => setPendingDelete({ id: todo.id, title: todo.title });

  const confirmRemove = async () => {
    if (!pendingDelete || busy === pendingDelete.id) return;
    await call(`/api/project-tasks/${pendingDelete.id}`, 'DELETE', undefined, pendingDelete.id);
    setPendingDelete(null);
  };

  if (!loaded) return null;

  const doneCount = todos.filter((x) => x.done).length;

  return (
    <>
    <Card className={className} data-testid="person-todos">
      <CardHeader>
        <CardTitle>{t.todos.personTitle}</CardTitle>
        <CardDescription>
          {todos.length > 0
            ? t.todos.done.replace('{done}', String(doneCount)).replace('{total}', String(todos.length))
            : loadFailed ? '' : t.todos.personNone}
        </CardDescription>
      </CardHeader>

      {loadFailed && <LoadErrorLine onRetry={() => void load()} testId="person-todos-load-error" />}
      {todos.length > 0 && (
        <div className="mb-4"><ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {list.shown.map((todo) => (
            <TodoRow key={todo.id} todo={todo} busy={busy === todo.id} onToggle={mayWrite ? toggle : undefined} onDelete={mayWrite ? remove : undefined} />
          ))}
        </ul>{list.more}</div>
      )}

      {mayWrite && <div className="space-y-3 border-t border-gray-100 pt-3 dark:border-gray-800">
        {/* Wraps by its own width, not the screen's: the card is a third of the
            row on the candidate page, and there the title field was 20px wide. */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); assign(); } }}
            aria-label={t.todos.assignPlaceholder.replace('{name}', name)}
            placeholder={t.todos.assignPlaceholder.replace('{name}', name)}
            maxLength={TEXT_LIMITS.todoTitle}
            data-testid="assign-todo-input"
            className="min-w-[12rem] flex-1 basis-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:basis-48"
          />
          <input
            type="date"
            value={dueDraft}
            onChange={(e) => setDueDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); assign(); } }}
            aria-label={t.todos.dueDateLabel}
            title={t.todos.dueDateLabel}
            data-testid="assign-todo-due"
            className="w-full shrink-0 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-40"
          />
          <Button type="button" size="sm" variant="outline" className="w-full sm:w-auto" loading={busy === 'assign'} onClick={assign} data-testid="assign-todo">
            <Plus className="mr-1 h-3.5 w-3.5" /> {t.todos.assign}
          </Button>
          {draft.trim() && <QuickDays value={dueDraft} onPick={setDueDraft} testId="assign-todo" className="w-full" />}
        </div>

        {wholeOrg && <button
          type="button"
          onClick={() => setShowPool((v) => !v)}
          aria-expanded={showPool}
          className="text-sm font-medium text-gray-700 hover:text-blue-600 dark:text-gray-200"
          data-testid="toggle-todo-pool"
        >
          {t.todos.fromPool}
        </button>}

        {showPool && (
          <div className="space-y-2 rounded-xl border border-gray-200 p-3 dark:border-gray-800">
            <p className="text-xs text-gray-500">{t.todos.poolHint}</p>
            {poolOptions.failed ? (
              <OptionsError of={[poolOptions]} testId="todo-pool-load-error" />
            ) : pool.length === 0 ? (
              <p className="text-xs text-gray-400">{t.todos.poolEmpty}</p>
            ) : (
              <ul className="space-y-1">
                {pool.map((tpl) => (
                  <li key={tpl.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={picked.includes(tpl.id)}
                      aria-label={resolveTemplateTitle(tpl, locale)}
                      onChange={(e) => setPicked((prev) => (e.target.checked ? [...prev, tpl.id] : prev.filter((id) => id !== tpl.id)))}
                      data-testid={`pool-template-${tpl.id}`}
                    />
                    <span className="min-w-0 break-words text-gray-700 dark:text-gray-200">
                      {resolveTemplateTitle(tpl, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" loading={busy === 'pool'} disabled={picked.length === 0} onClick={sendPicked} data-testid="send-pool-todos">
                <Send className="mr-1 h-3.5 w-3.5" /> {t.todos.send}
              </Button>
              {pool.length > 0 && (
                <button type="button" onClick={() => setPicked(pool.map((x) => x.id))} className="text-xs text-blue-600 hover:underline">
                  {t.todos.selectAll}
                </button>
              )}
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      </div>}
    </Card>
    <ConfirmDialog
      open={pendingDelete !== null}
      message={pendingDelete ? t.todos.confirmDelete.replace('{title}', pendingDelete.title) : ''}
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
