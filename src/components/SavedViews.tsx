'use client';

import { useSave } from '@/lib/useSave';
import { useOnce } from '@/lib/useOnce';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bookmark, House, Pencil, Users, X } from 'lucide-react';
import { useT } from '@/i18n/client';
import { isOwnListSurface, isViewOpen, type SavedViewDto, type SavedViewSurface } from '@/lib/savedViews';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { May, useWholeOrg } from '@/lib/adminTierClient';

type Filters = Record<string, string>;
interface LocalView { name: string; filters: Filters }

const icon = (open: boolean) => (open ? 'text-blue-100 hover:text-white' : 'text-blue-400 hover:text-blue-700');

// Named filter presets for a list page. The view the list stands on is filled;
// its author renames it, shares it or gives it the filters set now (PATCH).
//
// With a `surface` (#1900) the views live on the server: they follow the admin
// to another device, and one can be shared with every admin of the org. The
// first time a surface has no server views but this browser still holds
// localStorage presets under `storageKey`, they are moved up once (as private
// views) and the key is cleared — nobody loses the presets they had.
//
// One view can be the list's start (docs/saved-views.md): the list opens with it
// whenever its address asks for nothing else. Kept in this browser.
//
// On a list of the viewer's own records (a mentor's mentees) a view is always
// private, so sharing is not offered. Without a `surface` it stays the
// localStorage preset it always was.
export function SavedViews({
  storageKey,
  surface,
  current,
  onApply,
}: {
  storageKey: string;
  surface?: SavedViewSurface;
  current: Filters;
  onApply: (f: Filters) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const sendSave = useSave();
  const s = t.savedViews;
  const [views, setViews] = useState<SavedViewDto[]>([]);
  const [dialog, setDialog] = useState(false);
  // The view the dialog changes; null when it saves a new one.
  const [editing, setEditing] = useState<SavedViewDto | null>(null);
  const [takeFilters, setTakeFilters] = useState(false);
  const [name, setName] = useState('');
  const [share, setShare] = useState(false);
  const [error, setError] = useState('');

  const startKey = `saved-view-start:${surface}`;
  const [startId, setStartId] = useState<string | null>(null);
  const started = useRef(false);
  const toggleStart = (id: string) => {
    const next = startId === id ? null : id;
    setStartId(next);
    try {
      if (next) localStorage.setItem(startKey, next);
      else localStorage.removeItem(startKey);
    } catch {
      /* storage unavailable: the choice lasts as long as this page */
    }
  };

  const readLocal = useCallback((): LocalView[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [storageKey]);

  // The shared list is the whole organization's; a PROGRAM_ADMIN is refused it.
  const wholeOrg = useWholeOrg();
  const closed = !!surface && !wholeOrg;

  const load = useCallback(async () => {
    if (closed) return;
    if (!surface) {
      setViews(readLocal().map((v) => ({ id: v.name, name: v.name, filters: v.filters, visibility: 'PRIVATE', mine: true, author: null })));
      return;
    }
    const res = await fetch(`/api/admin/saved-views?surface=${surface}`).catch(() => null);
    if (!res?.ok) return;
    let list: SavedViewDto[] = (await res.json()).views ?? [];
    // One-time move of this browser's old presets (#1900).
    const local = readLocal();
    const toMove = local.filter((v) => !list.some((there) => there.mine && there.name === v.name));
    if (toMove.length > 0) {
      const kept: LocalView[] = [];
      for (const v of toMove) {
        const moved = await fetch('/api/admin/saved-views', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ surface, name: v.name, filters: v.filters, visibility: 'PRIVATE' }),
        }).catch(() => null);
        // Not on the server yet: it stays in this browser and is tried again next time.
        if (!moved?.ok) kept.push(v);
      }
      try {
        if (kept.length > 0) localStorage.setItem(storageKey, JSON.stringify(kept));
        else localStorage.removeItem(storageKey);
      } catch {
        /* storage unavailable — the server copy is what counts now */
      }
      const again = await fetch(`/api/admin/saved-views?surface=${surface}`).catch(() => null);
      if (again?.ok) list = (await again.json()).views ?? [];
    }
    setViews(list);
  }, [surface, storageKey, readLocal, closed]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (started.current || !surface || views.length === 0) return;
    started.current = true;
    let id: string | null = null;
    try {
      id = localStorage.getItem(startKey);
    } catch {
      return;
    }
    setStartId(id);
    const start = views.find((v) => v.id === id);
    // An address with a filter in it was asked for by a link or by Back.
    if (start && !window.location.search) onApply(start.filters);
  }, [views, surface, startKey, onApply]);

  const openDialog = (view: SavedViewDto | null) => {
    setEditing(view);
    setName(view?.name ?? '');
    setShare(view?.visibility === 'ORG');
    setTakeFilters(false);
    setError('');
    setDialog(true);
  };

  const [saving, once] = useOnce();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void once(async () => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setError('');
      if (!surface) {
        const next = [...readLocal().filter((v) => v.name !== trimmed), { name: trimmed, filters: current }];
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          setError(s.failed);
          return;
        }
      } else {
        const visibility = share ? 'ORG' : 'PRIVATE';
        const res = await fetch(editing ? `/api/admin/saved-views/${editing.id}` : '/api/admin/saved-views', {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            editing
              ? { name: trimmed, visibility, ...(takeFilters ? { filters: current } : {}) }
              : { surface, name: trimmed, filters: current, visibility },
          ),
        }).catch(() => null);
        if (!res?.ok) {
          setError(res?.status === 409 ? s.nameTaken : s.failed);
          return;
        }
      }
      setDialog(false);
      await load();
    });
  };

  const remove = async (view: SavedViewDto) => {
    const message = interpolate(view.visibility === 'ORG' ? s.removeSharedConfirm : s.removeConfirm, { name: view.name });
    if (!(await confirm({ message: message, confirmLabel: t.common.delete, danger: true }))) return;
    if (editing?.id === view.id) setDialog(false);
    if (!surface) {
      localStorage.setItem(storageKey, JSON.stringify(readLocal().filter((v) => v.name !== view.name)));
    } else {
      await sendSave(`/api/admin/saved-views/${view.id}`, { method: 'DELETE' });
    }
    await load();
  };

  if (closed) return null;
  const editedDiffers = !!editing && !isViewOpen(editing.filters, current);
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <May permission="content.write"><button
        type="button"
        onClick={() => (dialog && !editing ? setDialog(false) : openDialog(null))}
        data-testid="saved-views-save"
        aria-expanded={dialog && !editing}
        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300"
      >
        <Bookmark className="h-4 w-4" />
        {s.save}
      </button></May>
      {views.map((v) => {
        const open = isViewOpen(v.filters, current);
        return (
        <span
          key={v.id}
          data-testid={`saved-view-chip-${v.id}`}
          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm ${open ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700'}`}
          title={v.visibility === 'ORG' ? (v.mine ? s.shared : s.sharedBy.replace('{name}', v.author ?? '')) : undefined}
        >
          {v.visibility === 'ORG' && <Users className="h-3.5 w-3.5" aria-label={s.shared} />}
          <button type="button" onClick={() => onApply(v.filters)} aria-pressed={open} className="font-medium hover:underline">{v.name}</button>
          {surface && (open || v.id === startId) && (
            <button
              type="button"
              onClick={() => toggleStart(v.id)}
              aria-pressed={v.id === startId}
              aria-label={interpolate(s.start, { name: v.name })}
              title={interpolate(s.start, { name: v.name })}
              className={`-my-1 p-1.5 ${icon(open)}`}
              data-testid={`saved-view-start-${v.id}`}
            >
              <House className="h-3 w-3" fill={v.id === startId ? 'currentColor' : 'none'} aria-hidden />
            </button>
          )}
          {v.mine && (
            <May permission="content.write">
              {surface && (
                <button type="button" onClick={() => openDialog(v)} aria-label={interpolate(s.edit, { name: v.name })} className={`-my-1 p-1.5 ${icon(open)}`} data-testid={`saved-view-edit-${v.id}`}>
                  <Pencil className="h-3 w-3" />
                </button>
              )}
              <button type="button" onClick={() => remove(v)} aria-label={s.remove} className={`-my-1 -mr-1.5 p-1.5 ${icon(open)}`} data-testid={`saved-view-remove-${v.id}`}>
                <X className="h-3 w-3" />
              </button>
            </May>
          )}
        </span>
        );
      })}
      {dialog && (
        <form onSubmit={save} className="flex w-full flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-2 dark:border-gray-700" data-testid="saved-views-dialog">
          <label className="sr-only" htmlFor={`saved-view-name-${storageKey}`}>{s.namePrompt}</label>
          <input
            id={`saved-view-name-${storageKey}`}
            key={editing?.id ?? 'new'}
            autoFocus
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            placeholder={s.namePrompt}
            data-testid="saved-views-name"
            className="min-h-[36px] flex-1 rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-800"
          />
          {surface && !isOwnListSurface(surface) && (
            <label className="flex items-center gap-1 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} data-testid="saved-views-share" />
              {s.share}
            </label>
          )}
          {editedDiffers && (
            <label className="flex items-center gap-1 text-sm text-gray-700 dark:text-gray-300">
              <input type="checkbox" checked={takeFilters} onChange={(e) => setTakeFilters(e.target.checked)} data-testid="saved-views-use-current" />
              {s.useCurrent}
            </label>
          )}
          <button type="submit" disabled={saving} className="min-h-[36px] disabled:opacity-50 rounded-lg bg-blue-600 px-3 py-1 text-sm font-medium text-white hover:bg-blue-700" data-testid="saved-views-confirm">{s.confirm}</button>
          <button type="button" onClick={() => setDialog(false)} className="min-h-[36px] rounded-lg px-3 py-1 text-sm text-gray-600 hover:bg-gray-50 dark:text-gray-300">{t.common.cancel}</button>
          {error && <p className="w-full text-sm text-red-600" role="alert">{error}</p>}
        </form>
      )}
    </div>
  );
}
