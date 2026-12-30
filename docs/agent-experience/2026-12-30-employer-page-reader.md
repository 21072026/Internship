# Who reads a public page (2026-12-30)

- `hasSessionCookie()` says a cookie exists, not who the reader is or that the session is still valid.
  Use it only to skip the lookup; decide with `requestSession()`. The employer pages offered "Apply"
  to companies and mentors because the cookie alone decided.
