'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ListChecks, Plus } from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/Card';
import { QuickDays } from '@/components/ui/QuickDays';
import { Button } from '@/components/ui/Button';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { TodoRow, type Todo } from '@/components/todos/TodoRow';
import { useT } from '@/i18n/client';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { sendRequest } from '@/lib/sendRequest';
import { TEXT_LIMITS } from '@/lib/textLimits';

// What else there is to do about this lead (#4273): the follow-up above stays
// the ONE next step with the contact, this is the work around it (send the
// price list, prepare the contract). The rows are the owner's ordinary to-dos,
// so they are on /todos and in the Today card too. Read-only for everybody else.
export function LeadTodosCard({ relationId, todos, canAdd }: { relationId: string; todos: Todo[]; canAdd: boolean }) {
  const t = useT();
  const s = t.sales.lead.todos;
  const router = useRouter();
  const confirm = useConfirm();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  if (!canAdd && todos.length === 0) return null;

  const send = async (url: string, method: string, body: unknown, key: string): Promise<boolean> => {
    setBusy(key);
    setError('');
    const res = await sendRequest(url, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    setBusy('');
    if (!res.ok) {
      setError(apiErrorMessage(res, t.common, t.common.error));
      return false;
    }
    router.refresh();
    return true;
  };

  const add = async () => {
    if (busy) return;
    if (!title.trim()) return setError(t.common.fieldErrors.required);
    if (await send('/api/todos', 'POST', { title: title.trim(), dueDate: due || null, relationId }, 'add')) {
      setTitle('');
      setDue('');
    }
  };

  const patch = (todo: Todo, body: object) => send(`/api/project-tasks/${todo.id}`, 'PATCH', body, todo.id);

  return (
    <Card padding="sm" data-testid="lead-todos">
      <CardTitle className="flex items-center gap-2 text-base">
        <ListChecks className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        {s.title}
      </CardTitle>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{s.hint}</p>
      {todos.length > 0 && (
        <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-800" data-testid="lead-todos-list">
          {todos.map((todo) => (
            <TodoRow
              key={todo.id}
              todo={todo}
              busy={busy === todo.id}
              onToggle={todo.canCheck ? () => void patch(todo, { done: !todo.done }) : undefined}
              onSave={todo.canEdit ? (_, change) => patch(todo, change) : undefined}
              onDelete={
                todo.canDelete
                  ? async () => {
                      if (await confirm({ message: t.todos.confirmDelete.replace('{title}', todo.title), confirmLabel: t.common.delete, danger: true })) {
                        await send(`/api/project-tasks/${todo.id}`, 'DELETE', undefined, todo.id);
                      }
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {canAdd && (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={s.placeholder}
            aria-label={s.placeholder}
            maxLength={TEXT_LIMITS.todoTitle}
            data-testid="lead-todo-input"
            className="min-w-0 flex-1 basis-48 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
          />
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            aria-label={t.todos.dueDateLabel}
            title={t.todos.dueDateLabel}
            data-testid="lead-todo-due"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
          />
          <Button type="submit" size="sm" variant="outline" loading={busy === 'add'} data-testid="lead-todo-add">
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {t.todos.add}
          </Button>
          {title.trim() && <QuickDays value={due} onPick={setDue} testId="lead-todo" className="w-full" />}
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-600" data-testid="lead-todo-error">{error}</p>}
    </Card>
  );
}
