// The address a person just registered with, carried to the sign-in page they are
// sent to next. In this tab's sessionStorage, never in the URL: an address in a
// query string ends up in logs, history and referrers. Read once, then gone.
const KEY = 'signin-email';

export function rememberSignInEmail(email: string): void {
  try {
    sessionStorage.setItem(KEY, email.trim());
  } catch {
    // Storage disabled: the field simply starts empty.
  }
}

export function takeSignInEmail(): string | null {
  try {
    const email = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return email;
  } catch {
    return null;
  }
}
