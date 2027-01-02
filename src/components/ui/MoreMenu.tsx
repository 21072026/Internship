'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, MoreHorizontal } from 'lucide-react';

/** Where the panel goes over a table that would clip it: under the button, or above it where more room is. */
function placeFloating(button: HTMLElement | null): React.CSSProperties | null {
  if (!button?.closest('[data-clips]')) return null;
  const box = button.getBoundingClientRect();
  const below = window.innerHeight - box.bottom;
  return {
    position: 'fixed',
    right: document.documentElement.clientWidth - box.right,
    ...(below >= box.top ? { top: box.bottom, maxHeight: below - 12 } : { bottom: window.innerHeight - box.top, marginBottom: 4, maxHeight: box.top - 12 }),
    overflowY: 'auto',
  };
}

/**
 * The "more actions" control of a list row: the row keeps its one or two
 * everyday buttons, the rest sits in here (#4158). A disclosure rather than a
 * `role="menu"`, because an entry may open a small form in place; wrap such an
 * entry in `data-keep-open` and the panel stays. Any other click closes it.
 *
 * On a phone the panel spans the nearest positioned ancestor (make the row
 * `relative`), so it can never leave the screen sideways, and the button sits in
 * the row's top right corner (give the row's title `max-sm:pr-12`). With `inline`
 * the button stays where it is placed at every width and the panel hangs off it;
 * `showLabel` prints the label on it instead of the dots, for a page header.
 * In a table that scrolls sideways (`data-clips`, see ListTable) the panel floats over
 * the page, or the table would cut it off, and follows its button when something scrolls.
 */
export function MoreMenu({ label, testId, inline = false, showLabel = false, children }: { label: string; testId?: string; inline?: boolean; showLabel?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [floating, setFloating] = useState<React.CSSProperties | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onScroll = (e: Event) => { if (!document.getElementById(id)?.contains(e.target as Node)) setFloating(placeFloating(trigger.current)); };
    document.addEventListener('scroll', onScroll, true);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('scroll', onScroll, true); document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open, id]);

  const toggle = () => {
    if (!open) setFloating(placeFloating(trigger.current));
    setOpen(!open);
  };

  return (
    <div ref={ref} className={inline ? 'relative print:hidden' : 'sm:relative print:hidden'}>
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={showLabel ? undefined : label}
        title={showLabel ? undefined : label}
        data-testid={testId}
        className={
          showLabel
            ? 'inline-flex min-h-8 max-lg:min-h-11 items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800'
            : `${inline ? '' : 'max-sm:absolute max-sm:right-0 max-sm:top-1'} inline-flex h-9 w-9 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100`
        }
      >
        {showLabel ? <>{label}<ChevronDown className="h-4 w-4" aria-hidden /></> : <MoreHorizontal className="h-5 w-5" aria-hidden />}
      </button>
      {open && (
        <div
          id={id}
          style={floating ?? undefined}
          onClick={(e) => { if (!(e.target as HTMLElement).closest('[data-keep-open]')) setOpen(false); }}
          className={`absolute ${inline ? 'right-0 w-64' : 'inset-x-0 sm:left-auto sm:right-0 sm:w-72'} z-20 mt-1 rounded-lg border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-900 [&_[data-keep-open]>button]:w-full [&_[data-keep-open]>button]:justify-start [&>button]:w-full [&>button]:justify-start [&>button]:text-left [&_svg]:shrink-0`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
