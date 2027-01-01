import type { ComponentProps } from 'react';
import Link from 'next/link';
import { buttonClasses } from './Button';

/**
 * A link that looks like a button. Never put a `Button` inside a `Link`: that
 * is two stops for the keyboard and invalid HTML (button-in-link.test.mjs).
 */
export function ButtonLink({ variant, size, className, ...props }: ComponentProps<typeof Link> & Omit<Parameters<typeof buttonClasses>[0], 'className'>) {
  return <Link className={buttonClasses({ variant, size, className })} {...props} />;
}
