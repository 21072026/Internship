'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { Input, type InputProps } from './Input';

/**
 * A password field whose text can be shown. On a phone a typo in a hidden
 * password is the usual reason a sign-in or a "repeat it" fails.
 *
 * The button's name is its text, not an aria-label, and it sits beside the label:
 * password managers put their own icon inside the field. Sending the form hides the
 * text again, so nothing is left on the screen and the browser offers to save it.
 */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type' | 'labelAside'>>((props, ref) => {
  const t = useT();
  const [shown, setShown] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!shown) return;
    const form = button.current?.closest('form');
    const hide = () => setShown(false);
    form?.addEventListener('submit', hide);
    return () => form?.removeEventListener('submit', hide);
  }, [shown]);

  return (
    <Input
      ref={ref}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      // Shown or not, never in the screenshot of a problem report.
      data-private
      {...props}
      type={shown ? 'text' : 'password'}
      labelAside={
        <button
          ref={button}
          type="button"
          // The caret stays in the field, and a phone keeps its keyboard open.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setShown((s) => !s)}
          className="-my-3 ml-auto min-h-11 px-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          data-testid="password-toggle"
        >
          {shown ? t.common.hidePassword : t.common.showPassword}
        </button>
      }
    />
  );
});

PasswordInput.displayName = 'PasswordInput';
