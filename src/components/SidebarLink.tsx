'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/**
 * One row of a shell's sidebar that knows whether it is the page on screen: the
 * same highlight and `aria-current` as the admin and mentor menus, for the shells
 * whose layout is a server component (company, affiliate, source). `exact` for a
 * shell's root, which every other page sits under.
 */
export function SidebarLink({
  href,
  icon,
  exact = false,
  children,
  testId,
  tourId,
}: {
  href: string;
  /** An icon element without a size or a color; both come from here. */
  icon: React.ReactNode;
  exact?: boolean;
  children: React.ReactNode;
  testId?: string;
  /** The `data-tour-id` a tour step points at (src/lib/tours.ts), e.g. `nav-dashboard`. */
  tourId?: string;
}) {
  const pathname = usePathname();
  const active = pathname === href || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      data-testid={testId}
      data-tour-id={tourId}
      className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors group ${
        active ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700 hover:bg-blue-50 hover:text-blue-700'
      }`}
    >
      <span aria-hidden="true" className={`flex-shrink-0 [&>svg]:h-5 [&>svg]:w-5 ${active ? 'text-blue-600' : 'text-gray-400 group-hover:text-blue-600'}`}>
        {icon}
      </span>
      {children}
    </Link>
  );
}
