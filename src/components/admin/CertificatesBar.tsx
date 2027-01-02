'use client';

import { STICKY_BAR } from '@/components/ui/stickyBar';
import { useState, type ReactNode } from 'react';
import { useLocale, useT } from '@/i18n/client';
import { locales, localeNames, type Locale } from '@/i18n/config';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { interpolate } from '@/lib/interpolate';
import { useSave } from '@/lib/useSave';
import { CERTIFICATES_PER_CALL } from '@/lib/certificateTemplates';

const FIELD = 'min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm';

/** Over the completed pairs without a certificate: one for each pair ticked, with its own names and dates. */
export function CertificatesBar({ ids, selected, onSelect, onDone, rest }: { ids: string[]; selected: string[]; onSelect: (ids: string[]) => void; onDone: () => void; rest?: ReactNode }) {
  const t = useT();
  const c = t.certificate;
  const b = t.certificatesBulk;
  const save = useSave();
  const toast = useToast();
  const confirm = useConfirm();
  const ui = useLocale();
  const [locale, setLocale] = useState<Locale>(ui);
  const [signatureName, setSignatureName] = useState('');
  const [signatureTitle, setSignatureTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const allSelected = ids.length > 0 && ids.every((id) => selected.includes(id));

  const issue = async () => {
    if (!(await confirm({ message: interpolate(b.confirm, { n: selected.length, language: localeNames[locale] }), confirmLabel: b.apply }))) return;
    setBusy(true);
    const sum = { issued: 0, already: 0, noDates: 0, skipped: 0 };
    let stopped = false;
    for (let i = 0; i < selected.length && !stopped; i += CERTIFICATES_PER_CALL) {
      const res = await save('/api/admin/mentorship/certificates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: selected.slice(i, i + CERTIFICATES_PER_CALL), locale, signatureName, signatureTitle }),
      });
      if (!res.ok) { stopped = true; break; }
      const got = (await res.json()) as typeof sum;
      for (const k of Object.keys(sum) as (keyof typeof sum)[]) sum[k] += got[k];
    }
    setBusy(false);
    const said = [
      sum.issued > 0 ? interpolate(b.issued, { n: sum.issued }) : '',
      sum.already > 0 ? interpolate(b.already, { n: sum.already }) : '',
      sum.noDates > 0 ? interpolate(b.noDates, { n: sum.noDates }) : '',
      sum.skipped > 0 ? interpolate(b.skipped, { n: sum.skipped }) : '',
    ].filter(Boolean);
    if (said.length) toast(said.join(' · '), sum.issued > 0 && sum.noDates + sum.skipped === 0 ? 'success' : 'error');
    // What was not reached stays ticked when a call failed; a second run skips who has one.
    if (!stopped) onSelect([]);
    onDone();
  };

  return (
    <div className={`mb-4 flex flex-wrap items-center gap-3 text-sm ${selected.length > 0 ? STICKY_BAR : ''}`} data-testid="certificates-bar">
      <label className="flex min-h-11 items-center gap-2 text-gray-600 dark:text-gray-300">
        <input type="checkbox" checked={allSelected} onChange={() => onSelect(allSelected ? [] : ids)} data-testid="certificates-select-all" />
        {t.relationSchedule.bulk.selectAll}
      </label>
      {rest}
      {selected.length > 0 && (
        <>
          <span className="text-gray-600 dark:text-gray-300">{t.relationSchedule.bulk.selected.replace('{n}', String(selected.length))}</span>
          <select aria-label={b.language} value={locale} onChange={(e) => setLocale(locales.find((l) => l === e.target.value) ?? ui)} className={FIELD} data-testid="certificates-locale">
            {locales.map((l) => <option key={l} value={l}>{localeNames[l]}</option>)}
          </select>
          <input aria-label={c.signatureName} placeholder={b.signedByMentor} maxLength={120} value={signatureName} onChange={(e) => setSignatureName(e.target.value)} className={`${FIELD} w-56`} data-testid="certificates-signature" />
          <input aria-label={c.signatureTitle} placeholder={c.signatureTitle} maxLength={120} value={signatureTitle} onChange={(e) => setSignatureTitle(e.target.value)} className={`${FIELD} w-44`} />
          <Button size="sm" loading={busy} onClick={() => void issue()} data-testid="certificates-apply">{b.apply}</Button>
          <p className="w-full text-xs text-gray-500 dark:text-gray-400">{b.hint}</p>
        </>
      )}
    </div>
  );
}
