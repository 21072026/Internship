import { InputHTMLAttributes, ReactNode, forwardRef } from 'react';
import { cn } from './cn';
import { FieldLabel, FieldNote, useFieldIds } from './Field';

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
    const { fieldId: inputId, noteId, describedBy } = useFieldIds({ id, label, note: error || hint, describedBy: ariaDescribedBy });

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
        />
        <FieldNote id={noteId} error={error} hint={hint} />
      </div>
    );
  }
);

Input.displayName = 'Input';
