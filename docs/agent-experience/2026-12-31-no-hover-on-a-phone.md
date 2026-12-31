## 2026-12-31 — what a phone cuts, nobody can read (#4879)

- **`truncate` needs a second way to the text, and a touch screen has none.** `ClippedTextTitles` (#4877) covers the
  mouse only. For a name that matters write `break-words sm:truncate`.
- **Never clamp a sentence somebody consents to.** The cookie banner was cut after two lines on phones, in the
  middle of what the visitor was agreeing to.
