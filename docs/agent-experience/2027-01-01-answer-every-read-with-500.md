# Answer every read with a 500 and open all pages

- One Playwright route that fulfils every `GET /api/**` (except `/api/auth`) with a 500, then print each page's visible `empty-…` testids and error text. Two products, 94 pages, about a minute: it found four lists that said both "failed" and "nothing here yet".
- React error #419 in the console of such a sweep belongs to pages that end in `notFound()`; it is not a finding.
- `empty-` testids make the rule testable in one line: none of them may be visible beside `load-error`.
