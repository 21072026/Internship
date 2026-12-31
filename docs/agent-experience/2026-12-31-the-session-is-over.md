# 2026-12-31: the session is over, and the page does not know

- "Try again" is a wrong sentence for a 401. Before wording an error per screen, ask whether one cause makes all screens fail at once; that cause gets one message, mounted once.
- next-auth's `getSession()` answers `null` both for "signed out" and for a dropped connection, and never recovers by itself from the second. Ask `/api/auth/session` directly and trust only a 200 with an empty body.
- With no session held, `update()` does nothing. The `storage` event `nextauth.message` is the way to make the provider read again.
- Specs that call `clearCookies()` in the middle of a test now meet a dialog on account pages when the tab gets the focus.
