// The one safe `{placeholder}` substitution (#921), in a module of its own since
// #4116: it lived in notificationText.ts, so the 39 components that only needed
// this function pulled the notification event templates into their dictionary
// scope (scripts/i18n-scopes.mjs follows imports). Client-safe, no imports.
//
// i18n-scopes: no-dictionary — reads no dictionary; its placeholders are not namespaces.

/**
 * Substitute `{placeholders}` in a dictionary template.
 *
 * Exported because it is the ONLY safe way to do this in the codebase, and any
 * template fed a user-typed value needs it. `template.replace('{x}', value)`
 * with a *string* replacement silently interprets `$&`, `$\``, `$'` and `$1`
 * inside the value: an impersonation reason of "Refund $& duplicate" renders as
 * "Refund {reason} duplicate", and "Ticket $' 12" loses the "Ticket" entirely.
 * A function replacer, as used here, returns its string verbatim.
 */
export function interpolate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key) => (key in values ? String(values[key]) : m));
}
