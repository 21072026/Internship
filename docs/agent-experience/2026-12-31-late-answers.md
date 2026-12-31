# Late answers and silent failures (#4890)

- To find a list that can show an older answer: list every `useCallback`/`useEffect` that fetches a
  template URL and has a filter in its dependencies, but neither `useLatestRequest()` nor a `live` flag.
  Clearing a debounce timer is not enough: the request it already started still answers.
- To find a silent failure: `if (res.ok) …` with neither an `else` nor `useAdminWrite()`, and
  `rows = res.ok ? … : []`, which turns a server error into "none".
- A page that needs two reads to draw itself must treat either failure as a failed load; `return null`
  on a missing second one is a blank page.
