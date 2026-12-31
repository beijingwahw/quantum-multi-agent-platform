import { createHash } from 'node:crypto';
import { verifyDynamicLoopDeadlineRobustAdaptive } from '../../research/dynamic-loop-deadline-robust-adaptive-replay.js';
import type {
  DynamicLoopRobustAdaptiveDeadlineArtifactRequest,
  compileDynamicLoopRobustAdaptiveDeadlineArtifact,
} from './dynamic-loop-robust-adaptive-deadline-artifact.js';
export type DynamicLoopRobustAdaptiveDeadlineArtifactReport = ReturnType<
  typeof compileDynamicLoopRobustAdaptiveDeadlineArtifact
>;
type State = { representativeId: string; remainingIterations: number; remainingSwaps: number };
/** Rebuild the selected-policy closure by depth-first traversal and audit each recorded action. */
export function verifyDynamicLoopRobustAdaptiveDeadlineArtifact(
  input: DynamicLoopRobustAdaptiveDeadlineArtifactRequest,
  claimed: DynamicLoopRobustAdaptiveDeadlineArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    a = r.policy.adaptive,
    m = a.model;
  if (
    !Number.isSafeInteger(r.maxReachableRows) ||
    r.maxReachableRows < 1 ||
    r.maxReachableRows > 100000
  )
    throw new RangeError('Invalid robust lookup replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    replay = verifyDynamicLoopDeadlineRobustAdaptive(r.policy, c.robustAdaptiveProof),
    d = c.robustAdaptiveProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!replay.certificate || Object.is(d, null))
    return mismatch('common finite-scenario proof withheld');
  const key = (s: State) => JSON.stringify(s),
    roots: State[] = [],
    rootIds = new Set<string>();
  for (const scenario of r.policy.scenarios)
    for (const x of scenario.initial) {
      if (rootIds.has(x.representativeId)) continue;
      rootIds.add(x.representativeId);
      roots.push({
        representativeId: x.representativeId,
        remainingIterations: a.maximumIterations,
        remainingSwaps: a.maximumSwaps,
      });
    }
  const rows = new Map(c.rows.map((x) => [key(x.state), x])),
    stack = [...roots],
    visited = new Set<string>();
  if (
    rows.size !== c.rows.length ||
    rows.size > r.maxReachableRows ||
    JSON.stringify(roots) !== JSON.stringify(c.initialStates)
  )
    return mismatch('root union or row population differs');
  while (stack.length) {
    const state = stack.pop()!,
      k = key(state);
    if (visited.has(k)) continue;
    visited.add(k);
    if (visited.size > r.maxReachableRows) return mismatch('reachable row bound exceeded');
    const row = rows.get(k),
      i = m.representatives.findIndex((x) => x.id === state.representativeId),
      rep = m.representatives[i]!;
    if (row?.actions.length !== rep.outcomes.length)
      return mismatch('missing reachable row or declared outcome');
    for (const [j, o] of rep.outcomes.entries()) {
      const cell = d.decisionCells.findIndex(
        (x) =>
          x.representative === i &&
          x.remainingIterations === state.remainingIterations &&
          x.remainingSwaps === state.remainingSwaps &&
          x.outcomeIndex === j,
      );
      if (cell < 0) return mismatch('missing common lookup decision');
      const selected = o.alternatives[replay.certificate.selectedAlternativeIndices[cell]!]!,
        cost = rep.bodySwaps + selected.repair.length,
        budget = state.remainingSwaps - cost,
        h = state.remainingIterations - 1;
      let action: string,
        next: State | null = null;
      if (budget < 0) action = 'withhold-insufficient-SWAP-budget';
      else if (selected.nextRepresentativeId === null) action = 'complete';
      else if (h === 0) action = 'withhold-iteration-deadline';
      else {
        action = 'continue';
        next = {
          representativeId: selected.nextRepresentativeId,
          remainingIterations: h,
          remainingSwaps: budget,
        };
        stack.push(next);
      }
      if (
        JSON.stringify(row.actions[j]) !==
        JSON.stringify({
          outcomeId: o.id,
          alternativeId: selected.id,
          declaredRepair: selected.repair,
          declaredTotalIterationSwaps: cost,
          action,
          next,
        })
      )
        return mismatch('selected common outcome action differs');
    }
  }
  if (visited.size !== rows.size) return mismatch('unreachable lookup rows');
  const ordered = [...c.rows].sort((x, y) =>
      key(x.state) < key(y.state) ? -1 : key(x.state) > key(y.state) ? 1 : 0,
    ),
    digest = createHash('sha256')
      .update(JSON.stringify([r, roots, ordered, replay.certificate]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.rows,
      c.artifactDigest,
      c.independentRobustAdaptiveReplay,
      c.maximumWorstScenarioSuccess,
      c.minimumSuccessEstablishedInEveryDeclaredScenario,
      c.scenarioIdentityRequired,
      c.runtimeRecompilationRequired,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-robust-adaptive-deadline-artifact',
      'finite-scenario-common-adaptive-dynamic-loop-deadline-lookup',
      ordered,
      digest,
      replay,
      replay.certificate.maximumWorstScenarioSuccess,
      d.minimumSuccessEstablishedInEveryDeclaredScenario,
      false,
      false,
      false,
    ])
  )
    return mismatch('lookup digest, scope or guarantee differs');
  return {
    status: 'verified-robust-adaptive-deadline-artifact' as const,
    certificate: {
      artifactDigest: digest,
      reachableRows: visited.size,
      maximumWorstScenarioSuccess: replay.certificate.maximumWorstScenarioSuccess,
      hardwareExecuted: false as const,
    },
  };
}
