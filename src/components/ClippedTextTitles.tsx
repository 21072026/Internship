'use client';

import { useEffect } from 'react';

/**
 * A name that does not fit its column ends in "…", and the rest was nowhere to be
 * read. Resting the pointer on such a text now shows all of it, wherever it is.
 * The browser's own tooltip is used, and only while something is really cut; an
 * element (or a parent) that already explains itself is left alone. Renders nothing.
 */
export function ClippedTextTitles() {
  useEffect(() => {
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !(e.target instanceof HTMLElement)) return;
      const el = e.target.closest<HTMLElement>('.truncate, [class*="line-clamp-"]');
      if (!el) return;
      const ours = el.dataset.clippedTitle !== undefined;
      if (!ours && el.closest('[title]')) return;
      const cut = el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1;
      const text = cut ? el.innerText.trim() : '';
      if (text) {
        el.title = text;
        el.dataset.clippedTitle = '';
      } else if (ours) {
        el.removeAttribute('title');
        delete el.dataset.clippedTitle;
      }
    };
    document.addEventListener('pointerover', onOver, { passive: true });
    return () => document.removeEventListener('pointerover', onOver);
  }, []);
  return null;
}
