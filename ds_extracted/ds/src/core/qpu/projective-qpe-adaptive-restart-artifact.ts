import { createHash } from 'node:crypto';
import {
  certifyProjectiveQpeAdaptiveRestartPolicy,
  type ProjectiveQpeAdaptiveRestartPolicyRequest,
} from '../../research/projective-qpe-adaptive-restart-policy.js';
import { verifyProjectiveQpeAdaptiveRestartPolicy } from '../../research/projective-qpe-adaptive-restart-policy-replay.js';
export interface ProjectiveQpeAdaptiveRestartArtifactRequest {
  readonly policy: ProjectiveQpeAdaptiveRestartPolicyRequest;
  readonly maximumReachableRows: number;
}
type State = { remainingAttempts: number; remainingTicks: number };
/** Materialize the reachable declared IID restart decision table. Zero-value
 * states stop; all positive-probability and zero-probability failure outcomes
 * within the residual time are represented, without executing a quantum circuit. */
export function compileProjectiveQpeAdaptiveRestartArtifact(
  input: ProjectiveQpeAdaptiveRestartArtifactRequest,
) {
  const r = structuredClone(input),
    d = r.policy.fixedPlanMenu.deadline,
    scope = 'verified-finite-projective-QPE-adaptive-restart-lookup' as const;
  if (
    !Number.isSafeInteger(r.maximumReachableRows) ||
    r.maximumReachableRows < 1 ||
    r.maximumReachableRows > 100000
  )
    throw new RangeError('Invalid QPE restart lookup bound');
  const proof = certifyProjectiveQpeAdaptiveRestartPolicy(r.policy),
    replay = verifyProjectiveQpeAdaptiveRestartPolicy(r.policy, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'projective-QPE-core-restart-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    plans = c.fixedPlanProof.certificate.rows,
    root = { remainingAttempts: d.maximumAttempts, remainingTicks: d.deadlineTicks },
    key = (x: State) => x.remainingAttempts + ':' + x.remainingTicks,
    queue = [root],
    seen = new Set([key(root)]),
    rows = [];
  for (const state of queue) {
    const layer = c.table[state.remainingAttempts - 1]!,
      value = layer.values[state.remainingTicks]!;
    if (BigInt(value.numerator) === 0n) {
      rows.push({
        state,
        value,
        action: 'withhold-no-qualified-success' as const,
        planIndex: null,
        filterIds: [],
        qualifiedCompletionTicks: null,
        qualifiedCompletionWithinDeadline: false,
        failures: [],
      });
      continue;
    }
    const index = layer.selectedPlanIndices[state.remainingTicks]!,
      plan = plans[index]!,
      report = plan.proof.certificate,
      failures = [];
    for (const x of report.attemptFailures) {
      const next =
          x.ticks <= state.remainingTicks && state.remainingAttempts > 1
            ? {
                remainingAttempts: state.remainingAttempts - 1,
                remainingTicks: state.remainingTicks - x.ticks,
              }
            : null,
        action =
          x.ticks > state.remainingTicks
            ? ('withhold-deadline' as const)
            : next
              ? ('restart' as const)
              : ('withhold-attempt-budget' as const);
      failures.push({
        stageId: x.stageId,
        ticks: x.ticks,
        probability: x.probability,
        action,
        next,
      });
      if (next && !seen.has(key(next))) {
        if (queue.length >= r.maximumReachableRows)
          return {
            status: 'projective-QPE-core-restart-table-cap-withheld' as const,
            scope,
            certificate: null,
          };
        seen.add(key(next));
        queue.push(next);
      }
    }
    rows.push({
      state,
      value,
      action: 'start-declared-plan' as const,
      planIndex: index,
      filterIds: plan.order.map((i) => d.ledger.filters[i]!.id),
      qualifiedCompletionTicks: report.attemptQualifiedTicks,
      qualifiedCompletionWithinDeadline: report.attemptQualifiedTicks <= state.remainingTicks,
      failures,
    });
  }
  rows.sort(
    (x, y) =>
      x.state.remainingAttempts - y.state.remainingAttempts ||
      x.state.remainingTicks - y.state.remainingTicks,
  );
  const digest = createHash('sha256')
    .update(JSON.stringify([r, root, rows, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-projective-QPE-adaptive-restart-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      policyProof: proof,
      independentPolicyReplay: replay,
      root,
      rows,
      maximumJointSuccess: replay.certificate.maximumJointSuccess,
      minimumJointSuccessEstablished: replay.certificate.minimumJointSuccessEstablished,
      independentStationaryRestartsRequired: true as const,
      hardwareExecuted: false as const,
    },
  };
}
