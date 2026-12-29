import { InputHTMLAttributes, ReactNode, forwardRef, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: Parameters<typeof clsx>) {
  return twMerge(clsx(inputs));
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  // Rendered beside the label, outside the <label> element — e.g. a HelpTip
  // (#4244), whose button must not sit inside the label it explains.
  labelAside?: ReactNode;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, label, labelAside, error, hint, id, 'aria-describedby': ariaDescribedBy, ...props }, ref) => {
    // Never from the label text: two fields with the same label on one page then
    // shared an id, and the second one's label named (and focused) the first.
    const autoId = useId();
    const inputId = id || (label ? autoId : undefined);
    // The error (or hint) is the field's description, so it is read with the
    // field and not only seen under it (WCAG 3.3.1 / 1.3.1).
    const noteId = useId();
    const describedBy = [ariaDescribedBy, (error || hint) && noteId].filter(Boolean).join(' ') || undefined;

    return (
      // `min-w-0` so the field can shrink when it is a flex item. Without it a
      // control with a wide intrinsic size — `datetime-local` is the worst,
      // ~200px of browser chrome — forces its flex row past the viewport, which
      // is how a 360px German screen ends up with nine overflowing boxes
      // (#2310). It changes nothing outside a flex/grid parent.
      <div className="w-full min-w-0">
        {label && !labelAside && (
          <label
            htmlFor={inputId}
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {label}
            {props.required && <span aria-hidden="true" className="text-red-600 dark:text-red-400 ml-1">*</span>}
          </label>
        )}
        {label && labelAside && (
          <div className="mb-1.5 flex items-center gap-1">
            <label htmlFor={inputId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {label}
              {props.required && <span aria-hidden="true" className="text-red-600 dark:text-red-400 ml-1">*</span>}
            </label>
            {labelAside}
          </div>
        )}
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'block min-h-11 w-full rounded-lg border px-3.5 py-2.5 text-sm text-gray-900 dark:text-gray-100',
            'placeholder:text-gray-400',
            'focus:outline-none focus:ring-1 focus:ring-offset-0',
            'transition-colors duration-150',
            error
              ? 'border-red-300 focus:border-red-500 focus:ring-red-500 bg-red-50'
              : 'border-gray-300 dark:border-gray-700 focus:border-blue-500 focus:ring-blue-500 bg-white dark:bg-gray-800',
            'disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed',
            className
          )}
          {...props}
        />
        {hint && !error && <p id={noteId} className="mt-1.5 text-xs text-gray-500">{hint}</p>}
        {error && <p id={noteId} className="mt-1.5 text-xs text-red-600">{error}</p>}
      </div>
    );
  }
);

Input.displayName = 'Input';
