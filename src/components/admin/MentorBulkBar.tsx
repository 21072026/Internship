'use client';

import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useState } from 'react';
import { ListChecks } from 'lucide-react';
import { PeopleTodoPanel } from '@/components/admin/PeopleTodoPanel';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';

/** Above the mentor list: tick everyone on it, and give the ticked ones the same to-do. */
export function MentorBulkBar({ ids, selected, onSelect }: { ids: string[]; selected: string[]; onSelect: (ids: string[]) => void }) {
  const t = useT();
  const [giving, setGiving] = useState(false);
  const all = ids.length > 0 && selected.length === ids.length;

  return (
    <div className={`mb-2 flex min-h-11 flex-wrap items-center gap-3 text-sm ${selected.length > 0 ? STICKY_BAR : ''}`}>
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
        <PeopleTodoPanel testId="mentors-todo-form" ids={selected} onDone={() => { setGiving(false); onSelect([]); }} />
      )}
    </div>
  );
}
