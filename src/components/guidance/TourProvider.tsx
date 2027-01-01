'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { GUIDANCE_AUTOSTART_KEY, firstRunTourFor, tourById, type TourCopy, type TourDef, type TourOutcome, type TourStep } from '@/lib/tours';
import { Coachmark, targetElement } from './Coachmark';

// The tour runtime (#2067). Mounted once per role shell; holds the active tour
// and its step. On the first visit of a person who has never finished or
// skipped their role's first-run tour (GET /api/guidance — the server's
// record, so a new laptop does not re-tour anybody) it offers that tour.
// Finishing or skipping writes the outcome back (POST /api/guidance).
// Everything a tour SAYS is the server-only `tourCopy` dictionary block, fetched
// when a tour starts (GET /api/guidance/tour); everything it points at is a `data-tour-id`; which tours exist is src/lib/tours.ts.

interface TourContextValue {
  /** Start a tour by id now (e.g. from a "show me around" control). */
  start: (tourId: string) => void;
  activeTourId: string | null;
}

const TourContext = createContext<TourContextValue | null>(null);

export function useTour(): TourContextValue {
  return useContext(TourContext) ?? { start: () => {}, activeTourId: null };
}

function visibleSteps(tour: TourDef): TourStep[] {
  return tour.steps.filter((s) => targetElement(s.targetId) !== null);
}

function autostartSuppressed(): boolean {
  // The public demo's accounts are shared, so the tour met one visitor after each
  // reset and nobody else.
  if (document.documentElement.hasAttribute('data-demo')) return true;
  try {
    return window.localStorage.getItem(GUIDANCE_AUTOSTART_KEY) === 'off';
  } catch {
    return false;
  }
}

export function TourProvider({ role, autostart = true, children }: { role: string; autostart?: boolean; children: ReactNode }) {
  const [active, setActive] = useState<{ tour: TourDef; copy: TourCopy; steps: TourStep[]; index: number } | null>(null);
  // The start asked for last: the words of an earlier one may still be on their way.
  const asked = useRef(0);

  const start = useCallback((tourId: string) => {
    const tour = tourById(tourId);
    if (!tour) return;
    // Nothing to point at here (e.g. the sidebar is folded into a drawer):
    // not shown and not recorded, so it is offered again where it fits. The same
    // when the words do not arrive.
    if (visibleSteps(tour).length === 0) return;
    const request = ++asked.current;
    fetch(`/api/guidance/tour?id=${encodeURIComponent(tour.id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<TourCopy>) : null))
      .then((copy) => {
        if (!copy || request !== asked.current) return;
        const steps = visibleSteps(tour).filter((s) => copy.steps[s.key]);
        if (steps.length > 0) setActive({ tour, copy, steps, index: 0 });
      })
      .catch(() => {});
  }, []);

  // Left the shell while the words were loading: nothing to open any more.
  useEffect(() => () => void (asked.current += 1), []);

  useEffect(() => {
    const tour = firstRunTourFor(role);
    if (!autostart || !tour || autostartSuppressed()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    fetch('/api/guidance')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || d?.tours?.[tour.id] !== 'new') return;
        // Let the shell finish laying out its navigation before measuring it.
        timer = setTimeout(() => !cancelled && start(tour.id), 400);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [role, autostart, start]);

  const finish = useCallback((tour: TourDef, outcome: TourOutcome) => {
    setActive(null);
    fetch('/api/guidance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tourId: tour.id, outcome }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  const value = useMemo(() => ({ start, activeTourId: active?.tour.id ?? null }), [start, active]);

  const step = active ? active.steps[active.index] : null;
  const words = active && step ? active.copy.steps[step.key] : null;

  return (
    <TourContext.Provider value={value}>
      {children}
      {active && step && words && (
        <Coachmark
          key={active.tour.id}
          targetId={step.targetId}
          placement={step.placement}
          title={words.title}
          body={words.body}
          index={active.index}
          total={active.steps.length}
          labels={active.copy.labels}
          onNext={() =>
            active.index === active.steps.length - 1
              ? finish(active.tour, 'completed')
              : setActive({ ...active, index: active.index + 1 })
          }
          onBack={() => setActive({ ...active, index: Math.max(0, active.index - 1) })}
          onSkip={() => finish(active.tour, 'dismissed')}
        />
      )}
    </TourContext.Provider>
  );
}
