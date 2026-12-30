import { ReactNode, useId } from 'react';

// What Input and Select share around the control: its ids, the label above and
// the hint or error below.

export function useFieldIds({ id, label, note, describedBy }: { id?: string; label?: string; note?: string; describedBy?: string }) {
  // Never from the label text: two fields with the same label on one page then
  // shared an id, and the second one's label named (and focused) the first.
  const autoId = useId();
  // The error (or hint) is the field's description, so it is read with the
  // field and not only seen under it (WCAG 3.3.1 / 1.3.1).
  const noteId = useId();
  return {
    fieldId: id || (label ? autoId : undefined),
    noteId,
    describedBy: [describedBy, note && noteId].filter(Boolean).join(' ') || undefined,
  };
}

/** `aside` is rendered beside the label, outside the <label> element (#4244). */
export function FieldLabel({ htmlFor, label, aside, required }: { htmlFor?: string; label?: string; aside?: ReactNode; required?: boolean }) {
  if (!label) return null;
  const text = (
    <>
      {label}
      {required && <span aria-hidden="true" className="text-red-600 dark:text-red-400 ml-1">*</span>}
    </>
  );
  if (!aside) {
    return <label htmlFor={htmlFor} className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{text}</label>;
  }
  return (
    <div className="mb-1.5 flex items-center gap-1">
      <label htmlFor={htmlFor} className="text-sm font-medium text-gray-700 dark:text-gray-300">{text}</label>
      {aside}
    </div>
  );
}

export function FieldNote({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (error) return <p id={id} className="mt-1.5 text-xs text-red-600">{error}</p>;
  return hint ? <p id={id} className="mt-1.5 text-xs text-gray-500">{hint}</p> : null;
}
