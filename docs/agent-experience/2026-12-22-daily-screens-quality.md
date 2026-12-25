## 2026-12-22 — the daily (non-admin) screens, one by one (#4198, #4200, #4204, #4206, #4208, #4210)

- **"The request failed" had been drawn as "there is nothing" almost everywhere.** `fetch().then((r) => r.json())`
  with a `.catch(() => {})` gives an empty list, a blank form or an "off" switch. The blank form is the
  expensive one: a form that sends every field writes the blanks over the record. Use `loadJson()` and
  show the form only in the `ready` state.
- **A hidden tab must not mark messages as read, and a failed refresh must not replace the thread.** Both
  look fine with one tab and a good connection. Test with `page.route()` answering 500 and with the
  second tab in the background.
- **A `setup` endpoint that overwrites a live secret is an "off" switch without a code.** 2FA `setup` did
  that; the write is now conditional on the factor being off.
- **Playwright dismisses a native dialog nobody handles.** A spec that never registered a handler proved
  for months that "Login as" works, while it was really proving that *Cancel* logs in.
- **Result messages belong where the reader is.** A banner at the top of a page several screens long is
  silent. Use the toast.
- **A red spec that seeds a fixed name through the UI is usually your own database**: the row from the
  last local run answers `409 possible_duplicate`. Give such rows a unique name.
- **Production build + `next start` for local e2e**: 250 specs in 7 minutes; the dev server takes longer
  than that to compile the pages.
