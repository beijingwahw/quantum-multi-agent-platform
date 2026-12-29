import { createHash } from 'node:crypto';
import {
  replayOnlineBellDispatch,
  type OnlineBellCohortEntry,
  type OnlineBellDecision,
  type OnlineBellModel,
  type OnlineBellRun,
} from './online-entanglement-dispatch.js';
interface RolloutCaseResult {
  readonly scenarioId: string;
  readonly tapeDigest: string;
  readonly status: OnlineBellRun['status'];
  readonly makespanTicks: number | null;
}
export interface OnlineBellInitialRolloutReport {
  readonly firstDecision: OnlineBellDecision | null;
  readonly candidateFit: ReadonlyArray<{
    readonly action: string;
    readonly complete: number;
    readonly totalMakespanTicks: number | null;
    readonly outcomes: readonly RolloutCaseResult[];
  }>;
  readonly selectedAction: string | null;
  readonly matchedHoldout: ReadonlyArray<{
    readonly scenarioId: string;
    readonly selected: RolloutCaseResult;
    readonly reference: RolloutCaseResult;
  }>;
  readonly holdoutMeanReferenceMinusSelectedTicks: number | null;
  readonly fitDigest: string;
  readonly holdoutDigest: string;
  readonly confidenceClaimAllowed: false;
  readonly quantumAdvantageClaimAllowed: false;
}
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Initial-action-only finite rollout. Every alternative is continued with
 * the same causal priority policy on the same fit tapes. One action is frozen
 * before a disjoint held-out cohort is evaluated. This is not the paper's
 * recurrent ADP or PPO agent, and fixed simulated tapes give no iid claim. */
export function fitOnlineBellInitialAction(
  model: OnlineBellModel,
  fit: readonly OnlineBellCohortEntry[],
  holdout: readonly OnlineBellCohortEntry[],
  maxEventTicks = 1000,
  maxWorkPerReplay = 100_000,
): OnlineBellInitialRolloutReport {
  if (
    !Number.isSafeInteger(maxWorkPerReplay) ||
    maxWorkPerReplay < 1 ||
    maxWorkPerReplay > 1_000_000 ||
    fit.length < 1 ||
    holdout.length < 1 ||
    fit.length + holdout.length > 32
  )
    throw new RangeError('Invalid Bell rollout population/work bound');
  const ids = new Set<string>();
  let population = 0;
  for (const s of [...fit, ...holdout]) {
    if (
      typeof s.scenarioId !== 'string' ||
      !s.scenarioId.length ||
      s.scenarioId.length > 256 ||
      ids.has(s.scenarioId)
    )
      throw new RangeError('Duplicate or invalid rollout scenario identity');
    ids.add(s.scenarioId);
    if (s.tape.length > 2048) throw new RangeError('Invalid Bell rollout tape entry count');
    for (const t of s.tape) {
      population += t.generationDurations.length;
      if (population > 500_000) throw new RangeError('Bell rollout tape population exceeded');
    }
  }
  const orderedFit = [...fit].sort((a, b) => cmp(a.scenarioId, b.scenarioId)),
    orderedHoldout = [...holdout].sort((a, b) => cmp(a.scenarioId, b.scenarioId));
  const probe = replayOnlineBellDispatch(
    model,
    [],
    'critical-minus-holding',
    maxEventTicks,
    maxWorkPerReplay,
  );
  const firstDecision = probe.decisions[0] ?? null;
  // Validate and hash the tape banks without presenting any future draw to a
  // policy: zero actual choices are possible under the single work unit cap.
  const census = (scenarios: readonly OnlineBellCohortEntry[]) =>
    scenarios.map((s) => {
      const r = replayOnlineBellDispatch(model, s.tape, 'critical-minus-holding', 1, 1);
      if (r.modelDigest !== probe.modelDigest || r.decisions.length !== 0)
        throw new Error('Invalid Bell rollout census');
      return { scenarioId: s.scenarioId, tapeDigest: r.tapeDigest };
    });
  const fitCensus = census(orderedFit),
    holdoutCensus = census(orderedHoldout),
    fitTapeIds = new Set(fitCensus.map((x) => x.tapeDigest));
  const expectedTapes = new Map(
    [...fitCensus, ...holdoutCensus].map((s) => [s.scenarioId, s.tapeDigest]),
  );
  if (holdoutCensus.some((s) => fitTapeIds.has(s.tapeDigest)))
    throw new RangeError('Fit/holdout generation tape overlap');
  const fitDigest = hash({
      modelDigest: probe.modelDigest,
      firstDecision,
      cohort: fitCensus,
      maxEventTicks,
      maxWorkPerReplay,
    }),
    holdoutDigest = hash({
      modelDigest: probe.modelDigest,
      cohort: holdoutCensus,
      maxEventTicks,
      maxWorkPerReplay,
    });
  const run = (s: OnlineBellCohortEntry, action?: string): RolloutCaseResult => {
    const r = replayOnlineBellDispatch(
      model,
      s.tape,
      'critical-minus-holding',
      maxEventTicks,
      maxWorkPerReplay,
      action,
    );
    if (action !== undefined && !r.overrideApplied && r.status === 'complete')
      throw new Error('Completed rollout did not execute frozen first action');
    if (r.modelDigest !== probe.modelDigest || r.tapeDigest !== expectedTapes.get(s.scenarioId))
      throw new Error('Bell rollout model or tape changed');
    return {
      scenarioId: s.scenarioId,
      tapeDigest: r.tapeDigest,
      status: r.status,
      makespanTicks: r.makespanTicks,
    };
  };
  const candidateFit = (firstDecision?.candidates ?? [])
    .map((c) => {
      const outcomes = orderedFit.map((s) => run(s, c.operationId));
      const complete = outcomes.filter((x) => x.makespanTicks !== null).length;
      return {
        action: c.operationId,
        complete,
        totalMakespanTicks:
          complete === outcomes.length
            ? outcomes.reduce((sum, r) => sum + r.makespanTicks!, 0)
            : null,
        outcomes,
      };
    })
    .sort((a, b) => cmp(a.action, b.action));
  const allComplete =
    candidateFit.length > 0 && candidateFit.every((c) => c.totalMakespanTicks !== null);
  const selectedAction = allComplete
    ? [...candidateFit].sort(
        (a, b) => a.totalMakespanTicks! - b.totalMakespanTicks! || cmp(a.action, b.action),
      )[0]!.action
    : null;
  // Holdout execution does not participate in candidate ranking.
  const matchedHoldout =
    selectedAction === null
      ? []
      : orderedHoldout.map((s) => {
          const selected = run(s, selectedAction),
            reference = run(s);
          if (selected.tapeDigest !== reference.tapeDigest)
            throw new Error('Bell rollout tape changed');
          return { scenarioId: s.scenarioId, selected, reference };
        });
  const completeHoldout =
    matchedHoldout.length === holdout.length &&
    matchedHoldout.every(
      (x) => x.selected.makespanTicks !== null && x.reference.makespanTicks !== null,
    );
  return {
    firstDecision,
    candidateFit,
    selectedAction,
    matchedHoldout,
    holdoutMeanReferenceMinusSelectedTicks: completeHoldout
      ? matchedHoldout.reduce(
          (sum, x) => sum + x.reference.makespanTicks! - x.selected.makespanTicks!,
          0,
        ) / matchedHoldout.length
      : null,
    fitDigest,
    holdoutDigest,
    confidenceClaimAllowed: false,
    quantumAdvantageClaimAllowed: false,
  };
}
