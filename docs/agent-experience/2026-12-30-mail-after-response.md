# Mail in a public route goes into `after()`

- A public form route must not await its mail: with a relay that accepts the connection and then
  says nothing, every recipient costs a full timeout while the visitor watches a spinner. Store the
  row, write the in-app notifications and create tokens in the request; send in `after()`.
- Create the TOKEN before the answer, not in `after()`: specs (and a fast user asking for a resend)
  read it right after the response.
- A spec that counts `EmailLog` rows straight after the POST needs `expect.poll`.
- To see the effect locally, point `SMTP_HOST`/`SMTP_PORT` at a TCP listener that never answers.
