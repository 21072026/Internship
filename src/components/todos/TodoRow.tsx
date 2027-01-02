'use client';

import { useState } from 'react';
import Link from 'next/link';
import { QuickDays } from '@/components/ui/QuickDays';
import { AlertTriangle, Archive, ArchiveRestore, CalendarClock, Check, CheckCircle2, Circle, Pencil, Repeat, Trash2, X } from 'lucide-react';
import { useT, useLocale } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { SearchSelect } from '@/components/ui/SearchSelect';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { resolveTemplateTitle } from '@/lib/goalTemplates';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { taskDueState, type TaskDueTone } from '@/lib/taskDue';
import { RepeatSelect } from '@/components/todos/RepeatSelect';
import type { TodoRepeat } from '@/lib/todoRepeat';
import type { Locale } from '@/i18n/config';

// One line of a to-do list (#1113).
//
// The wording is resolved *here*, not on the server: a to-do that came from the
// shared pool carries its template, so it reads in the viewer's own language and
// follows any later rewording. A hand-written one is its own text and never moves.
//
// The due-date chip (#2440) is classified here for the same reason: `taskDue.ts`
// decides what "late" means, and it means it on the READER's calendar day.

// The stage clock's tones, on purpose (`StageClockChip`): the same red already
// means "past the date somebody agreed to" on the board and in the aging report,
// and a to-do is not a different kind of late. `bg-*-50` + `text-*-700` is the
// pairing globals.css rescues from dark-on-dark under html.dark, so no per-
// element dark: utility is needed.
//
// The tone is never the only thing said — every chip also carries the words
// ("Overdue", "Due today", "Due 21.09.2026"). Colour alone is WCAG 1.4.1, and
// the repo's a11y gate is there to keep it that way.
const DUE_TONE_CLASS: Record<TaskDueTone, string> = {
  overdue: 'text-red-700 bg-red-50 border-red-200',
  today: 'text-amber-700 bg-amber-50 border-amber-200',
  upcoming: 'text-gray-500 bg-gray-50 border-gray-200',
};

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  doneAt: string | null;
  archived: boolean;
  createdAt: string;
  dueDate: string | null;
  /** It comes back once it is ticked. */
  repeatEvery?: TodoRepeat | null;
  canRepeat?: boolean;
  project: { id: string; name: string } | null;
  /** The sales lead it is about (#4273), for that lead's owner. */
  lead?: { id: string; name: string } | null;
  /** The company it is about, for its assignee and the administrators. */
  company?: { id: string; name: string } | null;
  author: { id: string; fullName: string } | null;
  assignee?: { id: string; fullName: string; role?: string } | null;
  template: { id: string; title: string; translations: Partial<Record<Locale, string>>; archived: boolean } | null;
  shared: boolean;
  canCheck: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

/** What an edit of the line sends: everything it shows, in one request. */
export interface TodoChange {
  title: string;
  dueDate: string | null;
  repeatEvery?: TodoRepeat | null;
  assigneeId?: string;
}

export function todoText(todo: Todo, locale: string): string {
  return todo.template ? resolveTemplateTitle(todo.template, locale) : todo.title;
}

/** The `YYYY-MM-DD` an <input type="date"> wants, read off the stored day's UTC parts. */
export function dueDateInputValue(todo: Todo): string {
  return todo.dueDate ? todo.dueDate.slice(0, 10) : '';
}

