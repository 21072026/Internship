# 2026-12-30: compression in Caddy instead of Node (#4643)

- A flat CPU profile understated gzip: ~7 % of the samples, but 13-32 % more requests per second
  once it left the process. zlib does much of its work on Node's thread pool, which a main-thread profile does not show.
  Measure the change itself before you rank it.
- `header_up -Accept-Encoding` does not turn the app's compression off: Go's HTTP client then adds
  `Accept-Encoding: gzip` and unpacks the answer. Send `identity`.
- A Caddy site written as `http://127.0.0.1:4001` does not match a request with another `Host` and
  answers an empty `200`. A load test then reports 38,000 requests per second. Use `http://:4001`
  and print the response size next to the rate.
- Real Caddy in the container: `GOBIN=/tmp/cad go install github.com/caddyserver/caddy/v2/cmd/caddy@latest`.
