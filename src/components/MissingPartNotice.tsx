'use client';

import { useEffect } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useT } from '@/i18n/client';
import { isMissingPart } from '@/lib/stalePage';

/**
 * A button that loads its code when it is pressed (the Excel exports) did nothing
 * on a page from before the last deploy. No error boundary sees that, so it is
 * said here. The reload is the person's to press: there may be a half-filled form.
 */
export function MissingPartNotice() {
  const t = useT().errorBoundary;
  const toast = useToast();
  useEffect(() => {
    const onRejection = (event: PromiseRejectionEvent) => {
      if (isMissingPart(event.reason)) toast(t.missingPart, 'error', { label: t.reload, onClick: () => window.location.reload() });
    };
    window.addEventListener('unhandledrejection', onRejection);
    return () => window.removeEventListener('unhandledrejection', onRejection);
  }, [t, toast]);
  return null;
}
