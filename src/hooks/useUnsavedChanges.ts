'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';
import { inAppNavigation } from '@/lib/leavingLink';

/**
 * Asks before an editor with unsaved changes is left (#4521).
 *
 *   const markSaved = useUnsavedChanges(loaded ? { name, rules } : null);
 *
 * `value` is what the editor would save, as plain data; `null` means there is
 * nothing to lose (still loading, no draft open). The first non-null value is
 * the saved state; call `markSaved()` after a save, and together with the
 * setters whenever other saved data is put into the editor.
 *
 * An editor that already knows whether it is dirty may pass that boolean.
 *
 * Covered: a click on any link of the app, and closing or reloading the tab
 * (there the browser asks in its own words). Not covered: the Back button, which
 * the App Router offers no way to hold.
 */
export function useUnsavedChanges(value: unknown): () => void {
  const t = useT();
  const confirm = useConfirm();
  const router = useRouter();
  const now = value == null ? null : JSON.stringify(value);
  const [saves, setSaves] = useState(0);
  const [saved, setSaved] = useState<{ value: string | null; saves: number }>({ value: now, saves: 0 });

  if (saved.saves !== saves || (now === null) !== (saved.value === null)) setSaved({ value: now, saves });
  const dirty = now !== null && saved.value !== null && saved.saves === saves && now !== saved.value;

  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    const onClick = async (e: MouseEvent) => {
      const href = inAppNavigation(e, window.location.href);
      if (href === null) return;
      // Before Next's own <Link> handler, which listens further down.
      e.preventDefault();
      // Several editors on one page ask once, not once each.
      e.stopImmediatePropagation();
      if (await confirm({ message: t.common.unsavedLeave, confirmLabel: t.common.unsavedLeaveAction, danger: true })) router.push(href);
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('click', onClick, true);
    };
  }, [dirty, confirm, router, t]);

  return useCallback(() => setSaves((n) => n + 1), []);
}
