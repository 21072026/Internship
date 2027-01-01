'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Archive, ArchiveRestore, Ban, Briefcase, Download, GitMerge, KeyRound, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { useVerificationAct } from '@/components/admin/CompanyVerificationControl';
import { CompanyEntitlements } from '@/components/admin/CompanyEntitlements';
import { DeleteImpactLines, useDeleteImpact } from '@/components/DeleteImpact';
import { CompanyForm } from '@/components/forms/CompanyForm';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { useToast } from '@/components/ui/Toast';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { May } from '@/lib/adminTierClient';
import { ShownError } from '@/lib/apiFailure';
import { changedFields } from '@/lib/changedFields';
import { sendRequest } from '@/lib/sendRequest';
import { useVertical } from '@/lib/verticalClient';
import { verticalHasCapability } from '@/lib/verticals';

type CompanyDetail = NonNullable<React.ComponentProps<typeof CompanyForm>['defaultValues']> & { logoUrl?: string | null };

/**
 * The edit form of one company, over the page. It is filled from
 * GET /api/companies/[id], never from a list row: opening a company is the read
 * the access log records (#2433), and that route is where it is recorded.
 */
export function CompanyEditDialog({ companyId, onClose, onSaved }: {
  companyId: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const t = useT();
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);

  // A slower answer for another company must not fill this form.
  useEffect(() => {
    let current = true;
    setDetail(null);
    setFailed(false);
    fetch(`/api/companies/${companyId}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('detail'))))
      .then((data) => { if (current) setDetail(data.company); })
      // No fallback to what the page shows: that would be a company opened
      // without the read that records it.
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [companyId]);

  const save = async (data: Record<string, unknown>) => {
    // Only what was changed here: a colleague's edit of another field stays.
    const changes = changedFields(data, (detail ?? {}) as Record<string, unknown>);
    if (Object.keys(changes).length > 0) {
      const res = await sendRequest(`/api/companies/${companyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changes),
      });
      if (!res.ok) throw new ShownError(adminFailure(res, await res.json(), t, { fallback: t.companiesPage.updateFailed }));
      await onSaved();
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="company-form-title"
        tabIndex={-1}
        className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        <h2 id="company-form-title" className="text-xl font-bold text-gray-900 mb-6">{t.companiesPage.editCompany}</h2>
        {detail ? (
          <CompanyForm defaultValues={detail} onSubmit={save} onCancel={onClose} isEditing companyId={companyId} logoUrl={detail.logoUrl} />
        ) : failed ? (
          <div data-testid="company-edit-load-failed">
            <p className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{t.companiesPage.openFailed}</p>
            <Button type="button" variant="outline" onClick={onClose}>{t.common.cancel}</Button>
          </div>
        ) : (
          <p className="text-center py-8 text-gray-400" data-testid="company-edit-loading">{t.common.loading}</p>
        )}
      </div>
    </div>
  );
}

const MENU_LINK = 'flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 max-lg:min-h-11 dark:text-gray-300 dark:hover:bg-gray-800';

