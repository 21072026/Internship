'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { QuickDays } from '@/components/ui/QuickDays';
import { Button } from '@/components/ui/Button';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { RepeatSelect } from '@/components/todos/RepeatSelect';
import { useT } from '@/i18n/client';
import { TEXT_LIMITS } from '@/lib/textLimits';
import type { TodoRepeat } from '@/lib/todoRepeat';
import { useSave } from '@/lib/useSave';

/** What is to be done, who does it and by when: about one company, a line each about several, or the same line for several people. */
export function GiveTodoForm({ body, people = [], me = '', onDone }: {
  body: { companyId: string } | { companyIds: string[] } | { assigneeIds: string[] };
  /** Who can be given it; not asked where the body already names them. */
  people?: { value: string; label: string }[];
  /** The viewer, who does it unless somebody else is chosen. */
  me?: string;
  /** How many lines were written. */
  onDone: (count: number) => void;
}) {
  const t = useT();
  const save = useSave();
  const named = 'assigneeIds' in body;
  const placeholder = named ? t.todos.peoplePlaceholder : t.todos.companyPlaceholder;
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [repeat, setRepeat] = useState<TodoRepeat | ''>('');
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    const res = await save('/api/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, title: title.trim(), dueDate: due || null, repeatEvery: repeat || null, assigneeId: who || undefined }),
    });
    setBusy(false);
    if (!res.ok) return;
    const { todos } = (await res.json()) as { todos: unknown[] };
    setTitle('');
    setDue('');
    setRepeat('');
    onDone(todos.length);
  };

  return (
    <form onSubmit={add} className="mt-3 flex w-full flex-wrap items-center gap-2">
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={TEXT_LIMITS.todoTitle}
        data-testid="company-todo-input"
        className="min-w-0 flex-1 basis-64 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"
      />
      {!named && <div className="w-full sm:w-56">
        <SearchSelect
          label={t.todos.companyAssignee}
          hideLabel
          disabled={!me}
          value={who || me}
          onChange={setWho}
          options={people}
          testId="company-todo-assignee"
        />
      </div>}
      <input
        type="date"
        value={due}
        onChange={(e) => setDue(e.target.value)}
        aria-label={t.todos.dueDateLabel}
        title={t.todos.dueDateLabel}
        data-testid="company-todo-due"
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-40"
      />
      <RepeatSelect value={repeat} onChange={setRepeat} testId="company-todo-repeat" />
      <Button type="submit" size="sm" variant="outline" loading={busy} disabled={!title.trim()} data-testid="company-todo-add">
        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden /> {t.todos.add}
      </Button>
      {title.trim() && <QuickDays value={due} onPick={setDue} testId="company-todo" className="w-full" />}
    </form>
  );
}
