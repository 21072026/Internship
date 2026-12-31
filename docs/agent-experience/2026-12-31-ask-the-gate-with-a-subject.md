# A permission asked without a subject refuses a scoped admin

- `requirePermission('x.write')` with no `subject` is "the whole organization": a `PROGRAM_ADMIN` never passes it. A route whose rows have their own access rule passes `listing: true` and lets that rule answer.
- To find such routes, list the write permissions the tier holds (three) and grep the routes that ask one of them without a subject, then look for the button.
