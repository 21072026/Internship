/**
 * `fetch()` for a save, that answers instead of throwing when the connection
 * drops (#4191).
 *
 * A save is written as `if (!res.ok) say why`, and a rejected `fetch` skips that
 * line: the button simply came back and nothing was said. Here a dropped
 * connection is a response like any other refusal — 503 with the code
 * `no_connection`, which `apiFailure()` words — so one branch covers both.
 *
 * An abort is the caller's own doing and still throws.
 */
export const NO_CONNECTION = 'no_connection';

export async function sendRequest(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return new Response(JSON.stringify({ code: NO_CONNECTION }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
