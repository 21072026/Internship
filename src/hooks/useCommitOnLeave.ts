'use client';

import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';

/**
 * `onBlur` for a field that changes its height when it is left: typed text becomes
 * a chip, an open list closes.
 *
 * A press on "Save" takes the focus away first. Committing at that moment puts
 * the new chip above the button and moves it from under the pointer, so the
 * click lands beside it and the form is not sent. The commit waits for the
 * release: by then the browser has settled what was clicked, and the click
 * itself comes after, so the form is sent with the new chip in it.
 */
export function useCommitOnLeave(commit: () => unknown): () => void {
  const pressed = useRef(false);
  const waiting = useRef(false);
  const latest = useRef(commit);
  useEffect(() => { latest.current = commit; });
  useEffect(() => {
    const down = () => { pressed.current = true; };
    const up = () => {
      pressed.current = false;
      if (!waiting.current) return;
      waiting.current = false;
      flushSync(() => { latest.current(); });
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
    };
  }, []);
  return () => {
    if (pressed.current) waiting.current = true;
    else latest.current();
  };
}
