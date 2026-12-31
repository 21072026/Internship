'use client';

import { useEffect } from 'react';

/**
 * A number field that has the focus takes the mouse wheel as "one more" or "one
 * less": scrolling on after typing 1200 stores 1197, and nobody sees it happen.
 * The field gives up the focus instead, so the page scrolls and the value stays.
 * Arrow keys and the little arrows in the field work as before. Renders nothing.
 */
export function NumberWheelGuard() {
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement && el.type === 'number' && e.target === el) el.blur();
    };
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    return () => window.removeEventListener('wheel', onWheel, { capture: true });
  }, []);
  return null;
}
