'use client';

import { useCallback, useRef } from 'react';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
interface Kept { at: number; ms: number; values: Record<string, string> }

/** Longer than somebody looks something up, shorter than somebody else sits down at the open tab. */
const KEEP_MS = 2 * 60 * 60 * 1000;

/** What the field is stored under, or null for what is not ours to keep: secrets, files, ticks (a consent is given anew) and the trap. */
function keyOf(el: EventTarget | null): string | null {
  const field = el as Field | null;
  if (!field || !/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName) || /^(password|hidden|file|checkbox|radio|submit)$/.test(field.type)) return null;
  if (field.autocomplete === 'one-time-code') return null;
  return field.name === 'website' || field.name === 'token' ? null : field.name || null;
}

function fill(el: Field, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}

/**
 * Keeps what a visitor typed into a public form while they look something up:
 * the pricing page, the privacy page, another language (the switcher loads the page
 * again), another app (a phone throws the tab away). They came back to an empty form.
 *
 * In this tab only (`sessionStorage`), for two hours, and gone once the form is sent.
 * `timer` learns how long the form had been open before, or a restored form that is
 * sent at once would be dropped as a robot's (`formTiming.ts`).
 */
export function useKeptForm(name: string, timer?: { elapsedMs: () => number; addEarlier: (ms: number) => void }) {
  const storageKey = ['kept-form', name].join('.');
  const live = useRef(timer);
  live.current = timer;

  const ref = useCallback((node: HTMLFormElement | null) => {
    if (!node) return;
    let values: Record<string, string> = {};
    const keep = (e: Event) => {
      const key = keyOf(e.target);
      if (!key) return;
      values[key] = (e.target as Field).value;
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify({ at: Date.now(), ms: live.current?.elapsedMs() ?? 0, values } satisfies Kept));
      } catch {
        // Storage refused: the form works as it always did.
      }
    };
    node.addEventListener('input', keep);
    node.addEventListener('change', keep);
    // After React has finished with the form, so that the fields hear the events.
    const restore = setTimeout(() => {
      try {
        const kept = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null') as Kept | null;
        if (!kept || !(Date.now() - kept.at < KEEP_MS)) return;
        values = { ...kept.values, ...values };
        live.current?.addEarlier(kept.ms);
        for (const el of Array.from(node.elements) as Field[]) {
          const key = keyOf(el);
          const value = key ? kept.values[key] : undefined;
          // What is there already (typed early, prefilled from the link) is newer.
          if (value && value !== el.value && (el.tagName === 'SELECT' || !el.value)) fill(el, value);
        }
      } catch {
        // Unreadable or refused: an empty form.
      }
    }, 0);
    return () => {
      clearTimeout(restore);
      node.removeEventListener('input', keep);
      node.removeEventListener('change', keep);
    };
  }, [storageKey]);

  /** The form was sent: nothing of it stays. */
  const forget = useCallback(() => {
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      // Refused: then nothing was kept either.
    }
  }, [storageKey]);

  return { ref, forget };
}
