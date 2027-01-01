'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { FileText, Download, Pencil, Trash2, Upload } from 'lucide-react';
import { FileField } from '@/components/ui/FileField';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { DOCUMENT_TYPES } from '@/lib/documentFileRule';
import { useLocale, useT } from '@/i18n/client';
import { formatDate } from '@/lib/relativeTime';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { useSave } from '@/lib/useSave';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { interpolate } from '@/lib/interpolate';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { May, useMay } from '@/lib/adminTierClient';

interface Doc {
  id: string;
  type: string;
  title: string;
  filename: string;
  size: number;
  version: number;
  createdAt: string;
  requirementId: string | null;
  // The review chain (#1859): the owner sees where a document stands and why it was turned down.
  reviewStatus?: string;
  validUntil?: string | null;
  reviews?: { note: string | null }[];
}

interface Requirement { id: string; key: string; labels: { en: string; tr: string; de: string } }

// Generic document list + uploader. In `templates` mode it manages the shared
// admin template library; otherwise it manages one user's documents.
export function DocumentsManager({
  targetUserId,
  templates = false,
  canUpload = true,
  canDelete = true,
}: {
  targetUserId?: string;
  templates?: boolean;
  canUpload?: boolean;
  canDelete?: boolean;
}) {
  const t = useT();
  const mayUpload = useMay('content.write');
  const sendSave = useSave();
  const locale = useLocale();
  const { data: session } = useSession();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [requirementId, setRequirementId] = useState('');
  const [type, setType] = useState('OTHER');
  const [title, setTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [state, setState] = useState<LoadState>('loading');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [savingName, setSavingName] = useState(false);

  const query = templates ? 'templates=1' : `userId=${targetUserId ?? ''}`;
  const load = useCallback(async () => {
    const got = await loadJson<{ documents?: Doc[]; requirements?: Requirement[] }>(`/api/documents?${query}`);
    setState(got.state === 'failed' ? 'failed' : 'ready');
    if (got.state !== 'ok') return;
    setDocs(got.data.documents ?? []);
    setRequirements(got.data.requirements ?? []);
  }, [query]);
  useEffect(() => { load(); }, [load]);

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    setUploading(true); setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('type', templates ? 'OTHER' : type);
      if (title) fd.append('title', title);
      if (templates) fd.append('isTemplate', 'true');
      else if (targetUserId) fd.append('targetUserId', targetUserId);
      if (!templates && requirementId) fd.append('requirementId', requirementId);
      const res = await fetch('/api/documents', { method: 'POST', body: fd });
      if (!res.ok) throw new ShownError(apiFailure(res, await res.json().catch(() => ({})), t));
      setTitle(''); setRequirementId(''); setFileName(null); if (fileRef.current) fileRef.current.value = '';
      await load();
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setUploading(false);
    }
  };

  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renaming?.title.trim() || savingName) return;
    setSavingName(true);
    try {
      const saved = await sendSave(`/api/documents/${renaming.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: renaming.title }),
      });
      // Refused: the field stays open with what was typed.
      if (!saved.ok) return;
      setRenaming(null);
      await load();
    } finally {
      setSavingName(false);
    }
  };

  const remove = (d: Doc) => setPendingDelete({ id: d.id, title: d.title });

  const confirmRemove = async () => {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await sendSave(`/api/documents/${pendingDelete.id}`, { method: 'DELETE' });
      await load();
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))} KB`;
  const typeLabel = (ty: string) => (t.documents.types as Record<string, string>)[ty] ?? ty;

  return (
    <>
    <Card>
      <CardHeader><CardTitle>{templates ? t.documents.uploadedTitle : t.documents.title}</CardTitle></CardHeader>

      {error && <div role="alert" className="mb-3 p-2 bg-red-50 border border-red-200 rounded text-red-700 text-sm">{error}</div>}

      {state === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="documents-load-error" />}
      {docs.length === 0 ? (
        state !== 'ready' ? (
          state === 'loading' && <p className="py-4 text-sm text-gray-500">{t.common.loading}</p>
        ) : templates ? (
          <EmptyState
            testId="document-templates"
            size="sm"
            icon={FileText}
            title={t.emptyStates.documentTemplates.title}
            body={t.emptyStates.documentTemplates.body}
          />
        ) : (
          // The same list is read by an admin, the mentee it belongs to and
          // their mentor — each needs a different sentence about what happens
          // next. Uploading is the control right below, so no link.
          <EmptyState
            testId="documents"
            size="sm"
            icon={FileText}
            role={session?.user?.role}
            title={t.emptyStates.documents.title}
            byRole={{
              ADMIN: { body: mayUpload ? t.emptyStates.documents.adminBody : undefined },
              MENTOR: { body: t.emptyStates.documents.mentorBody },
              MENTEE: { body: t.emptyStates.documents.menteeBody },
            }}
          />
        )
      ) : (
        <div className="divide-y divide-gray-50 mb-4">
          {docs.map((d) => (
            <div key={d.id} data-testid={`doc-${d.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <FileText className="h-4 w-4 text-gray-400 flex-shrink-0" />
              <div className="min-w-40 flex-1">
                {renaming?.id === d.id ? (
                  <form onSubmit={rename} className="flex flex-wrap items-center gap-2 py-1" onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }}>
                    <div className="min-w-40 flex-1">
                      <Input aria-label={interpolate(t.documents.rename, { title: d.title })} maxLength={TEXT_LIMITS.documentTitle} value={renaming.title} onChange={(e) => setRenaming({ id: d.id, title: e.target.value })} required autoFocus />
                    </div>
                    <Button type="submit" size="sm" loading={savingName}>{t.common.save}</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>{t.common.cancel}</Button>
                  </form>
                ) : (
                  <p className="text-sm text-gray-800 line-clamp-2 break-words" title={d.title}>{d.title}</p>
                )}
                <p className="text-xs text-gray-600 dark:text-gray-400">{kb(d.size)} · v{d.version}</p>
                {!templates && d.reviewStatus === 'REJECTED' && d.reviews?.[0]?.note && (
                  <p className="text-xs text-red-700 dark:text-red-300" data-testid={`doc-rejected-${d.id}`}>{t.documentReview.rejectedBecause.replace('{reason}', d.reviews[0].note)}</p>
                )}
                {!templates && d.reviewStatus === 'APPROVED' && d.validUntil && (
                  <p className="text-xs text-gray-600 dark:text-gray-400">{t.documentReview.validUntil.replace('{date}', formatDate(d.validUntil, locale))}</p>
                )}
              </div>
              <div className="ml-auto flex items-center gap-3">
              {!templates && d.requirementId && d.reviewStatus && d.reviewStatus !== 'APPROVED' && (
                <Badge variant={d.reviewStatus === 'PENDING' ? 'warning' : 'danger'} data-testid={`doc-status-${d.id}`}>
                  {t.documentReview.status[d.reviewStatus as keyof typeof t.documentReview.status] ?? d.reviewStatus}
                </Badge>
              )}
              {!templates && <Badge variant="info">{typeLabel(d.type)}</Badge>}
              <a href={`/api/documents/${d.id}`} target="_blank" rel="noopener noreferrer" aria-label={t.documents.download} className="text-gray-400 hover:text-blue-600"><Download className="h-4 w-4" /></a>
              {canDelete && (
                <May permission="content.write"><button onClick={() => setRenaming({ id: d.id, title: d.title })} aria-label={interpolate(t.documents.rename, { title: d.title })} data-testid={`doc-rename-${d.id}`} className="-m-1 p-1.5 text-gray-400 hover:text-blue-600"><Pencil className="h-4 w-4" /></button></May>
              )}
              {canDelete && (
                <May permission="content.write"><button onClick={() => remove(d)} aria-label={t.common.delete} className="-m-1 p-1.5 text-gray-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></May>
              )}
              </div>
            </div>
          ))}
        </div>
      )}

      {canUpload && (
        <May permission="content.write"><form onSubmit={upload} className="flex flex-wrap items-end gap-2 border-t border-gray-100 pt-3">
          {/* aria-label, not a visible <label>: the row is a compact inline
              form and both controls are self-evident sighted — but a file input
              with no accessible name is a `label` CRITICAL, and a screen reader
              reaching it hears only "button". Found by the a11y gate the moment
              it started running on PRs (#826). */}
          <FileField
            ref={fileRef}
            id={templates ? 'template-file' : 'document-file'}
            required
            aria-label={t.documents.fileField}
            chooseLabel={t.common.chooseFile}
            noneLabel={t.common.noFileChosen}
            fileName={fileName}
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? null)}
            className="max-w-full sm:max-w-xs"
          />
          {!templates && (
            <select aria-label={t.documents.typeField} value={type} onChange={(e) => setType(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-2 text-sm">
              {DOCUMENT_TYPES.map((ty) => <option key={ty} value={ty}>{typeLabel(ty)}</option>)}
            </select>
          )}
          {!templates && requirements.length > 0 && (
            <select aria-label={t.documents.requirement} value={requirementId} onChange={(e) => setRequirementId(e.target.value)} className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-2 text-sm text-gray-900 dark:text-gray-100">
              <option value="">{t.documents.noRequirement}</option>
              {requirements.map((requirement) => <option key={requirement.id} value={requirement.id}>{requirement.labels[locale] || requirement.labels.en || requirement.key}</option>)}
            </select>
          )}
          <div className="w-40"><Input aria-label={t.documents.titlePlaceholder} placeholder={t.documents.titlePlaceholder} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <Button type="submit" size="sm" loading={uploading}><Upload className="h-4 w-4 mr-1" />{t.documents.upload}</Button>
        </form></May>
      )}
    </Card>
    <ConfirmDialog
      open={pendingDelete !== null}
      message={pendingDelete ? t.documents.confirmDelete.replace('{title}', pendingDelete.title) : ''}
      cancelLabel={t.common.cancel}
      confirmLabel={t.common.delete}
      variant="danger"
      loading={deleting}
      onConfirm={confirmRemove}
      onCancel={() => setPendingDelete(null)}
    />
    </>
  );
}
