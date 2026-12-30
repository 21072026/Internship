# Addresses nobody links to (2026-12-30)

- A crawl of our own links finds no 404, because nobody links to a wrong address. Request the words people type
  (`/login`, `/dashboard`, `/kontakt`, `/impressum`) and what software asks for (`/.well-known/change-password`).
- They live in `GUESSED_ADDRESSES` in `next.config.js`. Redirects run before the middleware, keep the query string
  and ignore case. A word of one language goes to that language's address, so the reader is not sent to English.
