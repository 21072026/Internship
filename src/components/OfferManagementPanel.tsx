'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { PageLoading } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { OfferWizardModal, type OfferDraftFields } from '@/components/OfferWizardModal';
import { Plus, History, ChevronDown, ChevronUp, ArrowRight, FileText } from 'lucide-react';
import { useT, useLocale } from '@/i18n/client';
import { useToast } from '@/components/ui/Toast';
import { formatDate } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { DEFAULT_HIRED_STAGE_KEY } from '@/lib/offers';
import type { ResolvedStage } from '@/lib/pipeline';
import type { CompensationFields } from '@/lib/compensation';
import { CompensationSummary } from '@/components/CompensationSummary';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { apiFailure } from '@/lib/apiFailure';
import { May, useMay } from '@/lib/adminTierClient';
import { recordChanged } from '@/lib/recordChange';

interface Offer extends Partial<CompensationFields> {
  id: string;
  status: string;
  position: string;
  startDate: string | null;
  expiresAt: string | null;
  sentAt: string | null;
  decidedAt: string | null;
  declineReasonCode: string | null;
  declineNote: string | null;
  compensationNote?: string | null;
  requisitionId: string | null;
  requisitionTitle: string | null;
  company: { id: string; name: string } | null;
  createdAt: string;
}

interface HistoryEntry {
  id: string;
  action: string;
  detail: string | null;
  actorId: string;
  createdAt: string;
}

const STATUS_VARIANT: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'info' | 'purple'> = {
  DRAFT: 'default',
  SENT: 'info',
  ACCEPTED: 'success',
  DECLINED: 'danger',
  EXPIRED: 'default',
  WITHDRAWN: 'default',
};

interface OfferManagementPanelProps {
  relationId: string;
  menteeName: string;
  companyName?: string | null;
  companyId: string | null;
  pipelineStatus: string;
  stages: ResolvedStage[];
  onMoveToStage: (stageKey: string) => void | Promise<void>;
}

