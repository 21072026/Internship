# The server knew the reason, the screen did not say it (#4903)

- Scan: collect every `code: '…'` in the admin routes and look for the ones that occur nowhere outside `src/app/api`.
  A second scan lists the screens that write and never call `adminFailure()` / `useAdminWrite()` / `useRefusal()`.
- `if (!res.ok) throw new Error()` followed by a bare `catch` throws the reason away. Use `sendRequest()` and
  `useRefusal()`; the body is read from a clone, so the caller may still read it.
- A form that saves many fields at once needs the field in the answer. `PUT /api/admin/settings` returns `fields`, and
  the page finds the input through the `data-setting-key` mark beside it, so there is no second list to maintain.
