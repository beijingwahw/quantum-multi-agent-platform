import { createHash } from 'node:crypto';
import {
  certifyDynamicLoopDeadlineAdaptivePolicy,
  type DynamicLoopDeadlineAdaptivePolicyRequest,
} from '../../research/dynamic-loop-deadline-adaptive-policy.js';
import { verifyDynamicLoopDeadlineAdaptivePolicy } from '../../research/dynamic-loop-deadline-adaptive-policy-replay.js';
export interface DynamicLoopAdaptiveDeadlineArtifactRequest {
  readonly policy: DynamicLoopDeadlineAdaptivePolicyRequest;
  readonly maxReachableRows: number;
}
type State = { representativeId: string; remainingIterations: number; remainingSwaps: number };
/** Materialize the verified finite-horizon adaptive repair policy into a
 * bounded reachable lookup table. Include every declared outcome (even
 * zero probability); explicit deadline/cost stops withhold further work.
 * Runtime recompilation or physical execution is not performed. */
export function compileDynamicLoopAdaptiveDeadlineArtifact(
  input: DynamicLoopAdaptiveDeadlineArtifactRequest,
) {
  const r = structuredClone(input),
    m = r.policy.model,
    scope = 'verified-precompiled-adaptive-dynamic-loop-deadline-lookup' as const;
  if (
    !Number.isSafeInteger(r.maxReachableRows) ||
    r.maxReachableRows < 1 ||
    r.maxReachableRows > 100000
  )
    throw new RangeError('Invalid bounded reachable adaptive policy table');
  const proof = certifyDynamicLoopDeadlineAdaptivePolicy(r.policy),
    v = verifyDynamicLoopDeadlineAdaptivePolicy(r.policy, proof);
  if (!proof.certificate || !v.certificate)
    return {
      status: 'dynamic-loop-adaptive-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const ids = new Map(m.representatives.map((x, i) => [x.id, i])),
    key = (x: State) => JSON.stringify(x),
    roots = m.initial.map((x) => ({
      representativeId: x.representativeId,
      remainingIterations: r.policy.maximumIterations,
      remainingSwaps: r.policy.maximumSwaps,
    })),
    queue = [...roots],
    seen = new Set(roots.map(key)),
    rows = [];
  if (queue.length > r.maxReachableRows)
    return {
      status: 'dynamic-loop-adaptive-core-table-budget-withheld' as const,
      scope,
      certificate: null,
    };
  for (const state of queue) {
    const k = ids.get(state.representativeId)!,
      rep = m.representatives[k]!,
      choice =
        proof.certificate.decisions[state.remainingIterations - 1]![k]![state.remainingSwaps]!,
      actions = [];
    for (const [j, outcome] of rep.outcomes.entries()) {
      const a = outcome.alternatives[choice[j]!]!,
        cost = rep.bodySwaps + a.repair.length,
        canAfford = cost <= state.remainingSwaps,
        next =
          canAfford && a.nextRepresentativeId !== null && state.remainingIterations > 1
            ? {
                representativeId: a.nextRepresentativeId,
                remainingIterations: state.remainingIterations - 1,
                remainingSwaps: state.remainingSwaps - cost,
              }
            : null,
        action = !canAfford
          ? ('withhold-insufficient-SWAP-budget' as const)
          : a.nextRepresentativeId === null
            ? ('complete' as const)
            : next
              ? ('continue' as const)
              : ('withhold-iteration-deadline' as const);
      actions.push({
        outcomeId: outcome.id,
        alternativeId: a.id,
        declaredRepair: a.repair,
        declaredTotalIterationSwaps: cost,
        action,
        next,
      });
      if (next && !seen.has(key(next))) {
        if (queue.length === r.maxReachableRows)
          return {
            status: 'dynamic-loop-adaptive-core-table-budget-withheld' as const,
            scope,
            certificate: null,
          };
        seen.add(key(next));
        queue.push(next);
      }
    }
    rows.push({ state, actions });
  }
  rows.sort((a, b) => (key(a.state) < key(b.state) ? -1 : key(a.state) > key(b.state) ? 1 : 0));
  const digest = createHash('sha256')
    .update(JSON.stringify([r, roots, rows, v.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-dynamic-loop-adaptive-deadline-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      adaptivePolicyProof: proof,
      independentAdaptivePolicyReplay: v,
      initialStates: roots,
      rows,
      maximumJointSuccess: v.certificate.maximumJointSuccess,
      runtimeRecompilationRequired: false as const,
      hardwareExecuted: false as const,
    },
  };
}