// Admin-facing offer management, embedded in the candidate detail page's
// Mentorship card (#809): create (3-step wizard), send, withdraw, and a
// per-offer history timeline. Only surfaces the "move to hired stage"
// suggestion when the org's resolved pipeline actually has that stage —
// custom pipelines that dropped/renamed it simply never see it.
export function OfferManagementPanel({
  relationId,
  menteeName,
  companyName,
  companyId,
  pipelineStatus,
  stages,
  onMoveToStage,
}: OfferManagementPanelProps) {
  const t = useT();
  const mayMove = useMay('relation.write');
  const locale = useLocale();
  const toast = useToast();
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editing, setEditing] = useState<OfferDraftFields | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: 'send' | 'withdraw' | 'discard' } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [historyOpenId, setHistoryOpenId] = useState<string | null>(null);
  const [historyById, setHistoryById] = useState<Record<string, HistoryEntry[]>>({});
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  const [movingStage, setMovingStage] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<{ offers?: Offer[] }>(`/api/offers?relationId=${relationId}`);
    if (got.state === 'ok') setOffers(got.data.offers ?? []);
    setLoadFailed(got.state === 'failed');
    setLoading(false);
  }, [relationId]);

  useEffect(() => {
    load();
  }, [load]);

  const [historyFailed, setHistoryFailed] = useState('');
  const loadHistory = async (id: string) => {
    setHistoryFailed('');
    const got = await loadJson<{ offer: { history?: HistoryEntry[] } }>(`/api/offers/${id}`);
    if (got.state === 'ok') setHistoryById((m) => ({ ...m, [id]: got.data.offer.history ?? [] }));
    else setHistoryFailed(id);
  };

  const toggleHistory = async (id: string) => {
    if (historyOpenId === id) {
      setHistoryOpenId(null);
      return;
    }
    setHistoryOpenId(id);
    if (!historyById[id]) await loadHistory(id);
  };

  const runAction = async (id: string, action: 'send' | 'withdraw' | 'discard') => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/offers/${id}`, action === 'discard' ? { method: 'DELETE' } : {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        toast(apiFailure(res, await res.json().catch(() => null), t, { codes: { offer_expiry_past: t.offers.expiryPast }, fallback: t.offers.saveError }), 'error');
        return;
      }
      await load();
      recordChanged();
      toast(action === 'discard' ? t.offers.discarded : t.offers.saved);
    } catch {
      toast(t.offers.saveError, 'error');
    } finally {
      setBusyId(null);
      setConfirm(null);
    }
  };

  // `again`: an offer that was declined, expired or withdrawn stays as it is; a
  // new draft starts from its terms, without the old decide-by date.
  const openWizard = (o: Offer, again = false) => {
    setEditing({
      id: again ? undefined : o.id,
      position: o.position,
      requisitionId: o.requisitionId ?? '',
      requisitionTitle: o.requisitionTitle,
      startDate: o.startDate ? o.startDate.slice(0, 10) : '',
      compensationNote: o.compensationNote ?? '',
      expiresAt: !again && o.expiresAt ? o.expiresAt.slice(0, 10) : '',
      // Minor units back to the typed form: 250000 → "2500.00" (the parser
      // accepts either separator, so the edit round-trips exactly).
      currency: o.currency ?? '',
      baseAmount: o.baseAmountMinor != null ? (o.baseAmountMinor / 100).toFixed(2) : '',
      basePeriod: o.basePeriod ?? '',
      hoursPerWeek: o.hoursPerWeek != null ? String(o.hoursPerWeek) : '',
      contractType: o.contractType ?? '',
      signingBonus: o.signingBonusMinor != null ? (o.signingBonusMinor / 100).toFixed(2) : '',
      otherBonus: o.otherBonusMinor != null ? (o.otherBonusMinor / 100).toFixed(2) : '',
      equityNote: o.equityNote ?? '',
    });
    setWizardOpen(true);
  };

  const hiredStage = stages.find((s) => s.key === DEFAULT_HIRED_STAGE_KEY);
  const showSuggestion =
    !suggestionDismissed &&
    !!hiredStage &&
    pipelineStatus !== DEFAULT_HIRED_STAGE_KEY &&
    offers.some((o) => o.status === 'ACCEPTED');

  const moveStage = async () => {
    if (!hiredStage) return;
    setMovingStage(true);
    try {
      await onMoveToStage(hiredStage.key);
      setSuggestionDismissed(true);
    } finally {
      setMovingStage(false);
    }
  };

  return (
    <Card data-testid="offer-management-panel">
      <CardHeader className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <CardTitle>{t.offers.title}</CardTitle>
        <May permission="company.write"><Button
          size="sm"
          data-testid="offer-create-button"
          onClick={() => {
            setEditing(null);
            setWizardOpen(true);
          }}
        >
          <Plus className="h-4 w-4 mr-1" />
          {t.offers.create}
        </Button></May>
      </CardHeader>

      {showSuggestion && hiredStage && mayMove && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-green-200 bg-green-50 dark:bg-green-900/20 dark:border-green-800 p-3">
          <p className="text-sm text-green-800 dark:text-green-200">
            {t.offers.suggestStage.replace('{stage}', hiredStage.label)}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button size="sm" loading={movingStage} onClick={moveStage} data-testid="offer-move-stage-button">
              <ArrowRight className="h-4 w-4 mr-1" />
              {t.offers.suggestStageMove}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSuggestionDismissed(true)}>
              {t.offers.suggestStageDismiss}
            </Button>
          </div>
        </div>
      )}

      {loadFailed && <LoadErrorLine onRetry={() => void load()} testId="offers-load-error" />}
      {loading ? (
        <PageLoading label={t.common.loading} rows={3} />
      ) : offers.length === 0 ? (
        !loadFailed && <p className="text-sm text-gray-400 py-4 text-center">{t.offers.none}</p>
      ) : (
        <div className="space-y-3">
          {offers.map((o) => (
            <div key={o.id} data-testid={`offer-row-${o.id}`} className="rounded-lg border border-gray-100 dark:border-gray-700 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-medium text-gray-900 dark:text-gray-100">{o.position}</p>
                    <Badge variant={STATUS_VARIANT[o.status] ?? 'default'} data-testid={`offer-status-${o.id}`}>
                      {(t.offers.status as Record<string, string>)[o.status] ?? o.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {o.startDate && `${t.offers.wizard.startDate}: ${formatDate(o.startDate, locale)} · `}
                    {o.expiresAt && `${t.offers.wizard.expiresAt}: ${formatDate(o.expiresAt, locale)}`}
                  </p>
                  <div className="mt-1">
                    <CompensationSummary offer={o} testId={`offer-compensation-${o.id}`} />
                  </div>
                  {o.requisitionTitle && (
                    <p className="text-xs text-gray-500 mt-1" data-testid={`offer-requisition-title-${o.id}`}>
                      {t.offers.wizard.requisitionId}: {o.requisitionTitle}
                    </p>
                  )}
                  {o.status === 'DECLINED' && o.declineReasonCode && (
                    <p className="text-xs text-red-600 mt-1">
                      {t.offers.declineReason}: {(t.offerDeclineReasons as Record<string, string>)[o.declineReasonCode] ?? o.declineReasonCode}
                      {o.declineNote ? ` — ${o.declineNote}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  {o.status === 'DRAFT' && (
                    <>
                      <May permission="company.write"><Button size="sm" variant="outline" onClick={() => openWizard(o)}>
                        {t.offers.actions.edit}
                      </Button></May>
                      <May permission="company.write"><Button size="sm" loading={busyId === o.id} onClick={() => setConfirm({ id: o.id, action: 'send' })}>
                        {t.offers.actions.send}
                      </Button></May>
                      <May permission="company.write"><Button size="sm" variant="ghost" data-testid={`offer-discard-${o.id}`} onClick={() => setConfirm({ id: o.id, action: 'discard' })}>
                        {t.offers.actions.discard}
                      </Button></May>
                    </>
                  )}
                  {o.status === 'SENT' && (
                    <May permission="company.write"><Button size="sm" variant="outline" loading={busyId === o.id} onClick={() => setConfirm({ id: o.id, action: 'withdraw' })}>
                      {t.offers.actions.withdraw}
                    </Button></May>
                  )}
                  {['DECLINED', 'EXPIRED', 'WITHDRAWN'].includes(o.status) && (
                    <May permission="company.write"><Button size="sm" variant="outline" data-testid={`offer-again-${o.id}`} onClick={() => openWizard(o, true)}>
                      {t.offers.actions.again}
                    </Button></May>
                  )}
                  {/* The letter (#1857): ADMIN reads a draft as a live preview. */}
                  <a
                    href={`/api/offers/${o.id}/letter`}
                    className="inline-flex items-center rounded-lg px-2 py-1 text-sm text-blue-600 hover:underline"
                    data-testid={`offer-letter-download-${o.id}`}
                  >
                    <FileText className="h-4 w-4 mr-1" />
                    {t.offers.letter.download}
                  </a>
                  <Button size="sm" variant="ghost" onClick={() => toggleHistory(o.id)}>
                    <History className="h-4 w-4 mr-1" />
                    {historyOpenId === o.id ? t.offers.actions.hideHistory : t.offers.actions.viewHistory}
                    {historyOpenId === o.id ? <ChevronUp className="h-3 w-3 ml-1" /> : <ChevronDown className="h-3 w-3 ml-1" />}
                  </Button>
                </div>
              </div>

              {historyOpenId === o.id && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700" data-testid={`offer-history-${o.id}`}>
                  {historyFailed === o.id ? (
                    <LoadErrorLine onRetry={() => void loadHistory(o.id)} testId="offer-history-error" />
                  ) : (historyById[o.id]?.length ?? 0) === 0 ? (
                    <p className="text-xs text-gray-400">{t.offers.historyEmpty}</p>
                  ) : (
                    <ol className="space-y-1.5">
                      {historyById[o.id].map((h) => (
                        <li key={h.id} className="text-xs text-gray-500 flex items-center gap-2">
                          <span className="font-medium text-gray-700 dark:text-gray-300">
                            {(t.offers.timeline as Record<string, string>)[h.action] ?? h.action}
                          </span>
                          <span>· <RelativeTime date={h.createdAt} /></span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <OfferWizardModal
        open={wizardOpen}
        relationId={relationId}
        menteeName={menteeName}
        companyName={companyName}
        companyId={companyId}
        existing={editing}
        onClose={() => setWizardOpen(false)}
        onSaved={() => void load().then(recordChanged)}
      />

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.action === 'send' ? t.offers.confirmSendTitle : confirm?.action === 'discard' ? t.offers.confirmDiscardTitle : t.offers.confirmWithdrawTitle}
        message={confirm?.action === 'send' ? t.offers.confirmSend : confirm?.action === 'discard' ? t.offers.confirmDiscard : t.offers.confirmWithdraw}
        confirmLabel={confirm ? t.offers.actions[confirm.action] : ''}
        cancelLabel={t.offers.wizard.cancel}
        variant={confirm?.action === 'send' ? 'default' : 'danger'}
        loading={busyId === confirm?.id}
        onConfirm={() => confirm && runAction(confirm.id, confirm.action)}
        onCancel={() => setConfirm(null)}
      />
    </Card>
  );
}
