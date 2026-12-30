# 2026-12-29: a silent spam filter needs a signal that cannot be wrong

- A filter that answers a caught submission like a good one hides its own mistakes: no error, no log,
  no report. Compare only values from the same clock. `Date.now()` of the browser against the
  server's measures the device's clock error too; use `useFormTimer()` + `looksAutomated()`.
- `page.addInitScript` with a shifted `Date.now` reproduces a wrong device clock without touching
  timers, which `page.clock` would.