export function TodoRow({
  todo,
  busy,
  showAssignee = false,
  companyHref,
  personHref,
  onToggle,
  onArchive,
  onSave,
  people,
  onDelete,
}: {
  todo: Todo;
  busy: boolean;
  /** Team list: every row belongs to somebody else, so say whose it is. */
  showAssignee?: boolean;
  /** Where the company's name leads; without it the name is plain text. */
  companyHref?: (id: string) => string;
  /** The same for the person whose to-do it is; null where they have no page. */
  personHref?: (person: { id: string; role?: string }) => string | null;
  onToggle?: (todo: Todo) => void;
  onArchive?: (todo: Todo, archived: boolean) => void;
  /** Wording and date are edited together, and saved in one request. */
  onSave?: (todo: Todo, patch: TodoChange) => Promise<boolean>;
  /** Who else may take it over: offered while the line is being edited. */
  people?: { value: string; label: string }[];
  onDelete?: (todo: Todo) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('');
  const [repeatDraft, setRepeatDraft] = useState<TodoRepeat | ''>('');
  const [whoDraft, setWhoDraft] = useState('');
  const text = todoText(todo, locale);
  const personPage = todo.assignee ? personHref?.(todo.assignee) ?? null : null;
  const due = taskDueState(todo.dueDate);
  // The stored value names a UTC day (src/lib/taskDue.ts § rule 2), so it is
  // read back on that clock — otherwise everyone west of UTC sees it a day early.
  const dueLabel = todo.dueDate ? formatDate(todo.dueDate, locale, { timeZone: 'UTC' }) : '';
  // A finished to-do keeps its date and drops the alarm: it is no longer late.
  const dueTone = todo.done ? 'upcoming' : (due?.tone ?? 'upcoming');
  const dueLate = !todo.done && due?.overdue === true;
  const dueText = dueLate
    ? t.todos.overdueBadge
    : dueTone === 'today' && !todo.done
      ? t.todos.dueToday
      : t.todos.dueOn.replace('{date}', dueLabel);

  const startEdit = () => {
    setDraft(text);
    setDueDraft(dueDateInputValue(todo));
    setRepeatDraft(todo.repeatEvery ?? '');
    setWhoDraft(todo.assignee?.id ?? '');
    setEditing(true);
  };

  const save = async () => {
    const next = draft.trim();
    if (!next || !onSave) return setEditing(false);
    // An emptied date field clears the date — null, not "today".
    const handed = whoDraft && whoDraft !== todo.assignee?.id ? { assigneeId: whoDraft } : {};
    if (await onSave(todo, { title: next, dueDate: dueDraft || null, ...(todo.canRepeat ? { repeatEvery: repeatDraft || null } : {}), ...handed })) setEditing(false);
  };

  if (editing) {
    return (
      <li className="flex flex-col gap-2 py-1.5 sm:flex-row sm:flex-wrap sm:items-center" data-testid={`todo-${todo.id}`}>
        <input aria-label={t.common.edit}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') setEditing(false);
          }}
          maxLength={TEXT_LIMITS.todoTitle}
          data-testid={`todo-edit-input-${todo.id}`}
          className="w-full min-w-0 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:flex-1"
        />
        <input
          type="date"
          value={dueDraft}
          onChange={(e) => setDueDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') setEditing(false);
          }}
          aria-label={t.todos.dueDateLabel}
          title={t.todos.dueDateLabel}
          data-testid={`todo-edit-due-${todo.id}`}
          className="w-full shrink-0 rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900 sm:w-40"
        />
        {todo.canRepeat && <RepeatSelect value={repeatDraft} onChange={setRepeatDraft} testId={`todo-edit-repeat-${todo.id}`} className="!py-1.5" />}
        {people && people.length > 0 && (
          <div className="w-full shrink-0 sm:w-48">
            <SearchSelect label={t.todos.companyAssignee} hideLabel small value={whoDraft} onChange={setWhoDraft} options={people} testId={`todo-edit-who-${todo.id}`} />
          </div>
        )}
        <span className="flex shrink-0 items-center gap-3">
          <button type="button" onClick={() => setEditing(false)} className="inline-flex items-center gap-1 text-xs text-gray-400 hover:text-gray-600">
            <X className="h-3.5 w-3.5" /> {t.common.cancel}
          </button>
          <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline" data-testid={`todo-save-${todo.id}`}>
            <Check className="h-3.5 w-3.5" /> {t.common.save}
          </button>
        </span>
        <QuickDays value={dueDraft} onPick={setDueDraft} testId={`todo-edit-${todo.id}`} className="w-full" />
      </li>
    );
  }

  return (
    <li className="group flex flex-wrap items-start gap-x-2 gap-y-1 py-1.5 text-sm" data-testid={`todo-${todo.id}`}>
      {onToggle && todo.canCheck ? (
        <button
          type="button"
          onClick={() => onToggle(todo)}
          disabled={busy}
          aria-label={todo.done ? t.todos.markOpen : t.todos.markDone}
          data-testid={`todo-check-${todo.id}`}
          className="mt-0.5 shrink-0"
        >
          {todo.done ? <CheckCircle2 className="h-4 w-4 text-green-500" /> : <Circle className="h-4 w-4 text-gray-400" />}
        </button>
      ) : todo.done ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-500" />
      ) : (
        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
      )}

      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className={`min-w-0 break-words ${todo.done ? 'text-gray-400 line-through' : 'text-gray-700 dark:text-gray-200'}`}>
          {text}
        </span>
        {todo.shared && (
          <span
            className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] uppercase text-gray-500 dark:bg-gray-800"
            title={t.todos.sharedHint}
            data-testid={`todo-shared-${todo.id}`}
          >
            {t.todos.sharedBadge}
          </span>
        )}
        {todo.project && (
          <Link href={`/projects/${todo.project.id}`} className="max-w-full text-xs text-gray-400 hover:text-blue-600">
            {t.todos.fromProject.replace('{project}', todo.project.name)}
          </Link>
        )}
        {todo.lead && (
          <Link href={`/sales/leads/${todo.lead.id}`} className="max-w-full text-xs text-blue-600 hover:underline dark:text-blue-400" data-testid={`todo-lead-${todo.id}`}>
            {todo.lead.name}
          </Link>
        )}
        {todo.company && (companyHref ? (
          <Link href={companyHref(todo.company.id)} className="max-w-full text-xs text-blue-600 hover:underline dark:text-blue-400" data-testid={`todo-company-${todo.id}`}>
            {todo.company.name}
          </Link>
        ) : (
          <span className="max-w-full text-xs text-gray-500">{todo.company.name}</span>
        ))}
        {todo.author && (
          <span className="max-w-full text-xs text-gray-400">
            {t.todos.fromPerson.replace('{name}', todo.author.fullName)}
          </span>
        )}
        {/* The date, in words and in a tone — never in a tone alone (WCAG 1.4.1).
            The visible text is short; the tooltip and the screen reader get the
            sentence, exactly as StageClockChip does it. */}
        {due && (
          <span
            data-testid={`todo-due-${todo.id}`}
            data-due-tone={dueTone}
            title={dueLate ? t.todos.overdueTitle.replace('{date}', dueLabel) : t.todos.dueOn.replace('{date}', dueLabel)}
            aria-label={dueLate ? t.todos.overdueTitle.replace('{date}', dueLabel) : t.todos.dueOn.replace('{date}', dueLabel)}
            className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${DUE_TONE_CLASS[dueTone]}`}
          >
            {dueLate ? <AlertTriangle className="h-3 w-3" aria-hidden /> : <CalendarClock className="h-3 w-3" aria-hidden />}
            {dueText}
          </span>
        )}
        {!todo.done && todo.repeatEvery && (
          <span className="inline-flex shrink-0 items-center gap-1 text-xs text-gray-500 dark:text-gray-400" title={t.todos.repeatHint} data-testid={`todo-repeats-${todo.id}`}>
            <Repeat className="h-3 w-3" aria-hidden /> {t.todos.repeats[todo.repeatEvery]}
          </span>
        )}
        {showAssignee && todo.assignee && (
          <span className="max-w-full text-xs text-gray-400" data-testid={`todo-assignee-${todo.id}`}>
            {personPage
              ? fillTemplate(t.todos.forPerson, { name: <Link href={personPage} className="text-blue-600 hover:underline dark:text-blue-400">{todo.assignee.fullName}</Link> })
              : t.todos.forPerson.replace('{name}', todo.assignee.fullName)}
          </span>
        )}
        {todo.done && todo.doneAt && (
          <RelativeTime date={todo.doneAt} className="shrink-0 whitespace-nowrap text-xs text-gray-400" />
        )}
      </span>

      <span className="ml-auto flex shrink-0 items-center gap-2">
        {onSave && todo.canEdit && (
          <button type="button" onClick={startEdit} aria-label={t.common.edit} className="-m-1 p-1.5 text-gray-400 hover:text-blue-600" data-testid={`todo-edit-${todo.id}`}>
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        {/* Putting a to-do away is the one thing everyone may do with their own,
            shared or not: the record stays, the list gets shorter. */}
        {onArchive && todo.canCheck && (
          <button
            type="button"
            onClick={() => onArchive(todo, !todo.archived)}
            disabled={busy}
            aria-label={todo.archived ? t.todos.unarchive : t.todos.archive}
            title={todo.archived ? t.todos.unarchive : t.todos.archive}
            className="-m-1 p-1.5 text-gray-400 hover:text-gray-600"
            data-testid={`todo-archive-${todo.id}`}
          >
            {todo.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
          </button>
        )}
        {onDelete && todo.canDelete && (
          <button type="button" onClick={() => onDelete(todo)} disabled={busy} aria-label={t.common.delete} className="-m-1 p-1.5 text-gray-400 hover:text-red-600" data-testid={`todo-delete-${todo.id}`}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
    </li>
  );
}
