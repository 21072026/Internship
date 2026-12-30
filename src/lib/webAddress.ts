/** "linkedin.com/in/jane" as people copy it, completed to a link. Anything that is not a bare domain stays as typed. */
export function withHttps(value: string): string {
  const typed = value.trim();
  return /^(?:[\p{L}\d-]+\.)+\p{L}{2,}(?:[/?#]\S*)?$/u.test(typed) ? `https://${typed}` : typed;
}
