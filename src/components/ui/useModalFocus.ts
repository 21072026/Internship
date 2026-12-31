'use client';

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function focusableElements(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((element) => {
    const style = window.getComputedStyle(element);
    return !element.hidden
      && !element.closest('[aria-hidden="true"], [inert]')
      && style.display !== 'none'
      && style.visibility !== 'hidden'
      && element.getClientRects().length > 0;
  });
}

/** The open dialogs, the one on top last. */
const openDialogs: HTMLElement[] = [];

/** Text somebody typed as content; a search box or a picker's filter is not. */
function isTypedContent(target: EventTarget | null) {
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement
    && ['text', 'email', 'url', 'tel', 'number', 'password', 'date', 'time', 'datetime-local'].includes(target.type)
    && target.getAttribute('role') !== 'combobox';
}

/**
 * Gives a blocking modal initial focus, a focus trap, Escape close, and focus return.
 *
 * It also keeps a stray click on the backdrop from throwing work away (#4521):
 * once something was typed, only Escape and the dialog's own buttons close it,
 * and a drag that starts inside (selecting text) and ends outside is no click on
 * the backdrop at all, though the browser reports one.
 *
 * With a dialog over a dialog (a question asked by a form), the keyboard belongs
 * to the one opened last: Escape answers the question and leaves the form (#4541).
 */
export function useModalFocus<T extends HTMLElement>(open: boolean, onClose: () => void): RefObject<T | null> {
  const dialogRef = useRef<T>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Before the browser paints: a key pressed as the dialog appears is its own. A
  // passive effect runs a moment later, and an Escape in between was lost.
  useLayoutEffect(() => {
    if (!open || !dialogRef.current) return;
    const dialog: HTMLElement = dialogRef.current;
    openDialogs.push(dialog);

    function handleKeyDown(event: KeyboardEvent) {
      if (openDialogs[openDialogs.length - 1] !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        // The dialog below would be the top one by the time its own listener runs.
        event.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;
      const elements = focusableElements(dialog);
      if (elements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = elements[0];
      const last = elements[elements.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      openDialogs.splice(openDialogs.indexOf(dialog), 1);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    const currentDialog = dialogRef.current;
    if (!currentDialog) return;
    const dialog: HTMLElement = currentDialog;

    const focusable = focusableElements(dialog);
    (focusable[0] ?? dialog).focus();

    let typed = false;
    let pressedInside = false;
    function handleInput(event: Event) {
      if (isTypedContent(event.target)) typed = true;
    }
    function handlePointerDown(event: PointerEvent) {
      pressedInside = event.target instanceof Node && dialog.contains(event.target);
    }
    // Capture on the window runs before React's own handlers on the backdrop.
    function handleClick(event: MouseEvent) {
      const onBackdrop = event.target instanceof Node && event.target !== dialog && event.target.contains(dialog);
      if (onBackdrop && (typed || pressedInside)) event.stopPropagation();
    }

    dialog.addEventListener('input', handleInput);
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('click', handleClick, true);
    return () => {
      dialog.removeEventListener('input', handleInput);
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('click', handleClick, true);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [open]);

  return dialogRef;
}
