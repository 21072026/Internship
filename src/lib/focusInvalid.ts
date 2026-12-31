/**
 * After a refused submit: put the cursor on the first field that carries an
 * error, once React has drawn the errors. On a phone that field is usually above
 * the screen, and the button alone looks as if it did nothing. react-hook-form
 * does this for the fields it registers; this is for the ones it does not know
 * (the skills chips, an organization's own questions).
 */
const INVALID = '[aria-invalid="true"], [data-invalid="true"] :is(input, select, textarea, button), [data-testid="dynamic-fields-load-error"] button';

export function focusFirstInvalid(): void {
  // Safari does not focus a clicked button, so there may be no form to start from.
  const root: ParentNode = document.activeElement?.closest('form') ?? document;
  setTimeout(() => root.querySelector<HTMLElement>(INVALID)?.focus(), 0);
}
