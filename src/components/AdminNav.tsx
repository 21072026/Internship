'use client';

import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown, ChevronRight, Pin, PinOff, Search } from 'lucide-react';
import { InstallAppButton } from '@/components/InstallAppButton';
import { useT } from '@/i18n/client';
import { groupNavLinks, isNavGroup, menuPathOf, navFamilyOf, type NavGroup, type NavLink, type NavRow } from '@/lib/navLinks';
import { useAdminNav } from '@/components/AdminNavProvider';
import { AdminNavBadge } from '@/components/AdminNavBadge';
import { findNavLinks } from '@/lib/navSearch';
import { interpolate } from '@/lib/interpolate';

// The route list itself lives in lib/navLinks — shared with the command
// palette's "Go to" group (#2079), so the two can never drift apart.
//
// Grouped like iOS Settings (#3752): the daily items flat on top, then one
// collapsible section per group (NAV_GROUPS order, empty groups dropped by
// groupNavLinks). Related pages share one row and are tabs on the page itself
// (#4138, NAV_FAMILIES + AdminSectionTabs). Groups start open; a
// closed group is remembered per browser, and the group holding the current
// page is always open.

// Pages a person keeps at the top of the menu, by nav key and per browser like the
// closed groups. A key the viewer may not (or no longer) see simply draws no row.
const PINNED_KEY = 'adminNav.pinned';
const MAX_PINNED = 8;

const COLLAPSED_KEY = 'adminNav.collapsedGroups';

function readList(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeList(key: string, list: string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* storage unavailable (private mode, blocked): the state just isn't remembered */
  }
}