/** What can be done with a company: the same on its row in the list and on its own page (`onPage`). */
export function CompanyActions({ company, onPage = false, onEdit, onChanged, onDeleted, onAddLogin }: {
  company: { id: string; name: string; archivedAt?: string | Date | null; verificationStatus?: string };
  onPage?: boolean;
  /** The list opens the form itself: a row goes away while the list is read again. */
  onEdit?: () => void;
  /** After an edit, an archive step or a deletion. Left out, the page is read again. */
  onChanged?: () => void | Promise<void>;
  onDeleted?: () => void | Promise<void>;
  /** The list has the login form on it; elsewhere this is a link there. */
  onAddLogin?: () => void;
}) {
  const t = useT();
  const c = t.companiesPage;
  const router = useRouter();
  const write = useAdminWrite();
  const toast = useToast();
  const canProvisionLogins = verticalHasCapability(useVertical(), 'placements');
  const [editing, setEditing] = useState(false);
  const [entitling, setEntitling] = useState(false);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const archivingRef = useRef(false);
  const impact = useDeleteImpact();
  const edit = onEdit ?? (() => setEditing(true));
  const changed = onChanged ?? (() => router.refresh());
  const verification = useVerificationAct(company.id, changed);

  const archive = async (archived: boolean) => {
    if (archivingRef.current) return;
    archivingRef.current = true;
    try {
      const res = await write(`/api/companies/${company.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived }),
      });
      if (!res.ok) return;
      toast((archived ? c.archiving.archivedDone : c.archiving.restoredDone).replace('{name}', company.name), 'success', archived ? { label: t.common.undo, onClick: () => void archive(false) } : undefined);
      await changed();
    } finally {
      archivingRef.current = false;
    }
  };

  const closeDelete = () => {
    impact.drop();
    setAsking(false);
  };
  const remove = async () => {
    setDeleting(true);
    try {
      const res = await write(`/api/companies/${company.id}`, { method: 'DELETE' });
      closeDelete();
      if (!res.ok) return;
      if (onDeleted) await onDeleted();
      else router.push('/admin/companies');
    } finally {
      setDeleting(false);
    }
  };

  const loginLabel = (
    <>
      <KeyRound className="h-4 w-4" aria-hidden />
      {c.addLogin}
    </>
  );

  return (
    <May permission="company.write">
      <div className={onPage ? 'relative flex flex-wrap items-center gap-2 max-sm:w-full print:hidden' : 'flex shrink-0 items-center'}>
        {onPage ? (
          <Button variant="outline" size="sm" onClick={edit} data-testid={`edit-company-${company.id}`}>
            <Pencil className="h-4 w-4" aria-hidden />
            {c.editCompany}
          </Button>
        ) : (
          <button
            onClick={edit}
            data-testid={`edit-company-${company.id}`}
            title={c.editCompany}
            aria-label={`${c.editCompany}: ${company.name}`}
            className="inline-flex h-9 w-9 max-lg:h-11 max-lg:w-11 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          >
            <Pencil className="h-4 w-4" aria-hidden />
          </button>
        )}
        <MoreMenu inline={!onPage} showLabel={onPage} label={onPage ? c.moreActions : `${c.moreActions}: ${company.name}`} testId={`company-actions-${company.id}`}>
          <Button variant="ghost" size="sm" onClick={() => setEntitling(true)}>
            <Sparkles className="h-4 w-4" aria-hidden />
            {t.entitlements.title}
          </Button>
          {canProvisionLogins && !company.archivedAt && (
            <Link href={`/admin/requisitions?new=role&companyId=${company.id}`} className={MENU_LINK} data-testid={`add-company-role-${company.id}`}>
              <Briefcase className="h-4 w-4" aria-hidden />
              {t.commandPalette.actions.addRole}
            </Link>
          )}
          {canProvisionLogins && !company.archivedAt && (onAddLogin ? (
            <Button variant="ghost" size="sm" onClick={onAddLogin} data-testid={`add-company-login-${company.id}`}>{loginLabel}</Button>
          ) : (
            <Link href={`/admin/companies?new=login&companyId=${company.id}`} className={MENU_LINK} data-testid={`add-company-login-${company.id}`}>{loginLabel}</Link>
          ))}
          {/* One company, one JSON file (#2435). A plain link: the route answers
              with Content-Disposition, so the browser saves it. */}
          <a href={`/api/companies/${company.id}/export`} download data-testid={`export-company-${company.id}`} className={MENU_LINK}>
            <Download className="h-4 w-4" aria-hidden />
            {c.exportJson}
          </a>
          <Link href={`/admin/duplicates?tab=companies&with=${company.id}`} data-testid={`merge-company-${company.id}`} className={MENU_LINK}>
            <GitMerge className="h-4 w-4" aria-hidden />
            {c.mergeWith}
          </Link>
          <Button variant="ghost" size="sm" onClick={() => void archive(!company.archivedAt)} data-testid={`archive-company-${company.id}`}>
            {company.archivedAt ? <ArchiveRestore className="h-4 w-4" aria-hidden /> : <Archive className="h-4 w-4" aria-hidden />}
            {company.archivedAt ? c.archiving.restoreIt : c.archiving.archiveIt}
          </Button>
          {canProvisionLogins && company.verificationStatus === 'VERIFIED' && (
            <Button
              variant="ghost"
              size="sm"
              disabled={verification.busy}
              onClick={() => void verification.act('suspend').then((failed) => { if (failed) toast(failed, 'error'); })}
              data-testid={`company-verification-suspend-${company.id}`}
            >
              <Ban className="h-4 w-4" aria-hidden />
              {c.verification.suspendIt}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="text-red-600 dark:text-red-400"
            onClick={() => { setAsking(true); void impact.ask(`/api/companies/${company.id}/delete-impact`); }}
            data-testid={`delete-company-${company.id}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {c.deleteDialog.title}
          </Button>
        </MoreMenu>
      </div>
      {editing && <CompanyEditDialog companyId={company.id} onClose={() => setEditing(false)} onSaved={changed} />}
      {entitling && <CompanyEntitlements companyId={company.id} companyName={company.name} onClose={() => setEntitling(false)} />}
      {/* What goes with the company and what stays behind, counted first (#2441). */}
      <ConfirmDialog
        open={asking}
        title={c.deleteDialog.title}
        variant="danger"
        loading={deleting}
        confirmLabel={c.deleteDialog.confirm}
        cancelLabel={t.common.cancel}
        onConfirm={remove}
        onCancel={closeDelete}
        message={
          asking ? (
            <>
              <p>{c.deleteDialog.intro.replace('{name}', company.name)}</p>
              <DeleteImpactLines impact={impact} testId="company-delete" />
            </>
          ) : ''
        }
      />
    </May>
  );
}
