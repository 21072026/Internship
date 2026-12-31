'use client';

import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import { useT } from '@/i18n/client';

/**
 * Under every "we have sent you a mail": the address that was typed, and the way
 * back to correct it. These screens may not say whether the address is known, so a
 * typo is only noticed when it is read back. `spam` where the text above does not
 * already mention the folder.
 */
export function AddressCheck({ email, onChange, href, spam = false }: {
  email: string;
  onChange?: () => void;
  /** The form's own page, when the confirmation is another one. */
  href?: string;
  spam?: boolean;
}) {
  const t = useT().addressCheck;
  if (!email) return null;
  const action = 'inline-flex min-h-11 items-center font-medium text-blue-600 hover:underline';
  return (
    <div className="mt-4 text-center text-sm text-gray-600" data-testid="address-check">
      {spam && <p>{t.spam}</p>}
      <p className="mt-2 break-words">{t.typed.replace('{email}', () => email)}</p>
      {href ? (
        <Link href={href} onClick={onChange} className={action}>{t.change}</Link>
      ) : (
        <button type="button" onClick={onChange} className={action}>{t.change}</button>
      )}
    </div>
  );
}