export function AdminNav() {
  const t = useT();
  const { links: LINKS, counts } = useAdminNav();
  const pathname = menuPathOf(usePathname());
  const [q, setQ] = useState('');
  const nav = t.nav as Record<string, string>;
  const familyLabels = t.navFamilies as Record<string, string>;

  const items = useMemo(() => {
    if (!q.trim()) return LINKS;
    // The section's name finds its pages too: a row's label is what people remember.
    return findNavLinks(LINKS, q, (l) => {
      const family = navFamilyOf(l);
      return [nav[l.key] ?? l.key, family && familyLabels[family]];
    }, t.navWords);
  }, [q, nav, familyLabels, LINKS, t.navWords]);
  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(q.trim() !== '' ? resultCountMessage(t.a11y, items.length) : null);

  const isActive = (l: NavLink) =>
    l.exact ? pathname === l.href : pathname === l.href || pathname.startsWith(l.href + '/');

  const { top, sections } = useMemo(() => groupNavLinks(LINKS), [LINKS]);
  const groups = t.navGroups as Record<string, string>;
  const [collapsed, setCollapsed] = useState<NavGroup[]>([]);
  const [pinned, setPinned] = useState<string[]>([]);
  // Read after mount: the server render has no storage, and reading it during
  // render would make the first client render disagree with the server's.
  useEffect(() => {
    setCollapsed(readList(COLLAPSED_KEY).filter(isNavGroup));
    setPinned(readList(PINNED_KEY));
  }, []);
  const activeGroup = useMemo(
    () => sections.find((s) => s.rows.some((r) => r.members.some(isActive)))?.group ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections, pathname],
  );
  const isOpen = (g: NavGroup) => g === activeGroup || !collapsed.includes(g);
  const toggle = (g: NavGroup) => {
    // The active page's group cannot be closed out from under the reader.
    if (g === activeGroup) return;
    const next = collapsed.includes(g) ? collapsed.filter((x) => x !== g) : [...collapsed, g];
    setCollapsed(next);
    writeList(COLLAPSED_KEY, next);
  };

  const pinnedLinks = pinned.flatMap((key) => LINKS.filter((l) => l.key === key));
  const togglePin = (key: string) => {
    const next = pinned.includes(key) ? pinned.filter((x) => x !== key) : [...pinned, key].slice(-MAX_PINNED);
    setPinned(next);
    writeList(PINNED_KEY, next);
  };
  // The daily rows are at the top already; anything else can join them.
  const atTop = new Set(top.map((row) => row.link.key));

  const navRow = (row: NavRow, inPinned = false) => {
    const { link: l, members, family } = row;
    const Icon = l.icon;
    // The page on screen: on a sibling page the row is the current section, the tab is the page.
    const here = members.find(isActive);
    const pinKey = here && !atTop.has(here.key) && (inPinned || !pinned.includes(here.key)) ? here.key : null;
    const PinIcon = inPinned ? PinOff : Pin;
    return (
      <div key={l.href} className="relative">
        <Link
          href={l.href}
          data-tour-id={inPinned ? undefined : `nav-${l.key}`}
          data-testid={inPinned ? `nav-pinned-${l.key}` : family ? `nav-family-${family}` : undefined}
          aria-current={here ? (isActive(l) ? 'page' : 'true') : undefined}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors group ${pinKey ? 'pr-10' : ''} ${
            here ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-blue-50 hover:text-blue-700'
          }`}
        >
          <Icon className={`h-5 w-5 ${here ? 'text-blue-600' : 'text-gray-400 group-hover:text-blue-600'}`} />
          <span className="flex-1">{(family && familyLabels[family]) || (nav[l.key] ?? l.key)}</span>
          {/* A page behind a tab keeps its badge here, or its queue would be out of sight. */}
          {members.map((m) => <AdminNavBadge key={m.key} navKey={m.key} count={counts[m.key] ?? 0} />)}
        </Link>
        {pinKey && (
          <button
            type="button"
            onClick={() => togglePin(pinKey)}
            aria-label={interpolate(inPinned ? t.nav.unpinPage : t.nav.pinPage, { page: nav[pinKey] ?? pinKey })}
            title={interpolate(inPinned ? t.nav.unpinPage : t.nav.pinPage, { page: nav[pinKey] ?? pinKey })}
            data-testid={inPinned ? `nav-unpin-${pinKey}` : `nav-pin-${pinKey}`}
            className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-blue-600 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-blue-300 dark:hover:bg-blue-900/40"
          >
            <PinIcon className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
    );
  };

  const searching = q.trim() !== '';

  return (
    <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
      <div className="relative mb-2">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.nav.filterPlaceholder}
          aria-label={t.nav.filterPlaceholder}
          className="w-full rounded-lg border border-gray-200 pl-8 pr-2 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>
      {searching ? (
        // A search looks through every page, those behind a tab included, flat.
        items.map((link) => navRow({ link, members: [link] }))
      ) : (
        <>
          {pinnedLinks.length > 0 && (
            <div role="group" aria-label={t.nav.pinnedPages} className="mb-2 space-y-1 border-b border-gray-200 pb-2 dark:border-gray-800" data-testid="nav-pinned">
              <p className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{t.nav.pinnedPages}</p>
              {pinnedLinks.map((link) => navRow({ link, members: [link] }, true))}
            </div>
          )}
          {top.map((row) => navRow(row))}
          {sections.map((section) => {
            const open = isOpen(section.group);
            const label = groups[section.group] ?? section.group;
            return (
              <div key={section.group} className="pt-3" data-testid={`nav-group-${section.group}`}>
                <button
                  type="button"
                  onClick={() => toggle(section.group)}
                  aria-expanded={open}
                  aria-controls={`nav-group-items-${section.group}`}
                  data-testid={`nav-group-toggle-${section.group}`}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  <span className="flex-1">{label}</span>
                  {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                </button>
                {open && (
                  <div id={`nav-group-items-${section.group}`} className="mt-1 space-y-1">
                    {section.rows.map((row) => navRow(row))}
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
      {items.length === 0 && <p className="px-3 py-2 text-sm text-gray-400">{t.common.none}</p>}
      <InstallAppButton />
    </nav>
  );
}
