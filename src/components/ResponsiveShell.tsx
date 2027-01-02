'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu, Search, X } from 'lucide-react';
import { EmailVerificationBanner } from '@/components/EmailVerificationBanner';
import { NotificationBell } from '@/components/NotificationBell';
import { MessagesButton } from '@/components/MessagesButton';
import { BetaBadge } from '@/components/BetaBadge';
import { JoinMeetingPill } from '@/components/JoinMeetingPill';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useT } from '@/i18n/client';

// App shell: sidebar is a static column on desktop and an off-canvas drawer
// (with a hamburger top bar) on mobile.
export function ResponsiveShell({
  sidebar,
  children,
  headerExtra,
  mobileSearch,
  brand,
  mobileChrome = true,
}: {
  sidebar: React.ReactNode;
  children: React.ReactNode;
  headerExtra?: React.ReactNode;
  // The search box of a phone: `headerExtra` is desktop-only, so without this a
  // phone had no search at all. Opened from the bar, mounted only while open.
  mobileSearch?: React.ReactNode;
  // White-label wordmark for the mobile top bar (#546); falls back to the
  // product name when not provided.
  brand?: React.ReactNode;
  // `false` hands a phone screen over to the page entirely (#2463): no top bar,
  // no drawer, no padding and no `min-h-screen` below `lg` — only the desktop
  // sidebar survives. For a route that is its own full-height frame with its own
  // way out (MessagesShell, #1006/#1009): that frame is sized to the viewport, so
  // every pixel of shell around it is document overflow — the 56px bar plus the
  // 2 x 16px padding were exactly the 88px the chat spec measured.
  mobileChrome?: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // On a phone (or a zoomed-in desktop window) the open drawer is a dialog: focus
  // moves into it, stays there, and Escape or closing returns it to the menu button.
  const drawerRef = useModalFocus<HTMLDivElement>(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const close = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change', close);
    return () => desktop.removeEventListener('change', close);
  }, [open]);
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname();
  // Picking a result navigates; the box has done its job.
  useEffect(() => setSearchOpen(false), [pathname]);
  // A menu longer than the window opened at its top, so on a page further down
  // the highlighted row was out of sight. Moves the menu's own scroll box only
  // (`scrollIntoView` may move the window too), and only when the row is hidden.
  // Any `aria-current` value: behind a tab the row is the section (`true`), not the page.
  const sidebarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = sidebarRef.current?.querySelector<HTMLElement>('nav [aria-current]');
    let box = row?.parentElement ?? null;
    while (box && box !== sidebarRef.current && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    if (!row || !box) return;
    const r = row.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  }, [pathname]);

  return (
    // `min-h-screen` is 100vh, which on a phone is taller than the 100dvh a
    // full-height frame sizes itself to, so a chromeless page only gets it at `lg`.
    <div className={`${mobileChrome ? 'min-h-screen' : 'lg:min-h-screen'} bg-gray-50 dark:bg-gray-950 lg:flex`}>
      {/* Mobile top bar */}
      {mobileChrome && (
        <header data-app-chrome className="no-print lg:hidden sticky top-0 z-30 flex items-center justify-between bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 h-14 px-2">
          {/* Keep enough room for the one-line wordmark and three 44px actions;
              the secondary environment badge returns at the sm breakpoint. */}
          <div className="flex items-center min-w-0">
            {brand ?? <span className="font-bold text-gray-900 dark:text-gray-100 truncate">InternshipCRM</span>}
            <BetaBadge className="ml-2 hidden flex-shrink-0 sm:inline-flex" />
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            {/* Only visible while a meeting is actually running (#51 follow-up). */}
            <JoinMeetingPill />
            {mobileSearch && (
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-label={t.search.placeholder}
                aria-expanded={searchOpen}
                data-testid="mobile-search-toggle"
                className="inline-flex min-h-11 min-w-11 items-center justify-center text-gray-600 hover:text-gray-900"
              >
                {searchOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Search className="h-5 w-5" aria-hidden="true" />}
              </button>
            )}
            <MessagesButton />
            <NotificationBell />
            {/* No negative margin: `-mr-2` pushed the icon 8px past the bar's px-4 and
                made the page 2px wider than a 320px phone (#936). */}
            <button onClick={() => setOpen(true)} aria-label={t.a11y.openMenu} aria-haspopup="dialog" aria-expanded={open} className="inline-flex min-h-11 min-w-11 items-center justify-center text-gray-600 hover:text-gray-900">
              <Menu className="h-6 w-6" aria-hidden="true" />
            </button>
          </div>
        </header>
      )}

      {mobileChrome && mobileSearch && searchOpen && (
        <div data-app-chrome className="no-print lg:hidden sticky top-14 z-20 border-b border-gray-200 bg-white p-2 dark:border-gray-800 dark:bg-gray-900">
          {mobileSearch}
        </div>
      )}

      {/* Overlay (mobile only) */}
      {open && (
        <div data-app-chrome className="fixed inset-0 bg-black/40 z-40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />
      )}

      {/* Sidebar: drawer on mobile, sticky column on desktop */}
      <div
        ref={drawerRef}
        {...(open ? { role: 'dialog', 'aria-modal': true, 'aria-label': t.a11y.mainMenu } : {})}
        tabIndex={-1}
        data-testid="app-drawer"
        data-app-chrome
        className={`no-print fixed inset-y-0 left-0 z-50 w-64 duration-200 lg:sticky lg:top-0 lg:h-screen lg:z-auto lg:translate-x-0 ${
          // Closed means out of the tab order too, not only out of sight. The
          // visibility waits for the slide on the way out and is instant on the way
          // in, because focus moves into the drawer the moment it opens.
          open ? 'translate-x-0 transition-transform' : '-translate-x-full transition-[transform,visibility] max-lg:invisible'
        }${mobileChrome ? '' : ' max-lg:hidden'}`}
      >
        <button
          onClick={() => setOpen(false)}
          aria-label={t.a11y.closeMenu}
          className="lg:hidden absolute top-1 right-1 z-10 inline-flex min-h-11 min-w-11 items-center justify-center text-gray-500 hover:text-gray-800"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
        {/* Close the drawer only when a navigation link is tapped — NOT on any
            click. A blanket handler also caught the account-menu toggle button,
            closing the whole drawer before its popover (with sign-out) could
            show, so mobile users couldn't reach sign-out. Buttons (account
            toggle, theme/language/font-size) now keep the drawer open. */}
        <div
          ref={sidebarRef}
          className="h-full"
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('a')) setOpen(false);
          }}
        >
          {sidebar}
        </div>
      </div>

      {/* A scroll box holds every `sticky` inside it back, and the page itself is
          what scrolls, so from a tablet up this is none. On a phone it still
          catches a box that is too wide. */}
      <main id="main-content" className="flex-1 overflow-auto min-w-0 md:overflow-visible">
        {/* Desktop-only top strip for search + notifications. Its height is held
            (16px + one 44px button): the buttons appear only once the session is
            known in the browser, and the whole page used to jump down by them. */}
        <div className="hidden lg:flex min-h-[60px] items-center justify-end gap-3 px-8 pt-4 no-print">
          {headerExtra}
          <JoinMeetingPill />
          <MessagesButton />
          <NotificationBell />
        </div>
        {/* Room under the last card for the floating feedback button (16px + 48px):
            at the end of a page it used to sit on that card's last control. */}
        <div className={mobileChrome ? 'p-4 pb-20 lg:p-8 lg:pb-20 lg:pt-2' : 'lg:p-8 lg:pt-2'}>
          {/* The impersonation banner is rendered app-wide in Providers — it has to
              show on the shell-less screens too (/messages, /account, ...). */}
          {mobileChrome ? (
            <EmailVerificationBanner />
          ) : (
            // In normal flow above a viewport-sized frame it would push the frame's
            // bottom edge off screen by its own height; on a phone the page owns it.
            <div className="hidden lg:block">
              <EmailVerificationBanner />
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
