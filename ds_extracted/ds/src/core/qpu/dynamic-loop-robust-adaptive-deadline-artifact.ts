import { createHash } from 'node:crypto';
import {
  certifyDynamicLoopDeadlineRobustAdaptive,
  type DynamicLoopDeadlineRobustAdaptiveRequest,
} from '../../research/dynamic-loop-deadline-robust-adaptive.js';
import { verifyDynamicLoopDeadlineRobustAdaptive } from '../../research/dynamic-loop-deadline-robust-adaptive-replay.js';
export interface DynamicLoopRobustAdaptiveDeadlineArtifactRequest {
  readonly policy: DynamicLoopDeadlineRobustAdaptiveRequest;
  readonly maxReachableRows: number;
}
type State = { representativeId: string; remainingIterations: number; remainingSwaps: number };
/** Compile one scenario-independent policy into reachable rows, including all declared observations. */
export function compileDynamicLoopRobustAdaptiveDeadlineArtifact(
  input: DynamicLoopRobustAdaptiveDeadlineArtifactRequest,
) {
  const r = structuredClone(input),
    a = r.policy.adaptive,
    m = a.model,
    scope = 'finite-scenario-common-adaptive-dynamic-loop-deadline-lookup' as const;
  if (
    !Number.isSafeInteger(r.maxReachableRows) ||
    r.maxReachableRows < 1 ||
    r.maxReachableRows > 100000
  )
    throw new RangeError('Invalid robust adaptive lookup cap');
  const proof = certifyDynamicLoopDeadlineRobustAdaptive(r.policy),
    replay = verifyDynamicLoopDeadlineRobustAdaptive(r.policy, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'robust-adaptive-core-proof-withheld' as const, scope, certificate: null };
  const c = proof.certificate,
    ids = new Map(m.representatives.map((x, i) => [x.id, i])),
    key = (s: State) => JSON.stringify(s),
    choices = new Map(
      c.decisionCells.map((x, i) => [
        JSON.stringify([x.representative, x.remainingIterations, x.remainingSwaps, x.outcomeIndex]),
        c.selectedAlternativeIndices[i]!,
      ]),
    ),
    roots = Array.from(
      new Map(
        r.policy.scenarios.flatMap((s) =>
          s.initial.map((x) => {
            const root = {
              representativeId: x.representativeId,
              remainingIterations: a.maximumIterations,
              remainingSwaps: a.maximumSwaps,
            };
            return [key(root), root] as const;
          }),
        ),
      ).values(),
    ),
    queue = [...roots],
    seen = new Set(roots.map(key)),
    rows = [];
  if (queue.length > r.maxReachableRows)
    return { status: 'robust-adaptive-core-table-cap-withheld' as const, scope, certificate: null };
  for (const state of queue) {
    const i = ids.get(state.representativeId)!,
      rep = m.representatives[i]!,
      actions = [];
    for (const [j, o] of rep.outcomes.entries()) {
      const alternative =
          o.alternatives[
            choices.get(JSON.stringify([i, state.remainingIterations, state.remainingSwaps, j]))!
          ]!,
        cost = rep.bodySwaps + alternative.repair.length,
        next =
          cost <= state.remainingSwaps &&
          state.remainingIterations > 1 &&
          alternative.nextRepresentativeId !== null
            ? {
                representativeId: alternative.nextRepresentativeId,
                remainingIterations: state.remainingIterations - 1,
                remainingSwaps: state.remainingSwaps - cost,
              }
            : null,
        action =
          cost > state.remainingSwaps
            ? ('withhold-insufficient-SWAP-budget' as const)
            : alternative.nextRepresentativeId === null
              ? ('complete' as const)
              : next
                ? ('continue' as const)
                : ('withhold-iteration-deadline' as const);
      actions.push({
        outcomeId: o.id,
        alternativeId: alternative.id,
        declaredRepair: alternative.repair,
        declaredTotalIterationSwaps: cost,
        action,
        next,
      });
      if (next && !seen.has(key(next))) {
        if (queue.length === r.maxReachableRows)
          return {
            status: 'robust-adaptive-core-table-cap-withheld' as const,
            scope,
            certificate: null,
          };
        seen.add(key(next));
        queue.push(next);
      }
    }
    rows.push({ state, actions });
  }
  rows.sort((x, y) => (key(x.state) < key(y.state) ? -1 : key(x.state) > key(y.state) ? 1 : 0));
  const digest = createHash('sha256')
    .update(JSON.stringify([r, roots, rows, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-robust-adaptive-deadline-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      robustAdaptiveProof: proof,
      independentRobustAdaptiveReplay: replay,
      initialStates: roots,
      rows,
      maximumWorstScenarioSuccess: c.maximumWorstScenarioSuccess,
      minimumSuccessEstablishedInEveryDeclaredScenario:
        c.minimumSuccessEstablishedInEveryDeclaredScenario,
      scenarioIdentityRequired: false as const,
      runtimeRecompilationRequired: false as const,
      hardwareExecuted: false as const,
    },
  };
}
