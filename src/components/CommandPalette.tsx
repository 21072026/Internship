'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { Building2, CalendarPlus, FileText, HelpCircle, Keyboard, ListChecks, Mail, MessageSquare, Search, Settings, Sun, User as UserIcon, type LucideIcon } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useModalFocus } from '@/components/ui/useModalFocus';
import type { AdminTier } from '@/lib/authzRule';
import { navAudienceAllows, navLinksForRole, tierAudience, visibleNavLinks, type NavRole } from '@/lib/navLinks';
import type { VerticalCapability } from '@/lib/verticals';
import { isMacPlatform, isTypingTarget, readSingleKeyShortcutsEnabled, writeSingleKeyShortcutsEnabled } from '@/lib/shortcuts';
import { THEME_CYCLE, applyTheme, readStoredTheme } from '@/lib/theme';
import { loadJson } from '@/lib/loadJson';
import { matchesSearch } from '@/lib/searchText';
import { findNavLinks } from '@/lib/navSearch';
import type { QuickAddId } from '@/lib/quickAdd';
import { helpHrefFrom } from '@/lib/helpHref';
import { useRecentRecords } from '@/lib/useRecentRecords';

// Read by who presses `?`, so no first load of a shell carries it.
const ShortcutsSheet = dynamic(() => import('@/components/ShortcutsSheet').then((m) => m.ShortcutsSheet).catch(() => () => null), { ssr: false });

interface UserHit { id: string; fullName: string; email: string; role: string; href: string }
interface CompanyHit { id: string; name: string; href: string; contact?: string | null }
interface RecordHit extends CompanyHit { kind: 'requisition' | 'cohort' | 'project' | 'campaign' }

const NO_QUICK_ADD: readonly { id: QuickAddId; href: string }[] = [];

type GroupId = 'recent' | 'goTo' | 'search' | 'actions';

interface PaletteOption {
  /** Stable key — also the DOM id (aria-activedescendant) and the testid suffix. */
  key: string;
  group: GroupId;
  label: string;
  hint?: string;
  icon: LucideIcon;
  href?: string;
  run?: () => void;
}

const GROUP_ORDER: GroupId[] = ['recent', 'goTo', 'search', 'actions'];
const LISTBOX_ID = 'command-palette-listbox';
const optionDomId = (key: string) => `command-palette-option-${key}`;
const groupHeadingId = (group: GroupId) => `command-palette-group-${group}`;
/** How many destinations to show before the user has typed anything. */
const GOTO_PREVIEW = 6;
/** And how many records opened before, above them. */
const RECENT_PREVIEW = 4;

/**
 * ⌘K command palette (#2079), mounted once per authenticated shell.
 *
 * It reuses GlobalSearch's combobox shape (flat option list → cursor →
 * `aria-activedescendant`) rather than inventing a second one, and
 * `useModalFocus` for the trap / Escape / focus return. Two rules it must keep:
 * the "Go to" entries come from `lib/navLinks` (the same list the sidebar
 * renders, so an entry can never point at a page this role is refused), and no
 * option performs a privileged write — every one is a link or a local UI action.
 *
 * No `dark:` variants on the gray/white utilities, same as GlobalSearch:
 * globals.css's flat `html.dark .bg-white` rules (specificity 0,2,1) outrank
 * Tailwind's `.dark .dark\:bg-*` (0,2,0), so a variant here would be dead
 * code. Those rules already paint the panel #111827 with #f3f4f6 / #9ca3af
 * text, a #374151 active row and a #1f2937 hover row.
 */
