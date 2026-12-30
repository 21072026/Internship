# The language of a link must survive the pages without a language URL

- Only public pages have `/tr` and `/de` URLs. The next click (sign-in, register) had nothing to go by
  but `Accept-Language`. Measured with an `en-US` browser on `/de/for-companies`: `<html lang>` stayed
  `de` from the old layout while the new page's text was English.
- The rule sits in `getLocale()` (`src/i18n/server.ts`): URL, chosen cookie, account, visited language
  URL (`x-locale-visited`, set by the middleware only), browser, default.
- Test language with a browser context whose `locale` differs from the link; the default hides it.
