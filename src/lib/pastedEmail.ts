// An address copied out of a mail, a chat or a PDF brings company: "Jane Doe <jane@…>",
// "mailto:", a full stop, or a zero-width character nobody can see. The browser then
// refuses an address that looks right, so the field takes only the address.

/** The one address in a pasted text, or null when there is nothing to clean up (or no single address). */
export function pastedEmail(text: string): string | null {
  const seen = text.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  const found = new Set((seen.match(/[^\s<>()[\],;:"“”„]+@[^\s<>()[\],;:"“”„?]+/g) ?? []).map((a) => a.replace(/^['‘’.]+|['‘’.!]+$/g, '')));
  const [email] = found;
  return found.size === 1 && email !== text ? email : null;
}
