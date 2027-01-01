'use client';

import { useEffect } from 'react';

/**
 * The table of contents of a page that is a dozen cards long — account settings
 * (#4155), a mentee's record (#4175): plain anchors, so a link to one section can be shared and works before
 * the page has hydrated. A record that loads after the page did has no section
 * yet when the browser looks for the address's one, so the row goes there itself.
 * One scrolling row on a phone, wrapped from `sm` up.
 */
export function SectionNav({
  label,
  sections,
  testId,
  className = '',
}: {
  label: string;
  sections: { id: string; label: string }[];
  testId?: string;
  className?: string;
}) {
  useEffect(() => {
    const here = sections.find((s) => window.location.hash === `#${s.id}`);
    const target = here && window.scrollY === 0 ? document.getElementById(here.id) : null;
    if (!target) return;
    const go = () => target.scrollIntoView({ block: 'start', behavior: 'instant' });
    go();
    // The cards above still load and push it down: follow it until the reader takes over.
    const grown = new ResizeObserver(go);
    grown.observe(document.body);
    const stop = () => grown.disconnect();
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const e of events) window.addEventListener(e, stop, { once: true, passive: true });
    const timer = setTimeout(stop, 5000);
    return () => {
      stop();
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, stop);
    };
    // Once, when the row appears: afterwards the page is the reader's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <nav
      aria-label={label}
      className={`no-print mb-6 flex gap-2 overflow-x-auto py-1 sm:flex-wrap ${className}`}
      data-testid={testId}
    >
      {sections.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-gray-300 bg-white px-4 text-sm text-gray-700 hover:bg-gray-50 sm:min-h-9 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200"
        >
          {s.label}
        </a>
      ))}
    </nav>
  );
}
