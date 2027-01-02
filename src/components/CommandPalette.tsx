'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import type { CommandPaletteProps } from '@/components/CommandPaletteDialog';
import { isMacPlatform, isTypingTarget, readSingleKeyShortcutsEnabled, writeSingleKeyShortcutsEnabled } from '@/lib/shortcuts';

// Neither is on screen until a key asks for it, so no first load of a shell carries them.
const loadPalette = () => import('@/components/CommandPaletteDialog');
const CommandPaletteDialog = dynamic(() => loadPalette().then((m) => m.CommandPaletteDialog).catch(() => () => null), { ssr: false });
const ShortcutsSheet = dynamic(() => import('@/components/ShortcutsSheet').then((m) => m.ShortcutsSheet).catch(() => () => null), { ssr: false });

/**
 * ⌘K command palette (#2079), mounted once per authenticated shell: the keys,
 * and which of the two dialogs is open.
 */
export function CommandPalette(props: CommandPaletteProps) {
  const [open, setOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isMac, setIsMac] = useState(false);
  // The `?` binding can be switched off from the sheet (WCAG 2.1.4, #2864).
  const [singleKey, setSingleKey] = useState(true);

  // Platform sniff after mount only — `navigator` is absent during SSR.
  useEffect(() => setIsMac(isMacPlatform()), []);
  useEffect(() => setSingleKey(readSingleKeyShortcutsEnabled()), []);
  const changeSingleKey = useCallback((enabled: boolean) => {
    writeSingleKeyShortcutsEnabled(enabled);
    setSingleKey(enabled);
  }, []);

  const openPalette = useCallback(() => {
    setSheetOpen(false);
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const toShortcuts = useCallback(() => { setOpen(false); setSheetOpen(true); }, []);

  // Global bindings. Both live here so one mounted component owns every
  // shortcut the registry advertises.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // The palette is fetched when it is needed: holding the modifier is notice enough.
      if (e.key === 'Meta' || e.key === 'Control') { void loadPalette().catch(() => {}); return; }
      // `useModalFocus` assumes one blocking modal at a time, so a global
      // shortcut must not stack a second one on top of an open dialog.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        openPalette();
        return;
      }
      // Storage is read at the key press too: this listener is attached a render
      // before the stored choice reaches the state, and "off" must hold from the start.
      if (singleKey && e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && readSingleKeyShortcutsEnabled()) {
        if (isTypingTarget(e.target)) return;
        // The state above starts at the default and catches up after hydration;
        // the stored choice is the one that counts from the first keypress.
        if (!readSingleKeyShortcutsEnabled()) return;
        e.preventDefault();
        setOpen(false);
        setSheetOpen(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    // "The shortcuts are live" marker (#2480). The listener exists only after
    // hydration, so a key pressed before it lands is simply lost — which is how
    // e2e-full kept pressing Ctrl+K once and then waiting 15s for a palette that
    // could never open. Set in the same effect that attaches the listener and
    // removed in its cleanup, so it cannot claim readiness the listener lacks.
    const root = document.documentElement;
    root.dataset.shortcuts = 'ready';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      delete root.dataset.shortcuts;
    };
  }, [openPalette, singleKey]);

  return (
    <>
      {open && <CommandPaletteDialog {...props} onClose={close} onShortcuts={toShortcuts} />}

      {sheetOpen && <ShortcutsSheet
        open={sheetOpen}
        isMac={isMac}
        singleKeyEnabled={singleKey}
        onSingleKeyChange={changeSingleKey}
        onClose={() => setSheetOpen(false)}
      />}
    </>
  );
}
