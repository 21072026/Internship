'use client';

import { forwardRef, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { fillTemplate } from './fillTemplate';
import { suggestEmail } from '@/lib/emailSuggestion';
import { Input, typeInto, type InputProps } from './Input';

/** Long enough that "gmail.co" on the way to "gmail.com" suggests nothing. */
const SETTLE_MS = 700;

/**
 * An e-mail field that offers the likely address for a mistyped domain. It never
 * blocks the form. The offer comes when typing pauses, not on leaving the field:
 * a line that appears then moves the button the person is about to press.
 */
export const EmailInput = forwardRef<HTMLInputElement, Omit<InputProps, 'type'>>(({ onChange, autoComplete, ...props }, ref) => {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [offer, setOffer] = useState<{ typed: string; email: string } | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const accept = () => {
    const field = box.current?.querySelector('input');
    if (!field || !offer) return;
    typeInto(field, offer.email);
    field.focus();
  };

  return (
    <div ref={box} className="w-full min-w-0">
      <Input
        ref={ref}
        type="email"
        autoComplete={autoComplete}
        {...props}
        onChange={(e) => {
          const typed = e.target.value;
          clearTimeout(timer.current);
          setOffer(null);
          timer.current = setTimeout(() => {
            const email = suggestEmail(typed);
            setOffer(email ? { typed, email } : null);
          }, SETTLE_MS);
          return onChange?.(e);
        }}
      />
      <div role="status">
        {/* A form that emptied its field after sending takes the offer with it. */}
        {offer && (props.value === undefined || props.value === offer.typed) && (
          <p className="mt-1.5 text-xs text-gray-700 dark:text-gray-300" data-testid="email-suggestion">
            {fillTemplate(t.common.emailSuggestion, {
              email: (
                <button key="email" type="button" onClick={accept} className="break-all py-1 font-medium text-blue-600 underline dark:text-blue-400">
                  {offer.email}
                </button>
              ),
            })}
          </p>
        )}
      </div>
    </div>
  );
});

EmailInput.displayName = 'EmailInput';
