// Keeps a mailto link out of Cloudflare's "Email Obfuscation" (#4070).
//
// Behind a Cloudflare proxy with that feature on, every mailto link is
// rewritten to /cdn-cgi/l/email-protection#… and decoded by an injected
// email-decode.min.js — which our CSP (nonce + 'strict-dynamic') refuses, so
// the link lands on Cloudflare's protection page instead of a mail client.
// Cloudflare skips whatever sits between <!--email_off--> and <!--/email_off-->.
// React cannot emit a bare comment, so each marker rides in a `display:
// contents` span: it generates no box, so it is no flex item and takes no gap.
// A deployment without Cloudflare serves two empty spans and nothing else.
import type { ReactNode } from 'react';

const marker = (html: string) => <span className="contents" dangerouslySetInnerHTML={{ __html: html }} />;

export function EmailOff({ children }: { children: ReactNode }) {
  return (
    <>
      {marker('<!--email_off-->')}
      {children}
      {marker('<!--/email_off-->')}
    </>
  );
}
