'use client';

import { useState } from 'react';
import { ListChecks } from 'lucide-react';
import { GiveTodoForm } from '@/components/admin/GiveTodoForm';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';

/** Above the mentor list: tick everyone on it, and give the ticked ones the same to-do. */
export function MentorBulkBar({ ids, selected, onSelect }: { ids: string[]; selected: string[]; onSelect: (ids: string[]) => void }) {
  const t = useT();
  const toast = useToast();
  const [giving, setGiving] = useState(false);
  const all = ids.length > 0 && selected.length === ids.length;

  return (
    <div className="mb-2 flex min-h-11 flex-wrap items-center gap-3 text-sm">
      <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
        <input type="checkbox" checked={all} onChange={() => onSelect(all ? [] : ids)} data-testid="mentors-select-all" />
        {t.todos.tickAll}
      </label>
      {selected.length > 0 && (
        <>
          <span className="text-gray-600 dark:text-gray-300">{t.todos.ticked.replace('{n}', String(selected.length))}</span>
          <Button size="sm" variant="outline" aria-expanded={giving} onClick={() => setGiving((on) => !on)} data-testid="mentors-bulk-todo">
            <ListChecks className="h-4 w-4" aria-hidden />
            {t.todos.giveMany}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onSelect([])}>{t.todos.untick}</Button>
        </>
      )}
      {giving && selected.length > 0 && (
        <div className="w-full rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="mentors-todo-form">
          <p className="text-xs text-gray-500 dark:text-gray-400">{t.todos.givePeopleHint}</p>
          <GiveTodoForm
            body={{ assigneeIds: selected }}
            onDone={(count) => {
              toast(t.todos.givenMany.replace('{n}', String(count)), 'success');
              setGiving(false);
              onSelect([]);
            }}
          />
        </div>
      )}
    </div>
  );
}
