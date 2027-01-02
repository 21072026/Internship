'use client';

import { useEffect } from 'react';

/**
 * Names the browser tab after the record that is open ("Jane Doe · Product"),
 * where the server can only name the section ("Candidates · Product"): with
 * three people open, three equal tabs say nothing (WCAG 2.4.2).
 *
 * Next writes its own title whenever a route's metadata arrives, which on a
 * client navigation is after this effect. So the title is watched while the
 * record is on screen, and the latest one Next wrote is put back on leaving.
 */
export function RecordTitle({ name }: { name: string | null | undefined }) {
  const own = name?.trim();
  useEffect(() => {
    if (!own) return;
    let base = document.title;
    let shown = '';
    const apply = () => {
      if (document.title === shown) return;
      base = document.title;
      const product = base.split(' · ').pop();
      shown = product && product !== own ? `${own} · ${product}` : own;
      // The browser collapses white space in a title; compare with what it kept.
      document.title = shown;
      shown = document.title;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => {
      watch.disconnect();
      if (document.title === shown) document.title = base;
    };
  }, [own]);
  return null;
}
