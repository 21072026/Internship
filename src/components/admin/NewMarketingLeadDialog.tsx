'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useResolvedStages } from '@/lib/pipelineStagesClient';
import { onPathKeys, startStageKey } from '@/lib/pipeline';
import { resolveNewLeadNames } from '@/lib/newLeadNameRule';
import { OptionsError } from '@/components/ui/OptionsError';
import { Select } from '@/components/ui/Select';
import { useStaffOptions } from '@/lib/useOptions';
import { adminFailure } from '@/lib/adminFailure';

// "New lead / account" for a MARKETING org (#2562). The dialog only collects
// the fields; everything that decides what they MEAN — the match key, the
// stand-in lead address, the one-active-owner rule — happens on the server, in
// the marketing import's own writer (POST /api/admin/marketing-accounts).
//
// The same dialog is the sales rep's "New lead" on /sales (#2958), with
// `surface="sales"`: it posts to POST /api/sales/leads (owner = the rep, always)
// and links into the rep's own pages. That route returns ids only for records
// on the rep's own book, so a duplicate on a colleague's book is reported
// without a link.

export type LeadDialogSurface = 'admin' | 'sales';

type Outcome =
  | { kind: 'created'; leadHref: string | null }
  | { kind: 'exists'; companyId: string | null; canAddLead?: boolean; leadHref: string | null; ownerName?: string | null }
  | { kind: 'contact_in_funnel'; leadHref: string | null; ownerName?: string | null }
  | { kind: 'message'; text: string };

const SURFACE = {
  admin: { endpoint: '/api/admin/marketing-accounts', board: '/admin/board' },
  sales: { endpoint: '/api/sales/leads', board: '/sales/board' },
} as const;

const EMPTY = {
  name: '',
  country: '',
  vatId: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  source: '',
};

