'use client';

import { menuKeys } from '@/components/ui/rovingKeys';
import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut, Settings, ChevronUp, MessageSquareWarning, Handshake, HelpCircle } from 'lucide-react';
import { signOutEverywhere } from '@/lib/signOutClient';
import { SidebarAvatar } from '@/components/SidebarAvatar';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { ThemeToggle } from '@/components/ThemeToggle';
import { FontSizeControl } from '@/components/FontSizeControl';
import { DensityControl } from '@/components/DensityControl';
import { VersionFooter } from '@/components/VersionFooter';
import { useT } from '@/i18n/client';
import type { Locale } from '@/i18n/config';
import { helpHrefFrom } from '@/lib/helpHref';

// Consolidated sidebar footer: the collapsed row shows just the user's identity
// (avatar + name + email) and a chevron; clicking opens an upward popover with
// the account link, "My feedback", sign-out, language + theme controls and the version. Keeps
// the footer from becoming a crowded stack of controls.
export function AccountMenu({
  name,
  email,
  avatarUrl,
  fallback,
  avatarClassName,
  accountHref,
  locale,
  version,
  partnerPortal = false,
  helpHref,
}: {
  name?: string | null;
  email?: string | null;
  avatarUrl?: string | null;
  fallback: string;
  avatarClassName: string;
  accountHref: string;
  locale: Locale;
  version: string;
  /** The account is linked to an affiliate partner record (#4015): offer the way into the partner portal. */
  partnerPortal?: boolean;
  /** A shell with a guide of its own (the partner portal). Left out: /help, opened at the page in view (#4287). */
  helpHref?: string;
}) {
  const t = useT();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    // The panel sits BEFORE its trigger in the page, so without this Tab would
    // leave the menu instead of entering it.
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative p-4 border-t border-gray-200 dark:border-gray-800">
      {open && (
        <div
          data-testid="account-menu-panel"
          className="absolute bottom-full left-4 right-4 mb-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg p-2 z-50"
        >
          {/* The menu is its items; the language, theme and size controls below are
              ordinary buttons, which a `role="menu"` may not contain. */}
          <div ref={menu} role="menu" aria-label={t.accountChrome.nav} onKeyDown={menuKeys}>
          <Link
            href={accountHref}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
          >
            <Settings className="h-4 w-4" />
            {t.accountChrome.nav}
          </Link>
          <Link
            href={helpHref ?? helpHrefFrom(pathname)}
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            data-testid="account-menu-help"
          >
            <HelpCircle className="h-4 w-4" />
            {t.accountChrome.help}
          </Link>
          {/* The reports this person sent with the feedback button (#3877), one
              click from every role's shell (#3910) — it used to be findable only
              from the account page and the feedback panel. */}
          <Link
            href="/account/feedback"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            data-testid="account-menu-feedback"
          >
            <MessageSquareWarning className="h-4 w-4" />
            {t.myFeedback.link}
          </Link>
          {partnerPortal && (
            <Link
              href="/affiliate"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
              data-testid="account-menu-partner-portal"
            >
              <Handshake className="h-4 w-4" />
              {t.accountChrome.partnerPortal}
            </Link>
          )}
          {/* A button rather than a link to /api/auth/signout: signing out has
              to give up the remembered device too, or the next page load would
              silently mint a new session and the sign-out would look broken
              (#1495). */}
          <button
            type="button"
            role="menuitem"
            onClick={() => { void signOutEverywhere(); }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/30 transition-colors"
          >
            <LogOut className="h-4 w-4" />
            {t.nav.signOut}
          </button>
          </div>
          <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
          <div className="flex items-center justify-between gap-2 px-3 py-1.5">
            <LanguageSwitcher current={locale} />
            <ThemeToggle />
          </div>
          <div className="flex items-center justify-center px-3 py-1">
            <FontSizeControl />
          </div>
          {/* Own row: the panel is only as wide as the sidebar, and both
              controls carry a label, so side by side they would collide. */}
          <div className="flex items-center justify-center px-3 py-1">
            <DensityControl />
          </div>
          <div className="px-3 pt-1">
            <VersionFooter version={version} />
          </div>
        </div>
      )}

      <button
        ref={trigger}
        type="button"
        data-testid="account-menu-button"
        data-tour-id="account-menu"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-3 w-full px-3 py-1.5 rounded-lg text-left hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
      >
        {/* "Account" is a CHILD, not an aria-label (#2967): as a label it
            REPLACED the name, so the button was called "Account" while it
            visibly read the signed-in person's name and e-mail — WCAG 2.5.3
            Label in Name. As a child it prefixes the name instead, so the
            visible text stays part of it. */}
        <span className="sr-only">{t.accountChrome.nav}</span>
        <SidebarAvatar avatarUrl={avatarUrl} name={name} fallback={fallback} className={avatarClassName} />
        {/* The signed-in person's name and e-mail: not in a feedback screenshot (#3938). */}
        <div className="min-w-0 flex-1" data-private>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{name}</p>
          <p className="text-xs text-gray-500 truncate">{email}</p>
        </div>
        <ChevronUp className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
    </div>
  );
}
