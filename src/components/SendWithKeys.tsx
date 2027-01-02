'use client';

import { useEffect } from 'react';

/**
 * Ctrl/⌘ + Enter in a text box does what Enter does in a one-line field: it
 * presses the form's own submit button, or, for a box that is in no form, the
 * `data-enter` button of the dialog or `data-enter-group` around it. The button
 * is pressed, not the form sent, so its rules hold: a disabled one stays put, a
 * confirmation still asks. In the shortcut list as `sendForm`. Renders nothing.
 */
export function SendWithKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat) return;
      if (e.defaultPrevented || e.isComposing || !(e.target instanceof HTMLTextAreaElement)) return;
      const box = e.target;
      const button = box.form
        ? [...box.form.elements].find((el): el is HTMLButtonElement => el instanceof HTMLButtonElement && el.type === 'submit')
        : box.closest('[data-enter-group], [role="dialog"]')?.querySelector<HTMLButtonElement>('button[data-enter]');
      if (!button || button.disabled) return;
      e.preventDefault();
      button.click();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return null;
}
