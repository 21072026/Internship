// The answer to a public enquiry, as the draft that opens in the admin's own
// mail program: in the language the sender filled the form in, with a greeting
// and their own words quoted. ZERO imports, unit-tested in
// scripts/test/inquiry-reply.test.mjs. Nothing is sent from here.

export interface InquiryReplyTexts {
  /** `{company}` */
  subject: string;
  /** `{name}`; plain line breaks. */
  body: string;
}

// A mailto address is a command-line argument on some systems (about 2 000
// characters on Windows), and a Turkish or German letter costs six of them.
export const REPLY_QUOTE_MAX = 300;

/** The sender's own words: without the line inquirySubjectLine() puts above them, and cut to fit a link. */
export function quotedEnquiry(message: string | null): string {
  const own = (message ?? '').replace(/^\[[^\]\n]*\](\n+|$)/, '').trim();
  if (!own) return '';
  const chars = Array.from(own);
  const kept = chars.length > REPLY_QUOTE_MAX ? `${chars.slice(0, REPLY_QUOTE_MAX).join('').trimEnd()}…` : own;
  return kept.split(/\r?\n/).map((line) => `> ${line}`.trimEnd()).join('\n');
}

export function inquiryReplyHref(
  texts: InquiryReplyTexts,
  inquiry: { email: string; companyName: string; contactName: string; message: string | null },
): string {
  const subject = texts.subject.replace('{company}', () => inquiry.companyName);
  const quote = quotedEnquiry(inquiry.message);
  const body = `${texts.body.replace('{name}', () => inquiry.contactName)}\n\n\n${quote ? `\n${quote}\n` : ''}`;
  // A mailto body breaks its lines with CRLF (RFC 6068).
  return `mailto:${encodeURIComponent(inquiry.email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
}
