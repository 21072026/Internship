'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';

type ToastType = 'success' | 'error';
// Optional single action, e.g. "Undo" after a board stage change. A toast that
// carries one stays up longer — there has to be time to reach for it.
export interface ToastAction { label: string; onClick: () => void }
interface ToastItem { id: number; message: string; type: ToastType; action?: ToastAction }

// Minimal, dependency-free toast system. `useToast()` returns a `toast(message,
// type?, action?)` function; toasts auto-dismiss after a few seconds. Rendered in
// a fixed bottom-right stack, dark-mode aware. The stack itself is the live region:
// it is in the page before the first message arrives, which is what makes a screen
// reader speak it. A toast waits while the pointer or the focus is on it, so its
// action can be reached (WCAG 2.2.1).
const ToastContext = createContext<((message: string, type?: ToastType, action?: ToastAction) => void) | null>(null);

const DISMISS_MS = 3200;
// An error is read, not glanced at, and there is usually something to do about it.
const DISMISS_ERROR_MS = 7000;
const DISMISS_WITH_ACTION_MS = 7000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const idRef = useRef(0);

  // Pointer or focus on the stack holds every toast; leaving starts the clocks again.
  const [held, setHeld] = useState(false);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const running = timers.current;
    if (held) {
      running.forEach((timer) => clearTimeout(timer));
      running.clear();
      return;
    }
    for (const it of items) {
      if (running.has(it.id)) continue;
      running.set(it.id, setTimeout(() => {
        running.delete(it.id);
        setItems((prev) => prev.filter((other) => other.id !== it.id));
      }, it.action ? DISMISS_WITH_ACTION_MS : it.type === 'error' ? DISMISS_ERROR_MS : DISMISS_MS));
    }
  }, [items, held]);

  const toast = useCallback((message: string, type: ToastType = 'success', action?: ToastAction) => {
    const id = ++idRef.current;
    setItems((prev) => [...prev, { id, message, type, action }]);
  }, []);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        role="status"
        aria-atomic="false"
        data-testid="toast-stack"
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={() => setHeld(false)}
        className="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none"
      >
        {items.map((it) => (
          <div
            key={it.id}
            className={`pointer-events-auto flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm shadow-lg bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 ${
              it.type === 'success' ? 'border-green-200 dark:border-green-900' : 'border-red-200 dark:border-red-900'
            }`}
          >
            {it.type === 'success' ? (
              <CheckCircle2 aria-hidden className="h-4 w-4 text-green-600 flex-shrink-0" />
            ) : (
              <XCircle aria-hidden className="h-4 w-4 text-red-600 flex-shrink-0" />
            )}
            <span>{it.message}</span>
            {it.action && (
              <button
                type="button"
                onClick={() => {
                  setItems((prev) => prev.filter((other) => other.id !== it.id));
                  // The focused button is removed with its toast, without a blur event.
                  setHeld(false);
                  it.action?.onClick();
                }}
                className="ml-1 shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-sm font-medium text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-900/40"
              >
                {it.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
