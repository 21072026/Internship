// Unit tests for src/lib/winBackRule.ts — a lost customer coming back (#2842).
//
// Run: npm run test:unit  (node --test --experimental-strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMovableRecord, isStandingLoss, lossColumns, lossTransition, openOrStandingLossWhere, planWinBack, WIN_BACK_STAGES } from '../../src/lib/winBackRule.ts';

const STAGES = ['LEAD_NEW', 'TRIAL_ACTIVE', 'TRIAL_EXPIRED', 'DEAL_WON', 'DEAL_LOST'];
const lost = { status: 'ACTIVE', pipelineStatus: 'DEAL_LOST' };

test('a lost record comes back into a new trial or signed', () => {
  assert.deepEqual([...WIN_BACK_STAGES], ['TRIAL_ACTIVE', 'DEAL_WON']);
  assert.deepEqual(planWinBack({ relation: lost, toStage: 'TRIAL_ACTIVE', stageKeys: STAGES }), { ok: true, toStage: 'TRIAL_ACTIVE', closed: false });
  assert.deepEqual(planWinBack({ relation: lost, toStage: 'DEAL_WON', stageKeys: STAGES }), { ok: true, toStage: 'DEAL_WON', closed: false });
});

test('only a standing loss; only the two entry stages; only stages the org has', () => {
  assert.deepEqual(planWinBack({ relation: { ...lost, pipelineStatus: 'DEAL_WON' }, toStage: 'DEAL_WON', stageKeys: STAGES }), { ok: false, error: 'not_lost' });
  assert.deepEqual(planWinBack({ relation: { ...lost, status: 'COMPLETED' }, toStage: 'DEAL_WON', stageKeys: STAGES }), { ok: false, error: 'closed' });
  assert.deepEqual(planWinBack({ relation: lost, toStage: 'LEAD_NEW', stageKeys: STAGES }), { ok: false, error: 'bad_stage' });
  assert.deepEqual(planWinBack({ relation: lost, toStage: 'TRIAL_ACTIVE', stageKeys: ['DEAL_WON', 'DEAL_LOST'] }), { ok: false, error: 'stage_missing' });
});

// ── A loss closes the record (#2847) ─────────────────────────────────────────

const closedLoss = { status: 'COMPLETED', lifecycleState: 'ENDED_EARLY', pipelineStatus: 'DEAL_LOST' };

test('a record its loss closed can still be won back; one already won back cannot', () => {
  assert.deepEqual(planWinBack({ relation: closedLoss, toStage: 'DEAL_WON', stageKeys: STAGES }), { ok: true, toStage: 'DEAL_WON', closed: true });
  assert.deepEqual(
    planWinBack({ relation: { ...closedLoss, lifecycleState: 'ENDED_CHURNED' }, toStage: 'DEAL_WON', stageKeys: STAGES }),
    { ok: false, error: 'closed' },
  );
});

test('entering DEAL_LOST closes an open record, leaving it reopens; nothing else changes the state', () => {
  const open = { status: 'ACTIVE', lifecycleState: 'ACTIVE', pipelineStatus: 'DEAL_WON' };
  assert.equal(lossTransition(open, 'DEAL_LOST'), 'close');
  assert.equal(lossTransition({ ...open, lifecycleState: 'PAUSED' }, 'DEAL_LOST'), 'close');
  assert.equal(lossTransition(open, 'TRIAL_ACTIVE'), null);
  assert.equal(lossTransition(closedLoss, 'TRIAL_ACTIVE'), 'reopen');
  assert.equal(lossTransition(closedLoss, 'DEAL_LOST'), null);
  // An open lost row (before the backfill) just moves; a finished record is never revived.
  assert.equal(lossTransition({ ...open, pipelineStatus: 'DEAL_LOST' }, 'DEAL_WON'), null);
  assert.equal(lossTransition({ ...closedLoss, lifecycleState: 'ENDED_CHURNED' }, 'DEAL_WON'), null);
  assert.equal(lossTransition({ ...closedLoss, lifecycleState: 'COMPLETED' }, 'DEAL_WON'), null);
  assert.equal(lossTransition({ status: 'COMPLETED', lifecycleState: 'COMPLETED', pipelineStatus: 'DEAL_WON' }, 'DEAL_LOST'), null);

  const at = new Date('2026-12-29T10:00:00Z');
  const { status, lifecycleState, completedAt } = lossColumns(open, 'DEAL_LOST', at);
  assert.deepEqual({ status, lifecycleState, completedAt }, { status: 'COMPLETED', lifecycleState: 'ENDED_EARLY', completedAt: at });
  const back = lossColumns(closedLoss, 'DEAL_WON', at);
  assert.deepEqual([back.status, back.lifecycleState, back.completedAt], ['ACTIVE', 'ACTIVE', null]);
  assert.deepEqual(lossColumns(open, 'TRIAL_ACTIVE', at), {});
});

test('the SQL filter lists exactly the records isMovableRecord accepts', () => {
  const matches = (r) => openOrStandingLossWhere().OR.some((arm) => Object.entries(arm).every(([k, v]) => r[k] === v));
  for (const status of ['ACTIVE', 'COMPLETED'])
    for (const lifecycleState of ['ACTIVE', 'COMPLETED', 'ENDED_EARLY', 'ENDED_CHURNED', null])
      for (const pipelineStatus of ['DEAL_LOST', 'DEAL_WON']) {
        const r = { status, lifecycleState, pipelineStatus };
        assert.equal(matches(r), isMovableRecord(r), JSON.stringify(r));
        if (isStandingLoss(r)) assert.equal(pipelineStatus, 'DEAL_LOST');
      }
});
