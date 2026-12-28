'use client';

import { Compass } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useTour } from './TourProvider';

// Starts a tour on demand (#4245) — the way back to a first-run tour a person
// finished or skipped. Must sit inside the shell's TourProvider. The steps point
// at the sidebar, which a phone folds into a drawer, so the button is shown only
// where the sidebar is (lg, ResponsiveShell's breakpoint).

export function StartTourButton({ tourId, label, testId }: { tourId: string; label: string; testId?: string }) {
  const { start } = useTour();
  return (
    <Button type="button" variant="secondary" size="sm" className="hidden lg:inline-flex" onClick={() => start(tourId)} data-testid={testId}>
      <Compass className="mr-1.5 h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );
}
