import { ReactNode, SelectHTMLAttributes, forwardRef, useId } from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: Parameters<typeof clsx>) {
  return twMerge(clsx(inputs));
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  // Rendered beside the label, outside the <label> element — e.g. a HelpTip
  // (#4244), whose button must not sit inside the label it explains.
  labelAside?: ReactNode;
  error?: string;
  hint?: string;
  // `group` puts the option under an <optgroup> with that label (#1296 — the
  // referrer picker lists registered people and Source rows side by side).
  // Order is preserved exactly as given; see chunkOptions.
  options: Opt[];
  placeholder?: string;
}

type Opt = { value: string; label: string; group?: string };

// Chunk the options *in their given order* so grouping never reorders anything:
// consecutive options sharing a `group` become one <optgroup>, ungrouped options
// stay where the caller put them (the referrer picker's "+ add a new source"
// option has to come last, after the groups).
function chunkOptions(options: Opt[]): ({ group: null; option: Opt } | { group: string; options: Opt[] })[] {
  const chunks: ({ group: null; option: Opt } | { group: string; options: Opt[] })[] = [];
  for (const opt of options) {
    if (!opt.group) {
      chunks.push({ group: null, option: opt });
      continue;
    }
    const last = chunks[chunks.length - 1];
    if (last && last.group === opt.group) last.options.push(opt);
    else chunks.push({ group: opt.group, options: [opt] });
  }
  return chunks;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, label, labelAside, error, hint, id, options, placeholder, 'aria-describedby': ariaDescribedBy, ...props }, ref) => {
    // Never from the label text: two fields with the same label on one page then
    // shared an id, and the second one's label named (and focused) the first.
    const autoId = useId();
    const selectId = id || (label ? autoId : undefined);
    // The error (or hint) is the field's description, so it is read with the
    // field and not only seen under it (WCAG 3.3.1 / 1.3.1).
    const noteId = useId();
    const describedBy = [ariaDescribedBy, (error || hint) && noteId].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full">
        {label && !labelAside && (
          <label
            htmlFor={selectId}
            className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5"
          >
            {label}
            {props.required && <span aria-hidden="true" className="text-red-600 dark:text-red-400 ml-1">*</span>}
          </label>
        )}
        {label && labelAside && (
          <div className="mb-1.5 flex items-center gap-1">
            <label htmlFor={selectId} className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {label}
              {props.required && <span aria-hidden="true" className="text-red-600 dark:text-red-400 ml-1">*</span>}
            </label>
            {labelAside}
          </div>
        )}
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            'block min-h-11 w-full rounded-lg border px-3.5 py-2.5 text-sm text-gray-900 dark:text-gray-100',
            'focus:outline-none focus:ring-1 focus:ring-offset-0',
            'transition-colors duration-150 bg-white dark:bg-gray-800',
            error
              ? 'border-red-300 focus:border-red-500 focus:ring-red-500'
              : 'border-gray-300 dark:border-gray-700 focus:border-blue-500 focus:ring-blue-500',
            'disabled:bg-gray-50 disabled:text-gray-500 disabled:cursor-not-allowed',
            className
          )}
          {...props}
        >
          {/* A placeholder renders a disabled empty option; do not also pass an empty-value option. */}
          {placeholder && (
            <option value="" disabled>
              {placeholder}
            </option>
          )}
          {chunkOptions(options).map((chunk, i) =>
            chunk.group === null ? (
              <option key={chunk.option.value} value={chunk.option.value}>
                {chunk.option.label}
              </option>
            ) : (
              <optgroup key={`${chunk.group}-${i}`} label={chunk.group}>
                {chunk.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </optgroup>
            )
          )}
        </select>
        {hint && !error && <p id={noteId} className="mt-1.5 text-xs text-gray-500">{hint}</p>}
        {error && <p id={noteId} className="mt-1.5 text-xs text-red-600">{error}</p>}
      </div>
    );
  }
);

Select.displayName = 'Select';
