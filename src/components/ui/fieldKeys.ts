import type { KeyboardEvent } from 'react';

const NOT_TYPED = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'color', 'range']);

/**
 * Enter and Escape for a group of fields that cannot be a `<form>` (a table
 * row, a panel inside another form): put it on the element around them. In a
 * text field, Enter presses the button marked `data-enter` and Escape the one
 * marked `data-escape`. A disabled button is not pressed, so the rules of the
 * button (nothing typed, still saving) hold for the key as well. Where a
 * `<form>` is possible, use the form.
 */
export function fieldKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.nativeEvent.isComposing) return;
  const field = event.target;
  if (!(field instanceof HTMLInputElement) || NOT_TYPED.has(field.type)) return;
  const mark = event.key === 'Enter' ? 'data-enter' : event.key === 'Escape' ? 'data-escape' : null;
  const button = mark && event.currentTarget.querySelector<HTMLButtonElement>(`button[${mark}]`);
  if (!button) return;
  // Not the form around the group, and not the dialog behind it.
  event.preventDefault();
  event.stopPropagation();
  button.click();
}
