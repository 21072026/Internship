'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { useT } from '@/i18n/client';
import { useToast } from '@/components/ui/Toast';
import { DropoffReasonDialog } from '@/components/DropoffReasonDialog';
import { stageGateFrom, stageMovedMeanwhile, useStageGateDialog } from '@/components/StageGateDialog';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { interpolate } from '@/lib/interpolate';
import { onPathKeys, useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';

// The lead page's stage path: where the record stands in the funnel, and — for
// whoever may write it — the way to move it. Until this existed a rep could move
// a lead only by dragging its board card, which a phone cannot do at all (the
// phone board is a list, and HTML5 drag does not fire on touch).
//
// It is the board's move, not a second one: PUT /api/mentorship/[id], a reason
// for an off-path stage (#810), the stage gate's refusal (#1590) and "Undo".
//
// A record already at an off-path stage (lost) is shown, not moved: bringing a
// lost customer back is the win-back panel's job (#2842), which opens a new
// period instead of rewriting this one.
export function LeadStageControl({
  relationId,
  pipelineStatus,
  canEdit,
}: {
  relationId: string;
  pipelineStatus: string;
  canEdit: boolean;
}) {
  const t = useT();
  const router = useRouter();
  const toast = useToast();
  const label = useStageLabel();
  const stages = useResolvedStages();
  const { show: showGate, dialog: gateDialog } = useStageGateDialog();
  const [saving, setSaving] = useState(false);
  const [pendingOffPath, setPendingOffPath] = useState<string | null>(null);

  const path = onPathKeys(stages);
  const ordered = [...stages].sort((a, b) => a.order - b.order);
  const orderedKeys = ordered.map((s) => s.key);
  const colorOf = new Map(stages.map((s) => [s.key, s.color]));
  const offPath = ordered.filter((s) => s.isOffPath);
  const currentIndex = path.indexOf(pipelineStatus);
  const isOffPath = offPath.some((s) => s.key === pipelineStatus);
  const editable = canEdit && !isOffPath;

  const move = async (to: string, opts?: { reasonCode?: string; reasonNote?: string; undo?: boolean; expected?: string }) => {
    const from = pipelineStatus;
    if (!opts?.undo && to === from) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/mentorship/${relationId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pipelineStatus: to,
          expectedStage: opts?.expected ?? from,
          ...(opts?.reasonCode ? { reasonCode: opts.reasonCode, reasonNote: opts.reasonNote } : {}),
        }),
      });
      if (!res.ok) {
        const movedTo = await stageMovedMeanwhile(res);
        if (movedTo) {
          toast(interpolate(t.board.stageMovedMeanwhile, { stage: label(movedTo) }), 'error');
          router.refresh();
          return;
        }
        const gate = await stageGateFrom(res);
        if (gate) {
          showGate({ gate, stageLabel: label(to) });
          return;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      if (!opts?.undo) {
        toast(t.board.stageChanged, 'success', {
          label: t.board.undo,
          onClick: () => void move(from, { undo: true, expected: to }),
        });
      }
      router.refresh();
    } catch {
      toast(t.board.stageChangeFailed, 'error');
    } finally {
      setSaving(false);
    }
  };

  const request = (to: string) => {
    if (to === pipelineStatus) return;
    if (offPath.some((s) => s.key === to)) setPendingOffPath(to);
    else void move(to);
  };

  const paint = (key: string) => {
    const p = boardColumnPaint(key, orderedKeys, colorOf.get(key));
    return {
      className: p.className,
      style: p.style ? { backgroundColor: p.style.backgroundColor, borderColor: p.style.borderTopColor } : undefined,
    };
  };

  const segment = 'flex min-h-11 w-full min-w-0 items-center justify-center gap-1.5 rounded-lg border px-1 py-1.5 text-center text-xs font-medium xl:px-2';

  return (
    <section className="mb-6" aria-label={t.sales.lead.stagePath} data-testid="lead-stage-path">
      {gateDialog}

      {/* Phone: one select. The path does not fit, and a native picker is what a thumb expects. */}
      <div className="md:hidden">
        <label htmlFor="lead-stage-select" className="mb-1 block text-xs font-medium text-gray-500">
          {t.sales.lead.stagePath}
        </label>
        <select
          id="lead-stage-select"
          data-testid="lead-stage-select"
          value={pipelineStatus}
          disabled={!editable || saving}
          onChange={(e) => request(e.target.value)}
          className="block min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 disabled:cursor-not-allowed disabled:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
        >
          {/* A stage the tenant has since removed still has to name itself. */}
          {!orderedKeys.includes(pipelineStatus) && <option value={pipelineStatus}>{label(pipelineStatus)}</option>}
          {ordered.map((s) => (
            <option key={s.key} value={s.key}>{s.label}</option>
          ))}
        </select>
      </div>

      <div className="hidden items-stretch gap-3 md:flex">
        <ol className="flex min-w-0 flex-1 gap-1">
          {path.map((key, i) => {
            const current = key === pipelineStatus;
            const done = currentIndex >= 0 && i < currentIndex;
            const p = current ? paint(key) : null;
            const look = p
              ? `${p.className} border-2 text-gray-900 dark:text-gray-100`
              : done
                ? 'border-gray-200 bg-gray-100 text-gray-700'
                : 'border-gray-200 bg-white text-gray-500';
            const inner = (
              <>
                {done && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                <span className="min-w-0 line-clamp-3 break-words leading-tight">{label(key)}</span>
              </>
            );
            return (
              <li key={key} className="min-w-0 flex-1" aria-current={current ? 'step' : undefined}>
                {editable && !current ? (
                  <button
                    type="button"
                    onClick={() => request(key)}
                    disabled={saving}
                    title={t.sales.lead.moveToStage.replace('{stage}', () => label(key))}
                    aria-label={t.sales.lead.moveToStage.replace('{stage}', () => label(key))}
                    data-testid={`lead-stage-${key}`}
                    className={`${segment} ${look} transition-colors hover:border-blue-400 hover:text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60`}
                  >
                    {inner}
                  </button>
                ) : (
                  <span className={`${segment} ${look}`} style={p?.style} title={label(key)} data-testid={`lead-stage-${key}`}>
                    {inner}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        {offPath.map((s) => {
          const current = s.key === pipelineStatus;
          if (!current && !editable) return null;
          const p = current ? paint(s.key) : null;
          return current ? (
            <span
              key={s.key}
              aria-current="step"
              data-testid={`lead-stage-${s.key}`}
              className={`${segment} max-w-40 ${p!.className} border-2 text-gray-900 dark:text-gray-100`}
              style={p!.style}
            >
              <span className="min-w-0 line-clamp-3 break-words leading-tight">{s.label}</span>
            </span>
          ) : (
            <button
              key={s.key}
              type="button"
              onClick={() => request(s.key)}
              disabled={saving}
              aria-label={t.sales.lead.moveToStage.replace('{stage}', () => s.label)}
              title={t.sales.lead.moveToStage.replace('{stage}', () => s.label)}
              data-testid={`lead-stage-${s.key}`}
              className={`${segment} max-w-40 border-gray-200 bg-white text-gray-500 transition-colors hover:border-red-400 hover:text-red-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60`}
            >
              <span className="min-w-0 line-clamp-3 break-words leading-tight">{s.label}</span>
            </button>
          );
        })}
      </div>

      <DropoffReasonDialog
        open={!!pendingOffPath}
        stageLabel={pendingOffPath ? label(pendingOffPath) : ''}
        onConfirm={(reasonCode, reasonNote) => {
          if (pendingOffPath) void move(pendingOffPath, { reasonCode, reasonNote });
          setPendingOffPath(null);
        }}
        onCancel={() => setPendingOffPath(null)}
      />
    </section>
  );
}
