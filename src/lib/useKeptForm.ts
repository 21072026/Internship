'use client';

import { useCallback, useEffect, useRef } from 'react';
import { forgetKept, keep, readKept } from '@/lib/keptInTab';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const listOf = (name: string) => `${name}.list`;

interface Kept { ms: number; values: Record<string, string> }

/** What the field is stored under, or null for what is not ours to keep: secrets, files, ticks (a consent is given anew) and the trap. */
function keyOf(el: EventTarget | null): string | null {
  const field = el as Field | null;
  if (!field || !/^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName) || /^(password|hidden|file|checkbox|radio|submit)$/.test(field.type)) return null;
  // By what it is for as well: a password that is being shown is a text field.
  if (/password|one-time-code/.test(field.autocomplete) || /password/i.test(field.name)) return null;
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
  const live = useRef(timer);
  live.current = timer;

  const ref = useCallback((node: HTMLFormElement | null) => {
    if (!node) return;
    let values: Record<string, string> = {};
    const note = (e: Event) => {
      const key = keyOf(e.target);
      if (!key) return;
      values[key] = (e.target as Field).value;
      keep(name, { ms: live.current?.elapsedMs() ?? 0, values } satisfies Kept);
    };
    node.addEventListener('input', note);
    node.addEventListener('change', note);
    // After React has finished with the form, so that the fields hear the events.
    const restore = setTimeout(() => {
      const kept = readKept<Kept>(name);
      if (!kept) return;
      values = { ...kept.values, ...values };
      live.current?.addEarlier(kept.ms);
      for (const el of Array.from(node.elements) as Field[]) {
        const key = keyOf(el);
        const value = key ? kept.values[key] : undefined;
        // What is there already (typed early, prefilled from the link) is newer.
        if (value && value !== el.value && (el.tagName === 'SELECT' || !el.value)) fill(el, value);
      }
    }, 0);
    return () => {
      clearTimeout(restore);
      node.removeEventListener('input', note);
      node.removeEventListener('change', note);
    };
  }, [name]);

  /** The form was sent: nothing of it stays. */
  const forget = useCallback(() => { forgetKept(name); forgetKept(listOf(name)); }, [name]);

  return { ref, forget };
}

/** The same for a list beside the fields, such as skill chips, which are no form field. `forget` of the form drops it too. */
export function useKeptList(name: string, list: string[], setList: (list: string[]) => void) {
  const restored = useRef(false);
  useEffect(() => {
    if (!restored.current) {
      restored.current = true;
      const kept = readKept<string[]>(listOf(name));
      if (kept?.length && list.length === 0) setList(kept);
      return;
    }
    if (list.length > 0) keep(listOf(name), list);
    else forgetKept(listOf(name));
  }, [name, list, setList]);
}
