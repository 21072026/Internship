'use client';

import { notArchived } from '@/lib/notArchived';
import { PersonHoverCard } from '@/components/PersonHoverCard';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Archive, Plus, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MatchScoreBreakdown } from '@/components/matching/MatchScoreBreakdown';
import { useLocale, useT } from '@/i18n/client';
import { MATCH_DIMENSIONS, SOFT_ONLY_DIMENSIONS, type MatchRuleKind } from '@/lib/matching/types';
import { normalizedWeights, type SimulatedMentee, type SimulationSummary } from '@/lib/matching/simulate';
import type { MatchRuleDraft } from '@/lib/matching/ruleSetSchema';
import { localized } from '@/components/forms/FormFieldInput';
import { humanizeCustomKey } from '@/components/matching/useCustomFieldLabels';
import type { LocalizedText } from '@/lib/forms/schema';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';
import { May } from '@/lib/adminTierClient';
import { useRefusal } from '@/hooks/useRefusal';

// /admin/matching (#1783): the org's matching rule sets — weights, hard rules,
// per-dimension settings — and a dry run of the draft on screen. Nothing on
// this page can create a pairing: the simulation is read-only by definition,
// and saving a set only changes how suggestions are ranked.

interface RuleSet {
  id: string;
  name: string;
  description: string | null;
  isDefault: boolean;
  version: number;
  rules: MatchRuleDraft[];
}

interface Draft {
  id: string | null;
  name: string;
  description: string;
  rules: MatchRuleDraft[];
}

const KINDS: MatchRuleKind[] = ['WEIGHTED', 'HARD_REQUIRE', 'HARD_EXCLUDE'];

const body = (d: Draft) => ({ name: d.name.trim(), description: d.description.trim() || null, rules: d.rules });

