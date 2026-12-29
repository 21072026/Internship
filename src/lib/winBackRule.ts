// Winning a lost customer back (#2842) — the rule,
// dependency-free and unit-tested (scripts/test/win-back.test.mjs).
//
// A customer whose journey ended in DEAL_LOST and who returns starts a NEW
// journey: the lost one reads COMPLETED + ENDED_CHURNED, the new one opens
// at the stage it really enters and points back with `previousRelationId`.
// Not an in-place DEAL_LOST → DEAL_WON move: the funnel triangle counts a
// journey's first win and first loss, so an in-place return would keep the
// churn but never show the win-back as a win, and could never open a second
// trial window (`trialEndsAt` is never overwritten).

export const LOST_STAGE_KEY = 'DEAL_LOST';

// ── A loss closes the record (#2847) ─────────────────────────────────────────
// A record that enters DEAL_LOST ends: COMPLETED + ENDED_EARLY. It leaves the
// meter, the attention queue and "my open records" because it is not open, not
// because each of them knows this stage. The state stays ENDED_EARLY until the
// customer is won back (then ENDED_CHURNED), so ENDED_EARLY at DEAL_LOST reads
// "lost, and nobody has brought it back": the one closed record its owner may
// still move (out of the stage, which reopens it) or win back.
// Kept as a literal, not imported: this module loads under plain node.

const ENDED_EARLY = 'ENDED_EARLY';

export interface LossRecord {
  status: string;
  lifecycleState?: string | null;
  pipelineStatus: string | null;
}

/** Lost and not yet won back: closed by the loss, or still open (a row the backfill has not reached). */
export function isStandingLoss(r: LossRecord): boolean {
  return r.pipelineStatus === LOST_STAGE_KEY && (r.status === 'ACTIVE' || r.lifecycleState === ENDED_EARLY);
}

/** May a stage move start from this record? Open ones, and a standing loss. */
export function isMovableRecord(r: LossRecord): boolean {
  return r.status === 'ACTIVE' || isStandingLoss(r);
}

/** What a stage move does to the record's state: a loss ends an open record, leaving the stage reopens it. */
export function lossTransition(r: LossRecord, toStage: string): 'close' | 'reopen' | null {
  if (toStage === r.pipelineStatus) return null;
  if (toStage === LOST_STAGE_KEY) return r.status === 'ACTIVE' ? 'close' : null;
  return r.status !== 'ACTIVE' && isStandingLoss(r) ? 'reopen' : null;
}

/**
 * The columns that change of state writes beside the stage; empty for every
 * other move. The one place they are written down: the shared stage write path,
 * the account-event replay and the account import all spread this. The why of a
 * loss is the move's drop-off reason, so `endReasonCode` stays empty.
 */
export function lossColumns(r: LossRecord, toStage: string, at: Date) {
  const change = lossTransition(r, toStage);
  if (!change) return {};
  const closing = change === 'close';
  return {
    status: closing ? ('COMPLETED' as const) : ('ACTIVE' as const),
    lifecycleState: closing ? ENDED_EARLY : 'ACTIVE',
    completedAt: closing ? at : null,
    endReasonCode: null,
    pausedAt: null,
    stageDeadlineRemainingDays: null,
  };
}

/** The SQL twin of `isMovableRecord()`: open records plus standing losses, for the sales board and book. */
export function openOrStandingLossWhere() {
  return {
    OR: [
      { status: 'ACTIVE' as const },
      { status: 'COMPLETED' as const, lifecycleState: ENDED_EARLY, pipelineStatus: LOST_STAGE_KEY },
    ],
  };
}

/** Where a returning customer may start: a fresh trial, or signed straight away. */
export const WIN_BACK_STAGES = ['TRIAL_ACTIVE', 'DEAL_WON'] as const;
export type WinBackStage = (typeof WIN_BACK_STAGES)[number];

export type WinBackPlan =
  /** `closed`: the predecessor already ended with its loss, so `winBack()` chains it instead of closing it. */
  | { ok: true; toStage: WinBackStage; closed: boolean }
  | { ok: false; error: 'not_lost' | 'closed' | 'bad_stage' | 'stage_missing' };

export function planWinBack(input: {
  relation: LossRecord;
  toStage: string;
  /** The org's own stage keys: a stage the tenant deleted is not offered. */
  stageKeys: readonly string[];
}): WinBackPlan {
  if (!isMovableRecord(input.relation)) return { ok: false, error: 'closed' };
  if (input.relation.pipelineStatus !== LOST_STAGE_KEY) return { ok: false, error: 'not_lost' };
  if (!(WIN_BACK_STAGES as readonly string[]).includes(input.toStage)) return { ok: false, error: 'bad_stage' };
  if (!input.stageKeys.includes(input.toStage)) return { ok: false, error: 'stage_missing' };
  return { ok: true, toStage: input.toStage as WinBackStage, closed: input.relation.status !== 'ACTIVE' };
}