export function NewMarketingLeadDialog({
  onClose,
  onCreated,
  onOpenAccount,
  surface = 'admin',
}: {
  onClose: () => void;
  /** Refresh the account list behind the dialog. */
  onCreated: () => void | Promise<void>;
  /** Open an existing account's edit dialog on the page (admin surface). */
  onOpenAccount?: (companyId: string) => void;
  /** Which door: the admin form, or the sales rep's own (#2958). */
  surface?: LeadDialogSurface;
}) {
  const t = useT();
  const nl = t.companiesPage.newLead;
  const sl = t.sales.newLead;
  const isSales = surface === 'sales';
  const { endpoint, board } = SURFACE[surface];
  // Admin links take the lead person's id; the rep's pages take the record's.
  const adminLeadHref = (leadId: unknown) => (typeof leadId === 'string' && leadId ? `/admin/candidates/${leadId}` : null);
  const salesLeadHref = (relationId: unknown) => (typeof relationId === 'string' && relationId ? `/sales/leads/${relationId}` : null);
  const stages = useResolvedStages();
  const onPath = useMemo(() => {
    const keys = new Set(onPathKeys(stages));
    return [...stages].filter((s) => keys.has(s.key)).sort((a, b) => a.order - b.order);
  }, [stages]);
  const [fields, setFields] = useState(EMPTY);
  const [stage, setStage] = useState('');
  // Left at '' the server names the owner: the org's default one, else whoever types it in.
  const [ownerId, setOwnerId] = useState('');
  const owners = useStaffOptions(!isSales);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  // The field rules (#3821) speak under their fields, not in the banner, from
  // the first submit on — and they follow the typing, so a fixed field clears
  // its own message.
  const [attempted, setAttempted] = useState(false);
  const dialogRef = useModalFocus<HTMLDivElement>(true, onClose);

  const chosenStage = stage || startStageKey(stages);
  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setFields((f) => ({ ...f, [key]: e.target.value }));
    // Another company typed in: "this account already exists" no longer speaks about it.
    if (key === 'name' || key === 'country' || key === 'vatId') setOutcome((o) => (o?.kind === 'exists' ? null : o));
  };

  // A company name OR a contact name (#3821) — the routes ask the same rule.
  const nameMissing = !resolveNewLeadNames(fields).ok;
  // The rep's door takes an e-mail OR a phone (#3647) — the server says the
  // same; asking here saves a round trip. The admin form keeps its required
  // address (its field is `required`).
  const contactMissing = isSales && !fields.contactEmail.trim() && !fields.contactPhone.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send();
  };

  /** `companyId`: a further lead at that existing account (#4273), asked for from the "already exists" notice. */
  const send = async (companyId?: string) => {
    setAttempted(true);
    if (nameMissing || contactMissing) {
      setOutcome(null);
      return;
    }
    setBusy(true);
    setOutcome(null);
    try {
      // Blank optional fields are left out, so the import reads them as
      // "the form said nothing" rather than as an empty value.
      const body: Record<string, string> = { stage: chosenStage, ...(companyId ? { companyId } : {}), ...(ownerId ? { ownerId } : {}) };
      for (const [key, value] of Object.entries(fields)) {
        if (value.trim()) body[key] = value.trim();
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 201) {
        setOutcome({ kind: 'created', leadHref: isSales ? salesLeadHref(data.relationId) : adminLeadHref(data.leadId) });
        setFields(EMPTY);
        setAttempted(false);
        await onCreated();
      } else if (data.code === 'account_exists') {
        setOutcome({
          kind: 'exists',
          companyId: typeof data.companyId === 'string' ? data.companyId : null,
          canAddLead: data.canAddLead === true,
          leadHref: isSales ? null : adminLeadHref(data.leadId),
          ownerName: typeof data.ownerName === 'string' ? data.ownerName : null,
        });
      } else if (data.code === 'contact_in_funnel') {
        setOutcome({
          kind: 'contact_in_funnel',
          leadHref: isSales ? salesLeadHref(data.relationId) : adminLeadHref(data.leadId),
          ownerName: typeof data.ownerName === 'string' ? data.ownerName : null,
        });
      } else if (data.code === 'name_required') {
        setOutcome({ kind: 'message', text: nl.nameRequired });
      } else if (data.code === 'contact_required') {
        setOutcome({ kind: 'message', text: sl.contactRequired });
      } else if (data.code === 'phone_invalid') {
        setOutcome({ kind: 'message', text: sl.phoneInvalid });
      } else if (data.code === 'contact_is_user') {
        setOutcome({ kind: 'message', text: nl.contactIsUser });
      } else if (data.code === 'already_mentored') {
        setOutcome({ kind: 'message', text: isSales ? sl.alreadyMentored : nl.alreadyMentored });
      } else if (data.code === 'account_ambiguous') {
        setOutcome({ kind: 'message', text: nl.ambiguous });
      } else {
        setOutcome({ kind: 'message', text: adminFailure(res, data, t, { fallback: nl.failed }) });
      }
    } catch {
      setOutcome({ kind: 'message', text: nl.failed });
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
        aria-labelledby="new-lead-title"
        tabIndex={-1}
        data-testid="new-lead-dialog"
        className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto"
      >
        <h2 id="new-lead-title" className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">
          {isSales ? sl.title : nl.title}
        </h2>
        <p className="text-sm text-gray-500 mb-5">{nl.hint}</p>
        {isSales && (
          <p className="text-sm text-gray-500 -mt-3 mb-5" data-testid="new-lead-owner-hint">
            {sl.ownerHint}
          </p>
        )}

        {outcome?.kind === 'created' && (
          <div
            data-testid="new-lead-created"
            className="mb-4 p-3 rounded-lg border border-green-200 bg-green-50 text-green-800 text-sm flex flex-wrap items-center gap-3"
          >
            <span>{nl.created}</span>
            {outcome.leadHref && (
              <Link href={outcome.leadHref} className="underline font-medium" data-testid="new-lead-open-lead">
                {nl.openLead}
              </Link>
            )}
            <Link href={board} className="underline font-medium">
              {nl.openBoard}
            </Link>
          </div>
        )}
        {outcome?.kind === 'exists' && (
          <div
            data-testid="new-lead-exists"
            className="mb-4 p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-sm flex flex-wrap items-center gap-3"
          >
            <span>
              {isSales && !outcome.companyId
                ? outcome.ownerName
                  ? sl.existsOwner.replace('{owner}', outcome.ownerName)
                  : sl.existsElsewhere
                : nl.exists}
            </span>
            {outcome.companyId && !isSales && onOpenAccount && (
              <button
                type="button"
                className="underline font-medium"
                data-testid="new-lead-open-account"
                onClick={() => onOpenAccount(outcome.companyId!)}
              >
                {nl.openAccount}
              </button>
            )}
            {outcome.companyId && isSales && (
              <Link href={`/sales/accounts/${outcome.companyId}`} className="underline font-medium" data-testid="new-lead-open-account">
                {nl.openAccount}
              </Link>
            )}
            {outcome.leadHref && (
              <Link href={outcome.leadHref} className="underline font-medium">
                {nl.openLead}
              </Link>
            )}
            {outcome.companyId && outcome.canAddLead && (
              <button
                type="button"
                className="underline font-medium disabled:opacity-60"
                data-testid="new-lead-add-to-account"
                disabled={busy}
                onClick={() => void send(outcome.companyId!)}
              >
                {nl.addToAccount}
              </button>
            )}
          </div>
        )}
        {outcome?.kind === 'contact_in_funnel' && (
          <div
            data-testid="new-lead-contact-in-funnel"
            className="mb-4 p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 text-sm flex flex-wrap items-center gap-3"
          >
            <span>
              {isSales && !outcome.leadHref
                ? outcome.ownerName
                  ? sl.contactInFunnelOwner.replace('{owner}', outcome.ownerName)
                  : sl.contactInFunnelElsewhere
                : nl.contactInFunnel}
            </span>
            {outcome.leadHref && (
              <Link href={outcome.leadHref} className="underline font-medium">
                {nl.openLead}
              </Link>
            )}
          </div>
        )}
        {outcome?.kind === 'message' && (
          <div
            data-testid="new-lead-error"
            role="alert"
            className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-red-700 text-sm"
          >
            {outcome.text}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4" data-testid="new-lead-form">
          <Input
            id="new-lead-name"
            label={nl.name}
            hint={nl.nameHint}
            error={attempted && nameMissing ? nl.nameRequired : undefined}
            aria-invalid={attempted && nameMissing ? true : undefined}
            value={fields.name}
            onChange={set('name')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              id="new-lead-country"
              label={nl.country}
              maxLength={2}
              value={fields.country}
              onChange={set('country')}
            />
            <Input id="new-lead-vat" label={nl.vatId} value={fields.vatId} onChange={set('vatId')} />
            <Input
              id="new-lead-contact-name"
              label={nl.contactName}
              aria-invalid={attempted && nameMissing ? true : undefined}
              value={fields.contactName}
              onChange={set('contactName')}
            />
            <EmailInput
              id="new-lead-contact-email"
              label={nl.contactEmail}
              hint={isSales ? sl.contactHint : nl.contactEmailHint}
              error={attempted && contactMissing ? sl.contactRequired : undefined}
              aria-invalid={attempted && contactMissing ? true : undefined}
              required={!isSales}
              value={fields.contactEmail}
              onChange={set('contactEmail')}
            />
            <Input
              id="new-lead-contact-phone"
              type="tel"
              label={nl.contactPhone}
              aria-invalid={attempted && contactMissing ? true : undefined}
              value={fields.contactPhone}
              onChange={set('contactPhone')}
            />
            <Input
              id="new-lead-source"
              label={nl.source}
              placeholder={nl.sourcePlaceholder}
              value={fields.source}
              onChange={set('source')}
            />
          </div>
          <div>
            <label htmlFor="new-lead-stage" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {nl.stage}
            </label>
            <select
              id="new-lead-stage"
              data-testid="new-lead-stage"
              value={chosenStage}
              onChange={(e) => setStage(e.target.value)}
              className="block min-h-11 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            >
              {onPath.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
          {!isSales && (
            <div>
              <Select
                id="new-lead-owner"
                data-testid="new-lead-owner"
                label={nl.owner}
                options={[{ value: '', label: nl.ownerDefault }, ...owners.items.map((o) => ({ value: o.id, label: o.fullName }))]}
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
              />
              <OptionsError of={[owners]} />
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {/* The lead is saved by then: "Cancel" would read as taking it back. */}
              {outcome?.kind === 'created' ? t.common.closeDialog : t.common.cancel}
            </Button>
            <Button type="submit" loading={busy} data-testid="new-lead-submit">
              {nl.submit}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
