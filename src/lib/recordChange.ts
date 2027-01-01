import { useEffect, useRef, useState } from 'react';

// A record page is made of panels that each read their own route. A save in one
// of them (a goal, a meeting, an offer) also changes what others show: the
// timeline, the health score, the meeting rhythm, the open-work counts in the
// menu. The panel that saved says so
// here, and the ones that summarise the record read again.

const EVENT = 'crm:record-changed';

/** Call after a save on a record, once its own panel has been read again. */
export function recordChanged(): void {
  window.dispatchEvent(new Event(EVENT));
}

/** Runs `onChange` after a save elsewhere on the page; several at once count as one. */
export function useRecordChanged(onChange: () => void): void {
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      clearTimeout(timer);
      timer = setTimeout(() => latest.current(), 200);
    };
    window.addEventListener(EVENT, listen);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(EVENT, listen);
    };
  }, []);
}

/** A number that goes up after a save elsewhere on the page: an effect lists it to read again. */
export function useRecordVersion(): number {
  const [version, setVersion] = useState(0);
  useRecordChanged(() => setVersion((n) => n + 1));
  return version;
}
