'use client';

import { StillMissing } from '@/components/ui/StillMissing';
import { fieldKeys } from '@/components/ui/fieldKeys';
import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { useConfirmSimilarCompanies } from '@/components/admin/SimilarCompanies';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useT } from '@/i18n/client';
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';
import { TEXT_LIMITS } from '@/lib/textLimits';

export interface ConvertibleInquiry {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
}

/**
 * "Convert to account" (#1863) — the prefilled, editable form behind the button
 * on an enquiry row.
 *
 * Two things it must not do, both of which the API guarantees and this UI has to
 * keep faithful:
 *
 *   - It never shows a credential. The invitee sets their own password from a
 *     link that only ever exists in their mailbox, so there is nothing here to
 *     copy and nothing to leak on a screen share.
 *   - It never claims the account is reachable when the invitation did not go
 *     out. `emailSent: false` gets its own message telling the admin to resend,
 *     because "created" on its own is how somebody ends up waiting for a mail
 *     that was never sent (#987/#1431).
 */
export function ConvertInquiryModal({
  inquiry,
  onClose,
  onConverted,
}: {
  inquiry: ConvertibleInquiry;
  onClose: () => void;
  /** Called after a successful conversion so the list can pick up the new state. */
  onConverted: () => void;
}) {
  const t = useT();
  const c = t.companyInquiriesAdmin.convert;
  const [companyName, setCompanyName] = useState(inquiry.companyName);
  const [contactFullName, setContactFullName] = useState(inquiry.contactName);
  const [email, setEmail] = useState(inquiry.email);
  const [industry, setIndustry] = useState('');
  const [size, setSize] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [success, setSuccess] = useState('');
  // The account the conversion created: the success link opens it directly
  // (#2560), the same target the enquiries list links a converted row to.
  const [createdCompanyId, setCreatedCompanyId] = useState<string | null>(null);
  // Companies on file the enquiry may belong to: offered instead of a second one.
  const [onFile, setOnFile] = useState<{ id: string; name: string }[]>([]);
  const confirmSimilar = useConfirmSimilarCompanies();
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);

  const fill = (template: string, values: Record<string, string>) =>
    Object.entries(values).reduce((out, [key, value]) => out.split(`{${key}}`).join(value), template);

  const submit = async () => {
    // Belt and braces against the double-click: the button is disabled while the
    // request is in flight, and the server refuses a second conversion anyway.
    if (busy) return;
    setBusy(true);
    setError('');
    setOnFile([]);
    try {
      const post = (confirmDuplicate: boolean) => fetch(`/api/admin/company-inquiries/${inquiry.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmDuplicate,
          companyName,
          contactFullName,
          email,
          ...(industry.trim() ? { industry } : {}),
          ...(size.trim() ? { size } : {}),
        }),
      });
      let res = await post(false);
      let data = await res.json().catch(() => ({}));
      const anyway = await confirmSimilar(data);
      if (anyway === false) {
        setOnFile((data.possibleDuplicates ?? []).map((d: { id: string; name: string }) => ({ id: d.id, name: d.name })));
        return;
      }
      if (anyway) {
        res = await post(true);
        data = await res.json().catch(() => ({}));
      }

      if (res.ok) {
        setSuccess(
          data.emailSent === false
            ? fill(c.successNoEmail, { company: data.companyName ?? companyName, email: data.email ?? email })
            : fill(c.success, { company: data.companyName ?? companyName, email: data.email ?? email })
        );
        setCreatedCompanyId(typeof data.companyId === 'string' ? data.companyId : null);
        onConverted();
        return;
      }
      // The plan's company band (#1752).
      const wall = parseGateBody(data);
      if (wall) {
        setGate(wall);
        return;
      }
      if (data.error === 'already_converted') {
        setError(
          data.companyName
            ? fill(c.alreadyConverted, { company: data.companyName })
            : c.alreadyConvertedUnnamed
        );
        // The row is stale — it is offering an action the enquiry no longer has.
        onConverted();
        return;
      }
      if (typeof data.companyId === 'string' && data.companyName) setOnFile([{ id: data.companyId, name: data.companyName }]);
      if (data.error === 'invitation_pending') {
        // Nobody has registered yet, so this is not "taken" — it is "already in
        // flight", and the action is to wait or revoke, not to convert again.
        setError(
          data.companyName
            ? fill(c.invitationPending, { email, company: data.companyName })
            : fill(c.invitationPendingUnnamed, { email })
        );
        return;
      }
      if (data.error === 'email_taken') {
        setError(
          data.companyName
            ? fill(c.emailTaken, { email, company: data.companyName })
            : fill(c.emailTakenNoCompany, { email })
        );
        return;
      }
      setError(c.failed);
    } catch {
      setError(c.failed);
    } finally {
      setBusy(false);
    }
  };

  const attach = async (companyId: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/company-inquiries/${inquiry.id}/attach`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSuccess(fill(c.attached, { company: data.companyName }));
        setCreatedCompanyId(data.companyId);
        onConverted();
        return;
      }
      setError(data.code === 'already_converted' ? c.alreadyConvertedUnnamed : c.failed);
      if (data.code === 'already_converted') onConverted();
    } catch {
      setError(c.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="convert-inquiry-title"
        tabIndex={-1}
        data-testid="convert-inquiry-dialog"
        onKeyDown={fieldKeys}
        className="bg-white dark:bg-gray-900 rounded-2xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto"
      >
        <h2 id="convert-inquiry-title" className="text-xl font-bold text-gray-900 dark:text-gray-100">
          {c.title}
        </h2>

        {success ? (
          <div className="mt-4 space-y-4">
            <p
              data-testid="convert-inquiry-success"
              className="bg-green-50 text-green-800 rounded-lg p-3 text-sm"
            >
              {success}
            </p>
            <div className="flex justify-end gap-2">
              <Link
                href={createdCompanyId ? `/admin/companies/${createdCompanyId}` : '/admin/companies'}
                data-testid="convert-inquiry-open-company"
                className="inline-flex items-center text-sm text-blue-600 hover:underline px-3 py-2"
              >
                {c.openCompany}
              </Link>
              <Button type="button" onClick={onClose} data-testid="convert-inquiry-done">
                {c.done}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <p className="text-sm text-gray-500 mt-1">{c.intro}</p>
            <div className="mt-4 space-y-3">
              <Input
                label={c.companyName}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                data-testid="convert-company-name"
                required
              />
              <Input
                label={c.contactFullName}
                maxLength={TEXT_LIMITS.invitationLabel}
                value={contactFullName}
                onChange={(e) => setContactFullName(e.target.value)}
                data-testid="convert-contact-name"
                required
              />
              <EmailInput
                label={c.email}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                data-testid="convert-email"
                required
              />
              <Input
                label={`${c.industry} (${c.optional})`}
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                data-testid="convert-industry"
              />
              <Input
                label={`${c.size} (${c.optional})`}
                value={size}
                onChange={(e) => setSize(e.target.value)}
                data-testid="convert-size"
              />
            </div>

            {gate && <UpgradePrompt gate={gate} viewer="admin" className="mb-3" />}
            {error && (
              <p role="alert" data-testid="convert-inquiry-error" className="mt-4 bg-red-50 text-red-700 rounded-lg p-3 text-sm">
                {error}
              </p>
            )}

            {onFile.length > 0 && (
              <div className="mt-4 space-y-2 text-sm" data-testid="convert-inquiry-on-file">
                <p className="text-gray-700 dark:text-gray-300">{c.attachInstead}</p>
                <div className="flex flex-wrap gap-2">
                  {onFile.map((company) => (
                    <Button key={company.id} type="button" size="sm" variant="outline" disabled={busy} onClick={() => void attach(company.id)} aria-label={`${c.attach}: ${company.name}`} data-testid={`convert-attach-${company.id}`}>
                      {company.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <StillMissing className="mt-4 text-right" of={[[c.companyName, !companyName.trim()], [c.contactFullName, !contactFullName.trim()], [c.email, !email.trim()]]} />
            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
                {c.cancel}
              </Button>
              <Button
                type="button"
                data-enter
                onClick={submit}
                loading={busy}
                disabled={busy || !companyName.trim() || !contactFullName.trim() || !email.trim()}
                data-testid="convert-inquiry-submit"
              >
                {busy ? c.submitting : c.submit}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
