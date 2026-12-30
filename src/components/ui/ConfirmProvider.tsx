'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { ConfirmDialog } from './ConfirmDialog';
import { Input } from './Input';
import { useT } from '@/i18n/client';

// The app's answer to `window.confirm()` and `window.prompt()` (#4210): the same
// one-line call, asked in the reader's language with the action on the button.
//
//   const confirm = useConfirm();
//   if (!(await confirm({ message, confirmLabel, danger: true }))) return;
//
// A screen that shows the dialog's own progress, or a form inside it, still
// renders <ConfirmDialog> itself.

interface ConfirmQuestion {
  message: ReactNode;
  /** The action in a word or two ("Revoke"), never "OK". */
  confirmLabel: string;
  danger?: boolean;
}
interface TextQuestion {
  /** The field's label. */
  label: string;
  confirmLabel: string;
  maxLength?: number;
  /** What the field starts with, for a rename. */
  defaultValue?: string;
}
type Question = { kind: 'confirm'; q: ConfirmQuestion } | { kind: 'text'; q: TextQuestion };

interface Ask {
  confirm: (question: ConfirmQuestion) => Promise<boolean>;
  /** The typed text, trimmed ('' when left empty), or null when cancelled. */
  askText: (question: TextQuestion) => Promise<string | null>;
}

const ConfirmContext = createContext<Ask | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const [question, setQuestion] = useState<Question | null>(null);
  const [text, setText] = useState('');
  const settle = useRef<((yes: boolean) => void) | null>(null);
  const textRef = useRef('');

  const answer = useCallback((yes: boolean) => {
    const resolve = settle.current;
    settle.current = null;
    setQuestion(null);
    resolve?.(yes);
  }, []);

  const open = useCallback((next: Question) => {
    settle.current?.(false);
    textRef.current = next.kind === 'text' ? next.q.defaultValue ?? '' : '';
    setText(textRef.current);
    setQuestion(next);
    return new Promise<boolean>((resolve) => { settle.current = resolve; });
  }, []);

  // The page that asked is gone (the phone's back button): nobody said yes.
  useEffect(() => () => answer(false), [pathname, answer]);

  const ask = useMemo<Ask>(() => ({
    confirm: (q) => open({ kind: 'confirm', q }),
    askText: async (q) => ((await open({ kind: 'text', q })) ? textRef.current.trim() : null),
  }), [open]);

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <ConfirmDialog
        open={question !== null}
        message={
          question?.kind === 'text' ? (
            <Input
              id="confirm-dialog-input"
              data-testid="confirm-dialog-input"
              label={question.q.label}
              maxLength={question.q.maxLength}
              value={text}
              onChange={(e) => { textRef.current = e.target.value; setText(e.target.value); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); answer(true); } }}
            />
          ) : question?.q.message
        }
        confirmLabel={question?.q.confirmLabel ?? ''}
        cancelLabel={t.common.cancel}
        variant={question?.kind === 'confirm' && question.q.danger ? 'danger' : 'default'}
        onConfirm={() => answer(true)}
        onCancel={() => answer(false)}
      />
    </ConfirmContext.Provider>
  );
}

function useAsk(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error('useConfirm must be used within ConfirmProvider');
  return ask;
}

export const useConfirm = () => useAsk().confirm;
export const useAskText = () => useAsk().askText;
