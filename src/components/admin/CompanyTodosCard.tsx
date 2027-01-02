'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { OptionsError } from '@/components/ui/OptionsError';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { useShortList } from '@/components/ui/ShortList';
import { TodoRow, todoText, type Todo } from '@/components/todos/TodoRow';
import { useLocale, useT } from '@/i18n/client';
import { useMay, May } from '@/lib/adminTierClient';
import { interpolate } from '@/lib/interpolate';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useStaffOptions } from '@/lib/useOptions';
import { usePanelData } from '@/lib/usePanelData';
import { useSave } from '@/lib/useSave';

/**
 * What is to be done about a company, and who does it. The rows are ordinary
 * to-dos (ProjectTask.companyId): each also stands on its person's /todos, with
 * the same reminder on its day.
 */
export function CompanyTodosCard({ companyId }: { companyId: string }) {
  const t = useT();
  const locale = useLocale();
  const { data: session } = useSession();
  const me = session?.user.id ?? '';
  const mayWrite = useMay('company.write');
  const { data, failed, closed, reload } = usePanelData<{ todos: Todo[] }>(`/api/todos?companyId=${encodeURIComponent(companyId)}`);
  const staff = useStaffOptions(mayWrite);
  const people = staff.items.map((s) => ({ value: s.id, label: s.fullName }));
  const save = useSave();
  const confirm = useConfirm();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState('');
  const list = useShortList(data?.todos ?? [], 8, 'company-todos-more');

  const send = async (key: string, url: string, method: string, body?: unknown) => {
    setBusy(key);
    const res = await save(url, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    setBusy('');
    if (res.ok) reload();
    return res.ok;
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    if (await send('add', '/api/todos', 'POST', { title: title.trim(), dueDate: due || null, companyId, assigneeId: who || undefined })) {
      setTitle('');
      setDue('');
      list.open();
    }
  };
  const remove = async (todo: Todo) => {
    const message = interpolate(t.todos.confirmDelete, { title: todoText(todo, locale) });
    if (await confirm({ message, confirmLabel: t.common.delete, danger: true })) await send(todo.id, `/api/project-tasks/${todo.id}`, 'DELETE');
  };

  if (closed || (!mayWrite && data?.todos.length === 0)) return null;
  return (
    <Card className="mb-6" data-testid="company-todos">
      <CardHeader><CardTitle>{t.todos.personTitle}</CardTitle></CardHeader>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{t.todos.companyHint}</p>
      {failed && <LoadErrorLine onRetry={reload} testId="company-todos-load-error" />}
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {list.shown.map((todo) => (
          <TodoRow
            key={todo.id}
            todo={{ ...todo, company: null, canEdit: mayWrite && !todo.shared, canDelete: mayWrite }}
            busy={busy === todo.id}
            showAssignee
            people={people}
            onToggle={mayWrite ? () => void send(todo.id, `/api/project-tasks/${todo.id}`, 'PATCH', { done: !todo.done }) : undefined}
            onSave={mayWrite ? (_, change) => send(todo.id, `/api/project-tasks/${todo.id}`, 'PATCH', change) : undefined}
            onDelete={mayWrite ? () => void remove(todo) : undefined}
          />
        ))}
      </ul>
      {list.more}
      <May permission="company.write">
        <form onSubmit={add} className="mt-3 flex flex-wrap items-center gap-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t.todos.companyPlaceholder}
            aria-label={t.todos.companyPlaceholder}
            maxLength={TEXT_LIMITS.todoTitle}
            data-testid="company-todo-input"
            className="min-w-0 flex-1 basis-64 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
          />
          <div className="w-full sm:w-56">
            <SearchSelect
              label={t.todos.companyAssignee}
              hideLabel
              disabled={!me}
              value={who || me}
              onChange={setWho}
              options={people}
              testId="company-todo-assignee"
            />
          </div>
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            aria-label={t.todos.dueDateLabel}
            title={t.todos.dueDateLabel}
            data-testid="company-todo-due"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-40"
          />
          <Button type="submit" size="sm" variant="outline" loading={busy === 'add'} disabled={!title.trim()} data-testid="company-todo-add">
            <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> {t.todos.add}
          </Button>
        </form>
        <OptionsError of={[staff]} />
      </May>
    </Card>
  );
}
