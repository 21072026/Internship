import type { FocusEvent } from 'react';

/**
 * `onFocus` for a sideways-scrolling table with a pinned (`sticky`) column.
 * The browser counts a control behind the pinned cell as in view and does not
 * scroll, so keyboard focus vanished under it (WCAG 2.4.11). Keyboard focus only:
 * scrolling on a mouse press would move the target before the click lands.
 */
export function revealFocused(event: FocusEvent<HTMLElement>): void {
  const scroller = event.currentTarget;
  const target = event.target as HTMLElement;
  if (!target.matches(':focus-visible') || target.closest('.sticky')) return;
  const box = target.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  for (const cell of target.closest('tr')?.querySelectorAll<HTMLElement>(':scope > .sticky') ?? []) {
    const pin = cell.getBoundingClientRect();
    if (box.right <= pin.left || box.left >= pin.right) continue;
    const pinnedRight = pin.left + pin.width / 2 > view.left + view.width / 2;
    scroller.scrollLeft += pinnedRight ? box.right - pin.left + 8 : box.left - pin.right - 8;
  }
}