export default function MatchingRulesPage() {
  const t = useT();
  const toast = useToast();
  const refusal = useRefusal();
  const L = t.adminMatching;
  const dims = t.matchScore.dimensions as Record<string, string>;
  const kinds = t.matchScore.kinds as Record<string, string>;
  const locale = useLocale();
  // The org's matchable admin-defined questions (#1803), offered next to the built-ins.
  const [customFields, setCustomFields] = useState<{ key: string; type: string; labels: LocalizedText }[]>([]);
  const customOf = (d: string) => (d.startsWith('customField:') ? customFields.find((f) => `customField:${f.key}` === d) : undefined);
  // …and the org's own attributes (#3424): site, level, business unit.
  const [attributes, setAttributes] = useState<{ key: string; type: string; labels: LocalizedText }[]>([]);
  const attributeOf = (d: string) => (d.startsWith('attribute:') ? attributes.find((a) => `attribute:${a.key}` === d) : undefined);
  const dimLabel = (d: string) => {
    const c = customOf(d);
    if (c) return `${L.customField}: ${localized(c.labels, locale) || c.key}`;
    const a = attributeOf(d);
    if (a) return `${L.attribute}: ${localized(a.labels, locale) || a.key}`;
    if (d.startsWith('attribute:')) return `${L.attribute}: ${humanizeCustomKey(d)}`;
    return d.startsWith('customField:') ? `${L.customField}: ${humanizeCustomKey(d)}` : (dims[d] ?? d);
  };
  // A rule over a question that is no longer matchable (archived, switched off,
  // the form retired) or an attribute since deleted: it scores nothing and the
  // save refuses it, so the editor says so and offers to remove it rather than
  // failing with a bare error.
  const orphaned = (d: string) => (d.startsWith('customField:') && !customOf(d)) || (d.startsWith('attribute:') && !attributeOf(d));

  const [sets, setSets] = useState<RuleSet[]>([]);
  const [failed, setFailed] = useState(false);
  const [builtIn, setBuiltIn] = useState<MatchRuleDraft[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [archiving, setArchiving] = useState(false);
  const cohortOptions = useOptions<{ id: string; name: string; archivedAt?: string | null }>('/api/cohorts', 'cohorts');
  const cohorts = notArchived(cohortOptions.items);
  const [scope, setScope] = useState('unmatched');
  const [sim, setSim] = useState<{ results: SimulatedMentee[]; summary: SimulationSummary; truncated: boolean } | null>(null);
  const [simBusy, setSimBusy] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<{ ruleSets?: RuleSet[]; customFields?: typeof customFields; attributes?: typeof attributes; builtIn?: { rules?: MatchRuleDraft[] } }>('/api/admin/matching/rule-sets');
    setFailed(got.state !== 'ok');
    if (got.state !== 'ok') return;
    const d = got.data;
    setSets(d.ruleSets ?? []);
    setCustomFields(Array.isArray(d.customFields) ? d.customFields : []);
    setAttributes(Array.isArray(d.attributes) ? d.attributes : []);
    setBuiltIn((d.builtIn?.rules ?? []).map((r: MatchRuleDraft) => ({ ...r, config: { ...(r.config ?? {}) } })));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const markSaved = useUnsavedChanges(draft ? body(draft) : null);

  const open = (s: RuleSet | null) => {
    markSaved();
    setMsg('');
    setSim(null);
    setDraft(
      s
        ? { id: s.id, name: s.name, description: s.description ?? '', rules: s.rules.map((r) => ({ ...r, config: { ...r.config } })) }
        : { id: null, name: '', description: '', rules: builtIn.map((r) => ({ ...r, config: { ...r.config } })) }
    );
  };

  const shares = useMemo(() => (draft ? normalizedWeights(draft.rules) : []), [draft]);
  const defaultSet = sets.find((s) => s.isDefault);

  const patchRule = (i: number, patch: Partial<MatchRuleDraft>) =>
    setDraft((d) => (d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) } : d));
  const patchConfig = (i: number, key: string, value: unknown) =>
    setDraft((d) => {
      if (!d) return d;
      return {
        ...d,
        rules: d.rules.map((r, j) => {
          if (j !== i) return r;
          const config: Record<string, unknown> = { ...r.config };
          if (value === undefined || value === '' || value === false) delete config[key];
          else config[key] = value;
          return { ...r, config };
        }),
      };
    });

  const save = async (makeDefault: boolean) => {
    if (!draft) return;
    setBusy(true);
    setMsg('');
    try {
      const res = await sendRequest('/api/admin/matching/rule-sets', {
        method: draft.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(draft.id ? { id: draft.id } : {}), ...body(draft), ...(makeDefault ? { isDefault: true } : {}) }),
      });
      if (!res.ok) {
        const e = await res.clone().json().catch(() => ({}));
        toast(e.code === 'not_matchable_field' ? L.orphanedSaveRefused : await refusal(res), 'error');
        return;
      }
      const d = await res.json();
      setDraft((cur) => (cur ? { ...cur, id: d.ruleSet.id } : cur));
      markSaved();
      setMsg(L.saved);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const archive = async () => {
    if (!draft?.id) return;
    setArchiving(false);
    const res = await sendRequest(`/api/admin/matching/rule-sets/${draft.id}`, { method: 'DELETE' });
    if (res.ok) {
      setDraft(null);
      await load();
    } else toast(await refusal(res), 'error');
  };

  const simulate = async () => {
    if (!draft) return;
    setSimBusy(true);
    try {
      const res = await sendRequest('/api/admin/matching/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ruleSet: { ...body(draft), name: draft.name.trim() || 'draft' },
          ...(scope === 'unmatched' ? { unmatched: true } : { cohortId: scope }),
        }),
      });
      setSim(res.ok ? await res.json() : null);
      if (!res.ok) toast(await refusal(res), 'error');
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{L.title}</h1>
          <p className="text-gray-500 mt-1 max-w-3xl">{L.intro}</p>
        </div>
        {/* The bulk rounds (#1796) are scored by these rules. */}
        <Link href="/admin/matching/rounds" className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400" data-testid="matching-rounds-link">
          {t.matchRounds.roundsLink}
        </Link>
      </div>

      <div className={sets.length > 0 || draft ? 'grid gap-6 lg:grid-cols-[16rem_1fr]' : 'max-w-xl'}>
        <Card padding="sm">
          {!defaultSet && <p className="mb-3 text-xs text-gray-500" data-testid="matching-builtin-note">{L.builtIn}</p>}
          <ul className="space-y-1" data-testid="matching-rule-sets">
            {sets.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => open(s)}
                  data-testid={`matching-set-${s.id}`}
                  aria-pressed={draft?.id === s.id}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm ${
                    draft?.id === s.id ? 'bg-blue-50 text-blue-700' : 'hover:bg-gray-50 dark:hover:bg-gray-800'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  <span className="text-xs text-gray-400">{L.versionLabel.replace('{n}', String(s.version))}</span>
                  {s.isDefault && <Badge variant="success">{L.defaultBadge}</Badge>}
                </button>
              </li>
            ))}
          </ul>
          {failed ? (
            <LoadErrorLine onRetry={() => void load()} />
          ) : (
            <May permission="program.write"><Button size="sm" variant="outline" className="mt-3 w-full" onClick={() => open(null)} data-testid="matching-new-set">
              <Plus className="h-4 w-4" /> {L.newSet}
            </Button></May>
          )}
        </Card>

        {draft && (
          <div className="space-y-6 min-w-0">
            <Card>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  label={L.name}
                  value={draft.name}
                  maxLength={191}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  data-testid="matching-name"
                />
                <Input
                  label={L.description}
                  value={draft.description}
                  maxLength={2000}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>

              <p className="mt-5 mb-2 text-sm font-semibold text-gray-700 dark:text-gray-300">{L.rules}</p>
              {draft.rules.length === 0 && <p className="text-sm text-gray-500">{L.noRulesYet}</p>}
              {draft.rules.some((r) => orphaned(r.dimension)) && (
                <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-800" data-testid="matching-orphaned-rules">
                  <span>{L.orphanedRules.replace('{n}', String(draft.rules.filter((r) => orphaned(r.dimension)).length))}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setDraft({ ...draft, rules: draft.rules.filter((r) => !orphaned(r.dimension)) })}
                    data-testid="matching-remove-orphaned"
                  >
                    {L.removeOrphaned}
                  </Button>
                </div>
              )}
              <ul className="space-y-2" data-testid="matching-rules">
                {draft.rules.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 p-2.5 dark:border-gray-700" data-testid={`matching-rule-${i}`}>
                    <select
                      aria-label={L.dimension}
                      data-testid={`matching-rule-dimension-${i}`}
                      value={r.dimension}
                      onChange={(e) => {
                        const dimension = e.target.value as MatchRuleDraft['dimension'];
                        // A soft-only rule (#2038) is always weighted.
                        patchRule(i, SOFT_ONLY_DIMENSIONS.includes(dimension) ? { dimension, config: {}, kind: 'WEIGHTED' } : { dimension, config: {} });
                      }}
                      className="rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-800"
                    >
                      {MATCH_DIMENSIONS.map((d) => (
                        <option key={d} value={d}>{dims[d] ?? d}</option>
                      ))}
                      {customFields.map((f) => (
                        <option key={f.key} value={`customField:${f.key}`}>{dimLabel(`customField:${f.key}`)}</option>
                      ))}
                      {attributes.map((a) => (
                        <option key={a.key} value={`attribute:${a.key}`}>{dimLabel(`attribute:${a.key}`)}</option>
                      ))}
                      {orphaned(r.dimension) && <option value={r.dimension}>{dimLabel(r.dimension)}</option>}
                    </select>
                    {orphaned(r.dimension) && (
                      <span className="text-xs font-medium text-amber-700" data-testid={`matching-rule-orphaned-${i}`}>{L.orphanedRule}</span>
                    )}
                    <select
                      aria-label={L.kind}
                      value={r.kind}
                      onChange={(e) => patchRule(i, { kind: e.target.value as MatchRuleKind })}
                      disabled={SOFT_ONLY_DIMENSIONS.includes(r.dimension)}
                      className="rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-gray-700 dark:bg-gray-800"
                      data-testid={`matching-rule-kind-${i}`}
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>{kinds[k] ?? k}</option>
                      ))}
                    </select>
                    {r.kind === 'WEIGHTED' && (
                      <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-400">
                        {L.weight}
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={r.weight}
                          onChange={(e) => patchRule(i, { weight: Number(e.target.value) })}
                          data-testid={`matching-rule-weight-${i}`}
                        />
                        <span className="w-24 tabular-nums" data-testid={`matching-rule-share-${i}`}>
                          {L.share.replace('{n}', String(shares[i] ?? 0))}
                        </span>
                      </label>
                    )}
                    {r.dimension === 'timezone' && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        {L.maxHours}
                        <input
                          type="number"
                          min={0}
                          max={14}
                          value={typeof r.config.maxHours === 'number' ? r.config.maxHours : ''}
                          placeholder="3"
                          onChange={(e) => patchConfig(i, 'maxHours', e.target.value === '' ? undefined : Number(e.target.value))}
                          className="w-16 rounded border border-gray-300 px-1.5 py-0.5 dark:border-gray-700 dark:bg-gray-800"
                        />
                      </label>
                    )}
                    {(customOf(r.dimension)?.type === 'NUMBER' || customOf(r.dimension)?.type === 'SCALE') && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        {L.tolerance}
                        <input
                          type="number"
                          min={0}
                          max={1000}
                          value={typeof r.config.tolerance === 'number' ? r.config.tolerance : ''}
                          placeholder="0"
                          onChange={(e) => patchConfig(i, 'tolerance', e.target.value === '' ? undefined : Number(e.target.value))}
                          className="w-16 rounded border border-gray-300 px-1.5 py-0.5 dark:border-gray-700 dark:bg-gray-800"
                          data-testid={`matching-rule-tolerance-${i}`}
                        />
                      </label>
                    )}
                    {r.dimension.startsWith('attribute:') && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        {L.attributeMode}
                        <select
                          value={typeof r.config.attributeMode === 'string' ? r.config.attributeMode : 'same'}
                          onChange={(e) => patchConfig(i, 'attributeMode', e.target.value)}
                          className="rounded border border-gray-300 px-1.5 py-0.5 dark:border-gray-700 dark:bg-gray-800"
                          data-testid={`matching-rule-attribute-mode-${i}`}
                        >
                          {(['same', 'different', ...(attributeOf(r.dimension)?.type === 'NUMBER' ? ['gte_mentor' as const] : [])] as const).map((m) => (
                            <option key={m} value={m}>{L.attributeModes[m]}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {r.dimension === 'skills' && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        {L.minShared}
                        <input
                          type="number"
                          min={1}
                          max={40}
                          value={typeof r.config.minShared === 'number' ? r.config.minShared : ''}
                          placeholder="1"
                          onChange={(e) => patchConfig(i, 'minShared', e.target.value === '' ? undefined : Number(e.target.value))}
                          className="w-16 rounded border border-gray-300 px-1.5 py-0.5 dark:border-gray-700 dark:bg-gray-800"
                        />
                      </label>
                    )}
                    {r.dimension === 'capacityHeadroom' && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        <input
                          type="checkbox"
                          checked={r.config.honourPreference === true}
                          onChange={(e) => patchConfig(i, 'honourPreference', e.target.checked)}
                        />
                        {L.honourPreference}
                      </label>
                    )}
                    {r.dimension === 'capacityHeadroom' && (
                      <label className="flex items-center gap-1 text-xs text-gray-600">
                        <input
                          type="checkbox"
                          checked={r.config.selfSelect === true}
                          onChange={(e) => patchConfig(i, 'selfSelect', e.target.checked)}
                        />
                        {L.selfSelectRound}
                      </label>
                    )}
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, rules: draft.rules.filter((_, j) => j !== i) })}
                      aria-label={L.removeRule}
                      title={L.removeRule}
                      className="ml-auto rounded p-1 text-gray-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={draft.rules.length >= 20}
                  onClick={() => setDraft({ ...draft, rules: [...draft.rules, { dimension: 'skills', kind: 'WEIGHTED', weight: 50, config: {} }] })}
                  data-testid="matching-add-rule"
                >
                  <Plus className="h-4 w-4" /> {L.addRule}
                </Button>
                <span className="flex-1" />
                {msg && <span role="status" className="text-sm text-gray-600" data-testid="matching-msg">{msg}</span>}
                {draft.id && (
                  <May permission="program.write"><Button size="sm" variant="ghost" onClick={() => setArchiving(true)} data-testid="matching-archive">
                    <Archive className="h-4 w-4" /> {L.archive}
                  </Button></May>
                )}
                <May permission="program.write"><Button size="sm" variant="outline" loading={busy} disabled={!draft.name.trim()} onClick={() => save(false)} data-testid="matching-save">
                  {L.save}
                </Button>
                <Button size="sm" loading={busy} disabled={!draft.name.trim()} onClick={() => save(true)} data-testid="matching-save-default">
                  {L.makeDefault}
                </Button></May>
              </div>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{L.simulateTitle}</CardTitle>
                <CardDescription>{L.simulateHint}</CardDescription>
              </CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value)}
                  aria-label={L.simulateTitle}
                  className="min-w-0 max-w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-800"
                  data-testid="matching-sim-scope"
                >
                  <option value="unmatched">{L.scopeUnmatched}</option>
                  {cohorts.map((c) => (
                    <option key={c.id} value={c.id}>{L.scopeCohort.replace('{name}', c.name)}</option>
                  ))}
                </select>
                <Button size="sm" loading={simBusy} onClick={simulate} data-testid="matching-simulate">
                  {L.run}
                </Button>
              </div>

              <OptionsError of={[cohortOptions]} />

              {sim && (
                <div className="mt-4" data-testid="matching-sim-result">
                  <ul className="mb-3 space-y-0.5 text-sm text-gray-700 dark:text-gray-300" data-testid="matching-sim-summary">
                    <li>{L.coverage.replace('{x}', String(sim.summary.withEligible)).replace('{y}', String(sim.summary.mentees))}</li>
                    <li>{L.atCapacity.replace('{n}', String(sim.summary.mentorsAtCapacity)).replace('{m}', String(sim.summary.mentors))}</li>
                    {sim.summary.mostEliminating && (
                      <li data-testid="matching-sim-most-eliminating">
                        {L.mostEliminating
                          .replace('{rule}', dimLabel(sim.summary.mostEliminating.dimension))
                          .replace('{n}', String(sim.summary.mostEliminating.count))}
                      </li>
                    )}
                  </ul>
                  {sim.truncated && <p className="mb-2 text-xs text-gray-500">{L.truncated}</p>}
                  {sim.results.length === 0 && <p className="text-sm text-gray-500">{L.noMentees}</p>}
                  <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                    {sim.results.map((m) => (
                      <li key={m.menteeId} className="py-2" data-testid={`matching-sim-mentee-${m.menteeId}`}>
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100"><PersonHoverCard personId={m.menteeId} name={m.fullName} role="MENTEE" /></p>
                        {m.top.length === 0 ? (
                          <p className="text-xs text-red-700">
                            {L.noneEligible.replace('{rule}', m.mostEliminating ? dimLabel(m.mostEliminating.dimension) : '—')}
                          </p>
                        ) : (
                          <ol className="mt-1 space-y-0.5">
                            {m.top.map((c) => (
                              <li key={c.mentorId} className="flex min-w-0 items-center gap-2 text-xs" data-testid={`matching-sim-candidate-${c.mentorId}`}>
                                <span className="shrink-0 text-gray-700 dark:text-gray-300"><PersonHoverCard personId={c.mentorId} name={c.fullName} role="MENTOR" /></span>
                                <MatchScoreBreakdown compact {...c.match} />
                              </li>
                            ))}
                          </ol>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={archiving}
        message={L.archiveConfirm}
        cancelLabel={t.common.cancel}
        confirmLabel={L.archive}
        onConfirm={archive}
        onCancel={() => setArchiving(false)}
      />
    </div>
  );
}
