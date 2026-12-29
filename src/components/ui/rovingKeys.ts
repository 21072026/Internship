import type { KeyboardEvent } from 'react';

/**
 * Arrow keys for the two composite widgets we draw ourselves (WAI-ARIA APG):
 * put it on the `role="tablist"` / `role="menu"` element. A screen reader tells
 * its user "use the arrow keys" as soon as it reads either role.
 *
 * Tabs: Left/Right (Home/End) move and open the tab, as a click does; give each
 * tab `tabIndex={selected ? 0 : -1}` so Tab leaves the strip. Menus: Up/Down
 * (Home/End) only move; Enter activates.
 */
export function rovingKeys(role: 'tab' | 'menuitem') {
  const [previous, next] = role === 'tab' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(`[role="${role}"]:not([disabled])`));
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    const to =
      event.key === next ? (at + 1) % items.length
      : event.key === previous ? (at - 1 + items.length) % items.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : -1;
    if (to < 0) return;
    event.preventDefault();
    items[to].focus();
    if (role === 'tab' && to !== at) items[to].click();
  };
}

export const tabKeys = rovingKeys('tab');
export const menuKeys = rovingKeys('menuitem');
