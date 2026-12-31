## 2026-12-31 — admin screens in German (#4877)

- **Measure clipping in the longest language, not in the one you read.** A script that opens every admin page in
  German and lists elements with `scrollWidth > clientWidth` and no `title` found cut names, addresses and log
  lines on nine pages in one minute. Screenshots in Turkish had shown none of it.
- **One listener beats a `title` on every `truncate`.** `ClippedTextTitles` sets the tooltip on hover, only while
  the text is really cut. Do not add a hand-written `title` that repeats the text.
- **`truncate` on an `inline-flex` element cuts without "…".** The ellipsis needs a block child inside it.
- Before writing a round that follows a maintainer's rule, check what merged in the last hour: another thread had
  shipped the same rule (#4873) while the first draft of this session was being tested.
