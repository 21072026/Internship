'use client';

import { GiveTodoForm } from '@/components/admin/GiveTodoForm';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';

/** The same to-do for everybody ticked in a list of people. */
export function PeopleTodoPanel({ ids, onDone, testId }: { ids: string[]; onDone: () => void; testId: string }) {
  const t = useT();
  const toast = useToast();
  return (
    <div className="w-full rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900" data-testid={testId}>
      <p className="text-xs text-gray-500 dark:text-gray-400">{t.todos.givePeopleHint}</p>
      <GiveTodoForm
        body={{ assigneeIds: ids }}
        onDone={(count) => {
          toast(t.todos.givenMany.replace('{n}', String(count)), 'success');
          onDone();
        }}
      />
    </div>
  );
}
