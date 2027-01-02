import { InputHTMLAttributes, ReactNode, forwardRef, type ClipboardEvent, type FocusEvent, type KeyboardEvent } from 'react';
import { cn } from './cn';
import { withHttps } from '@/lib/webAddress';
import { pastedEmail } from '@/lib/pastedEmail';
import { FieldLabel, FieldNote, useFieldIds } from './Field';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  // Rendered beside the label, outside the <label> element — e.g. a HelpTip
  // (#4244), whose button must not sit inside the label it explains.
  labelAside?: ReactNode;
  error?: string;
  hint?: string;
}

/** Puts a value in as if it had been typed: the event tells a controlled field and react-hook-form alike. */
export function typeInto(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Completes a web address in place. */
function completeAddress(el: HTMLInputElement) {
  const next = withHttps(el.value);
  if (next === el.value) return;
  typeInto(el, next);
}

/** Pastes only the address when it came with a name, a "mailto:" or an invisible character around it. */
function pasteAddress(e: ClipboardEvent<HTMLInputElement>) {
  const email = e.defaultPrevented ? null : pastedEmail(e.clipboardData.getData('text'));
  if (!email) return;
  e.preventDefault();
  // insertText keeps the selection and the undo step; an e-mail field does not tell a script where its caret is.
  if (!document.execCommand('insertText', false, email)) typeInto(e.currentTarget, email);
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, labelAside, error, hint, id, 'aria-describedby': ariaDescribedBy, ...props }, ref) => {
    const { fieldId: inputId, noteId, describedBy } = useFieldIds({ id, label, note: error || hint, describedBy: ariaDescribedBy });

    // The browser refuses "example.com" in a url field, so it is completed on
    // leaving the field, and on Enter, which submits without leaving it.
    const address = props.type === 'url' || props.inputMode === 'url' ? {
      onBlur: (e: FocusEvent<HTMLInputElement>) => { completeAddress(e.currentTarget); props.onBlur?.(e); },
      onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') completeAddress(e.currentTarget); props.onKeyDown?.(e); },
    } : props.type === 'email' && !props.multiple ? {
      onPaste: (e: ClipboardEvent<HTMLInputElement>) => { props.onPaste?.(e); pasteAddress(e); },
    } : {};

    return (
      // `min-w-0` so the field can shrink when it is a flex item. Without it a
      // control with a wide intrinsic size — `datetime-local` is the worst,
      // ~200px of browser chrome — forces its flex row past the viewport, which
      // is how a 360px German screen ends up with nine overflowing boxes
      // (#2310). It changes nothing outside a flex/grid parent.
      <div className="w-full min-w-0">
        <FieldLabel htmlFor={inputId} label={label} aside={labelAside} required={props.required} />
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'block min-h-11 w-full rounded-lg border px-3.5 py-2.5 text-sm text-gray-900 dark:text-gray-100',
            'focus:outline-none focus:ring-1 focus:ring-offset-0',
            'transition-colors duration-150',
            error
              ? 'border-red-300 focus:border-red-500 focus:ring-red-500 bg-red-50'
              : 'border-gray-300 dark:border-gray-700 focus:border-blue-500 focus:ring-blue-500 bg-white dark:bg-gray-800',
            'disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed',
            className
          )}
          {...props}
          {...address}
        />
        <FieldNote id={noteId} error={error} hint={hint} />
      </div>
    );
  }
);

Input.displayName = 'Input';