export function CommandPalette({
  role,
  capabilities,
  superAdmin = false,
  operator = false,
  adminTier,
  words,
  quickAdd = NO_QUICK_ADD,
}: {
  role: NavRole;
  capabilities?: readonly VerticalCapability[];
  /** Shows the super-admin-only destinations (#1575); off unless the layout says so. */
  superAdmin?: boolean;
  /** Shows the operator destinations (#1607); off unless the layout says so. */
  operator?: boolean;
  /** An ADMIN's tier: a narrower one loses the destinations it cannot open. */
  adminTier?: AdminTier | null;
  /** The other words an admin page is found by; from the layout, so that no other shell ships them. */
  words?: Readonly<Record<string, string>>;
  /** What the header's "New" menu offers (`quickAddFor()`), worked out by the layout: the permission table stays on the server. */
  quickAdd?: readonly { id: QuickAddId; href: string }[];
}) {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [isMac, setIsMac] = useState(false);
  // The `?` binding can be switched off from the sheet (WCAG 2.1.4, #2864).
  const [singleKey, setSingleKey] = useState(true);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<UserHit[]>([]);
  const [companies, setCompanies] = useState<CompanyHit[]>([]);
  const [records, setRecords] = useState<RecordHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const dialogRef = useModalFocus<HTMLDivElement>(open, () => setOpen(false));

  // Platform sniff after mount only — `navigator` is absent during SSR.
  useEffect(() => setIsMac(isMacPlatform()), []);
  useEffect(() => setSingleKey(readSingleKeyShortcutsEnabled()), []);
  const changeSingleKey = useCallback((enabled: boolean) => {
    writeSingleKeyShortcutsEnabled(enabled);
    setSingleKey(enabled);
  }, []);

  // /api/search is 401 for anyone who is not an admin or a mentor, so a mentee's
  // palette never asks. The server stays the authority either way.
  const canSearch = role === 'ADMIN' || role === 'MENTOR';

  const { recent, loadRecent } = useRecentRecords();

  const openPalette = useCallback(() => {
    setSheetOpen(false);
    setQ('');
    setUsers([]);
    setCompanies([]);
    setRecords([]);
    setActiveIndex(0);
    setOpen(true);
    if (canSearch) void loadRecent();
  }, [canSearch, loadRecent]);

  // Global bindings. Both live here so one mounted component owns every
  // shortcut the registry advertises.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // `useModalFocus` assumes one blocking modal at a time, so a global
      // shortcut must not stack a second one on top of an open dialog.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        openPalette();
        return;
      }
      // Storage is read at the key press too: this listener is attached a render
      // before the stored choice reaches the state, and "off" must hold from the start.
      if (singleKey && e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey && readSingleKeyShortcutsEnabled()) {
        if (isTypingTarget(e.target)) return;
        // The state above starts at the default and catches up after hydration;
        // the stored choice is the one that counts from the first keypress.
        if (!readSingleKeyShortcutsEnabled()) return;
        e.preventDefault();
        setOpen(false);
        setSheetOpen(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    // "The shortcuts are live" marker (#2480). The listener exists only after
    // hydration, so a key pressed before it lands is simply lost — which is how
    // e2e-full kept pressing Ctrl+K once and then waiting 15s for a palette that
    // could never open. Set in the same effect that attaches the listener and
    // removed in its cleanup, so it cannot claim readiness the listener lacks.
    const root = document.documentElement;
    root.dataset.shortcuts = 'ready';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      delete root.dataset.shortcuts;
    };
  }, [openPalette, singleKey]);

  // Debounced people/company lookup, same 250 ms as the header search.
  useEffect(() => {
    if (!open || !canSearch || q.trim().length < 2) {
      setUsers([]); setCompanies([]); setFailed(false); setLoading(false);
      return;
    }
    setLoading(true);
    let cancelled = false;
    const id = setTimeout(async () => {
      const got = await loadJson<{ users?: UserHit[]; companies?: CompanyHit[]; records?: RecordHit[] }>(`/api/search?q=${encodeURIComponent(q)}`);
      if (cancelled) return;
      setFailed(got.state === 'failed');
      setUsers(got.state === 'ok' ? got.data.users ?? [] : []);
      setCompanies(got.state === 'ok' ? got.data.companies ?? [] : []);
      setRecords(got.state === 'ok' ? got.data.records ?? [] : []);
      setLoading(false);
    }, 250);
    return () => { cancelled = true; clearTimeout(id); };
  }, [q, open, canSearch]);

  const go = useCallback((href: string) => {
    setOpen(false);
    router.push(href);
  }, [router]);

  const cycleTheme = useCallback(() => {
    const current = readStoredTheme();
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(current) + 1) % THEME_CYCLE.length];
    applyTheme(next);
    // Best-effort account persist, exactly as ThemeToggle does.
    fetch('/api/profile', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: next }),
    }).catch(() => {});
    setOpen(false);
  }, []);

  const navLabels = t.nav as Record<string, string>;

  // Every action is a link or a local UI toggle — never a privileged write from
  // the client. The destinations are the same role-scoped pages the sidebar
  // already offers, so none of them can 403.
  const actions = useMemo<PaletteOption[]>(() => {
    const list: PaletteOption[] = [];
    if (role === 'ADMIN') {
      // The header's "New" menu, by the same rule (src/lib/quickAdd.ts).
      const drawn: Record<QuickAddId, { key: string; label: string; icon: LucideIcon }> = {
        lead: { key: 'action-add-lead', label: t.commandPalette.actions.addLead, icon: UserIcon },
        invite: { key: 'action-invite', label: t.commandPalette.actions.invite, icon: Mail },
        company: { key: 'action-add-company', label: t.commandPalette.actions.addCompany, icon: Building2 },
        role: { key: 'action-add-role', label: t.commandPalette.actions.addRole, icon: FileText },
        meeting: { key: 'action-add-meeting', label: t.commandPalette.actions.addMeeting, icon: CalendarPlus },
        todo: { key: 'action-todo', label: t.commandPalette.actions.addTodo, icon: ListChecks },
      };
      for (const { id, href } of quickAdd) list.push({ ...drawn[id], group: 'actions', href });
    } else if (role === 'MENTOR') {
      list.push({ key: 'action-invite', group: 'actions', label: t.commandPalette.actions.invite, icon: Mail, href: '/mentor/invite' });
    }
    if (role !== 'ADMIN') list.push({ key: 'action-todo', group: 'actions', label: t.commandPalette.actions.addTodo, icon: ListChecks, href: '/todos?new=todo' });
    list.push({ key: 'action-messages', group: 'actions', label: t.commandPalette.actions.messages, icon: MessageSquare, href: '/messages' });
    list.push({ key: 'action-help', group: 'actions', label: t.accountChrome.help, icon: HelpCircle, href: helpHrefFrom(pathname) });
    list.push({ key: 'action-theme', group: 'actions', label: t.commandPalette.actions.toggleTheme, icon: Sun, run: cycleTheme });
    list.push({
      key: 'action-shortcuts',
      group: 'actions',
      label: t.commandPalette.actions.shortcuts,
      icon: Keyboard,
      run: () => { setOpen(false); setSheetOpen(true); },
    });
    return list;
  }, [role, t, cycleTheme, pathname, quickAdd]);

  const options = useMemo<PaletteOption[]>(() => {
    const needle = q.trim();
    const matches = (label: string) => matchesSearch(needle, [label]);

    const audience = { superAdmin, operator, ...tierAudience(adminTier) };
    const baseLinks = capabilities
      ? visibleNavLinks(navLinksForRole(role), capabilities, audience)
      : navLinksForRole(role).filter((l) => navAudienceAllows(l, audience));
    const links = findNavLinks(baseLinks, needle, (l) => [navLabels[l.key] ?? l.key], words)
      .map((l) => ({ link: l, label: navLabels[l.key] ?? l.key }));
    const goTo: PaletteOption[] = (needle ? links : links.slice(0, GOTO_PREVIEW)).map(({ link, label }) => ({
      key: `goto-${link.href.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      group: 'goTo',
      label,
      hint: link.href,
      icon: link.icon,
      href: link.href,
    }));

    const before: PaletteOption[] = needle ? [] : recent.slice(0, RECENT_PREVIEW).map((r) => ({
      key: `recent-${r.ref.replace(':', '-')}`,
      group: 'recent',
      label: r.name,
      hint: r.kind === 'company' ? t.search.company : r.kind ? t.search.kinds[r.kind] : (t.search.roles as Record<string, string>)[r.role ?? ''] ?? r.role,
      icon: r.kind === 'company' ? Building2 : r.kind ? FileText : UserIcon,
      href: r.href,
    }));

    const hits: PaletteOption[] = [
      ...users.map((u) => ({
        key: `user-${u.id}`, group: 'search' as const, label: u.fullName, hint: u.email, icon: UserIcon, href: u.href,
      })),
      ...companies.map((c) => ({
        key: `company-${c.id}`, group: 'search' as const, label: c.name, hint: c.contact ?? t.search.company, icon: Building2, href: c.href,
      })),
      ...records.map((r) => ({
        key: `${r.kind}-${r.id}`, group: 'search' as const, label: r.name, hint: t.search.kinds[r.kind], icon: FileText, href: r.href,
      })),
    ];

    // A setting has no page of its own; the settings page finds it by name. Last, and
    // only once the lookup has answered, so Enter never takes it in place of a person.
    const inSettings: PaletteOption[] = needle.length >= 2 && !loading && baseLinks.some((l) => l.href === '/admin/settings')
      ? [{
        key: 'find-setting', group: 'actions', label: t.commandPalette.actions.findSetting.replace('{q}', () => needle),
        icon: Settings, href: `/admin/settings?find=${encodeURIComponent(needle)}`,
      }]
      : [];

    // More than one word may be a to-do of one's own: it opens the list with them in the box.
    const asTodo: PaletteOption[] = /\S\s+\S/.test(needle) && !loading && adminTier !== 'OBSERVER'
      ? [{
        key: 'todo-from-text', group: 'actions', label: t.commandPalette.actions.todoFromText.replace('{q}', () => needle),
        icon: ListChecks, href: `/todos?new=todo&title=${encodeURIComponent(needle)}`,
      }]
      : [];

    // An admin's palette already ends in the settings search; for the others one word that
    // finds nothing says so.
    const inHelp: PaletteOption[] = needle.length >= 3 && !loading && (role === 'ADMIN' || asTodo.length > 0)
      ? [{
        key: 'search-help', group: 'actions', label: t.commandPalette.actions.searchHelp.replace('{q}', () => needle),
        icon: HelpCircle, href: `/help?q=${encodeURIComponent(needle)}`,
      }]
      : [];

    return [...before, ...goTo, ...hits, ...actions.filter((a) => matches(a.label)), ...inSettings, ...inHelp, ...asTodo];
  }, [q, loading, t.commandPalette, role, navLabels, recent, users, companies, records, actions, t.search, capabilities, superAdmin, operator, adminTier, words]);

  // Reset the cursor whenever the candidate set changes shape, so the highlight
  // can never point past the end of the list.
  useEffect(() => { setActiveIndex(0); }, [q]);
  useEffect(() => {
    setActiveIndex((i) => (options.length === 0 ? 0 : Math.min(i, options.length - 1)));
  }, [options.length]);

  // The records opened before come a moment after the palette, above what it
  // already lists: a cursor moved in the meantime stays on its option.
  const recentOnTop = useRef(0);
  const shownBefore = q.trim() ? 0 : Math.min(recent.length, RECENT_PREVIEW);
  useEffect(() => {
    const more = shownBefore - recentOnTop.current;
    recentOnTop.current = shownBefore;
    setActiveIndex((i) => (i === 0 ? 0 : Math.max(0, i + more)));
  }, [shownBefore]);

  // Keep the highlighted option inside the scroll area.
  useEffect(() => {
    if (!open) return;
    const key = options[activeIndex]?.key;
    if (!key || !listRef.current) return;
    document.getElementById(optionDomId(key))?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, options, open]);

  const select = useCallback((option: PaletteOption | undefined) => {
    if (!option) return;
    if (option.run) option.run();
    else if (option.href) go(option.href);
  }, [go]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      select(options[activeIndex]);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    if (options.length === 0) return;
    e.preventDefault();
    setActiveIndex((i) => {
      if (e.key === 'Home') return 0;
      if (e.key === 'End') return options.length - 1;
      if (e.key === 'ArrowDown') return i >= options.length - 1 ? 0 : i + 1;
      return i <= 0 ? options.length - 1 : i - 1;
    });
  };

  const activeKey = options[activeIndex]?.key;
  const showEmpty = options.length === 0;
  const statusText = loading
    ? t.commandPalette.searching
    : showEmpty
      ? (failed ? t.common.error : t.commandPalette.noResults)
      : `${failed ? `${t.common.error} ` : ''}${t.commandPalette.resultCount.replace('{count}', String(options.length))}`;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-[200] flex items-start justify-center bg-black/50 p-4 pt-[10vh]"
          onClick={() => setOpen(false)}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label={t.commandPalette.title}
            data-testid="command-palette"
            tabIndex={-1}
            className="w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3">
              <Search className="h-4 w-4 text-gray-500" aria-hidden="true" />
              <input
                data-testid="command-palette-input"
                role="combobox"
                aria-expanded={!showEmpty}
                aria-controls={showEmpty ? undefined : LISTBOX_ID}
                aria-activedescendant={activeKey ? optionDomId(activeKey) : undefined}
                aria-autocomplete="list"
                aria-label={t.commandPalette.placeholder}
                autoComplete="off"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={t.commandPalette.placeholder}
                className="flex-1 bg-transparent text-sm text-gray-900 outline-none"
              />
            </div>

            <div ref={listRef} className="max-h-80 overflow-y-auto">
              {showEmpty ? (
                <p data-testid="command-palette-empty" className="px-4 py-6 text-center text-sm text-gray-500">
                  {loading ? t.commandPalette.searching : failed ? t.common.error : t.commandPalette.noResults}
                </p>
              ) : (
                <div id={LISTBOX_ID} role="listbox" aria-label={t.commandPalette.title}>
                  {GROUP_ORDER.map((group) => {
                    const inGroup = options.filter((o) => o.group === group);
                    if (inGroup.length === 0) return null;
                    return (
                      <div key={group} role="group" aria-labelledby={groupHeadingId(group)}>
                        <p
                          id={groupHeadingId(group)}
                          className="px-4 pt-3 pb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                        >
                          {group === 'recent' ? t.search.recent : t.commandPalette.groups[group]}
                        </p>
                        {inGroup.map((option) => {
                          const index = options.indexOf(option);
                          const Icon = option.icon;
                          const active = index === activeIndex;
                          return (
                            <div
                              key={option.key}
                              id={optionDomId(option.key)}
                              data-testid={`command-palette-option-${option.key}`}
                              role="option"
                              aria-selected={active}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => select(option)}
                              className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm ${
                                active
                                  ? 'bg-gray-100 ring-2 ring-inset ring-blue-500'
                                  : 'hover:bg-gray-50'
                              }`}
                            >
                              <Icon className="h-4 w-4 flex-shrink-0 text-gray-400" aria-hidden="true" />
                              <span className="truncate text-gray-900">{option.label}</span>
                              {option.hint && (
                                <span className="ml-auto truncate pl-3 text-xs text-gray-500">
                                  {option.hint}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              )}
              {failed && !showEmpty && (
                <p data-testid="command-palette-failed" className="px-4 py-3 text-sm text-red-700">{t.common.error}</p>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-gray-200 px-4 py-2">
              <span className="text-xs text-gray-500">{t.commandPalette.hint}</span>
              <button
                type="button"
                data-testid="command-palette-shortcuts"
                onClick={() => { setOpen(false); setSheetOpen(true); }}
                className="rounded-lg px-2 py-1 text-xs text-gray-600 hover:bg-gray-100 hover:text-gray-900"
              >
                {t.commandPalette.footerHint.replace('{key}', '?')}
              </button>
            </div>

            {/* Result count for assistive tech. */}
            <p role="status" aria-live="polite" className="sr-only" data-testid="command-palette-status">
              {statusText}
            </p>
          </div>
        </div>
      )}

      {sheetOpen && <ShortcutsSheet
        open={sheetOpen}
        isMac={isMac}
        singleKeyEnabled={singleKey}
        onSingleKeyChange={changeSingleKey}
        onClose={() => setSheetOpen(false)}
      />}
    </>
  );
}
