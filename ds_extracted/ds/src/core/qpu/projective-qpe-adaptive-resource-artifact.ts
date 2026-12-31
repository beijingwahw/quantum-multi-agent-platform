import { createHash } from 'node:crypto';
import {
  certifyProjectiveQpeAdaptiveResourcePolicy,
  type ProjectiveQpeAdaptiveResourcePolicyRequest,
} from '../../research/projective-qpe-adaptive-resource-policy.js';
import { verifyProjectiveQpeAdaptiveResourcePolicy } from '../../research/projective-qpe-adaptive-resource-policy-replay.js';
export interface ProjectiveQpeAdaptiveResourceArtifactRequest {
  readonly policy: ProjectiveQpeAdaptiveResourcePolicyRequest;
  readonly maxIndependentWork: number;
  readonly maximumReachableRows: number;
}
type State = { remainingAttempts: number; remainingTicks: number; remainingQubitTicks: number };
/** Materialize a finite lookup of positive-probability reachable restart
 * states; zero-probability failures remain explicit but do not create
 * reachable states. No hardware route is submitted. */
export function compileProjectiveQpeAdaptiveResourceArtifact(
  input: ProjectiveQpeAdaptiveResourceArtifactRequest,
) {
  const r = structuredClone(input),
    d = r.policy.fixedPlanMenu.deadline,
    l = d.ledger,
    scope = 'verified-finite-projective-QPE-pathwise-resource-restart-lookup' as const;
  if (
    !Number.isSafeInteger(r.maximumReachableRows) ||
    r.maximumReachableRows < 1 ||
    r.maximumReachableRows > 100000
  )
    throw new RangeError('Invalid pathwise restart lookup bound');
  const proof = certifyProjectiveQpeAdaptiveResourcePolicy(r.policy),
    replay = verifyProjectiveQpeAdaptiveResourcePolicy(r.policy, proof, r.maxIndependentWork);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'projective-QPE-pathwise-resource-lookup-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    plans = c.fixedPlanProof.certificate.rows,
    width = r.policy.maximumQubitTicks + 1;
  const root: State = {
    remainingAttempts: d.maximumAttempts,
    remainingTicks: d.deadlineTicks,
    remainingQubitTicks: r.policy.maximumQubitTicks,
  };
  const key = (x: State) =>
    x.remainingAttempts + ':' + x.remainingTicks + ':' + x.remainingQubitTicks;
  const pending = [root],
    seen = new Set([key(root)]),
    rows = [];
  const volume = (x: { ticks: number; physicalQubits: number }) =>
    BigInt(x.ticks) * BigInt(x.physicalQubits);
  for (const state of pending) {
    const layer = c.table[state.remainingAttempts - 1]!,
      ix = state.remainingTicks * width + state.remainingQubitTicks,
      value = layer.values[ix]!,
      choice = layer.selectedPlanIndices[ix];
    if (choice === undefined) throw new Error('Incomplete original resource lookup state');
    if (choice === null) {
      if (BigInt(value.numerator) !== 0n)
        throw new Error('Stop lookup must have zero qualification');
      rows.push({
        state,
        value,
        action: 'withhold-no-qualified-success' as const,
        planIndex: null,
        filterIds: [],
        qualifiedCompletionTicks: null,
        qualifiedQubitTicks: null,
        qualifiedWithinDeadline: false,
        qualifiedWithinVolume: false,
        failures: [],
      });
      continue;
    }
    const plan = plans[choice]!,
      p = plan.proof.certificate,
      prefix: bigint[] = [];
    let full = volume(l.preparation);
    for (const i of plan.order) {
      full += volume(l.filters[i]!.resources);
      prefix.push(full);
    }
    full += volume(l.phaseEstimation);
    prefix.push(full);
    const failures = [];
    for (let i = 0; i < p.attemptFailures.length; i++) {
      const f = p.attemptFailures[i]!,
        v = prefix[i]!,
        positive = BigInt(f.probability.numerator) > 0n;
      if (positive && v > BigInt(state.remainingQubitTicks))
        throw new Error('Selected original action exceeds hard pathwise volume');
      const next =
        positive && f.ticks <= state.remainingTicks && state.remainingAttempts > 1
          ? {
              remainingAttempts: state.remainingAttempts - 1,
              remainingTicks: state.remainingTicks - f.ticks,
              remainingQubitTicks: state.remainingQubitTicks - Number(v),
            }
          : null;
      const action = !positive
        ? ('zero-probability' as const)
        : f.ticks > state.remainingTicks
          ? ('withhold-deadline' as const)
          : next
            ? ('restart' as const)
            : ('withhold-attempt-budget' as const);
      failures.push({
        stageId: f.stageId,
        ticks: f.ticks,
        qubitTicks: String(v),
        probability: f.probability,
        action,
        next,
      });
      if (next && !seen.has(key(next))) {
        if (pending.length >= r.maximumReachableRows)
          return {
            status: 'projective-QPE-resource-lookup-cap-withheld' as const,
            scope,
            certificate: null,
          };
        seen.add(key(next));
        pending.push(next);
      }
    }
    const qualifiedWithinVolume = full <= BigInt(state.remainingQubitTicks);
    if (BigInt(p.attemptQualifiedProbability.numerator) > 0n && !qualifiedWithinVolume)
      throw new Error('Selected original qualified outcome exceeds hard pathwise volume');
    rows.push({
      state,
      value,
      action: 'start-declared-plan' as const,
      planIndex: choice,
      filterIds: plan.order.map((i) => l.filters[i]!.id),
      qualifiedCompletionTicks: p.attemptQualifiedTicks,
      qualifiedQubitTicks: String(full),
      qualifiedWithinDeadline: p.attemptQualifiedTicks <= state.remainingTicks,
      qualifiedWithinVolume,
      failures,
    });
  }
  rows.sort(
    (a, b) =>
      a.state.remainingAttempts - b.state.remainingAttempts ||
      a.state.remainingTicks - b.state.remainingTicks ||
      a.state.remainingQubitTicks - b.state.remainingQubitTicks,
  );
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, root, rows, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-projective-QPE-resource-restart-artifact' as const,
    scope,
    certificate: {
      artifactDigest,
      policyProof: proof,
      independentPolicyReplay: replay,
      root,
      rows,
      maximumJointSuccess: replay.certificate.maximumJointSuccess,
      minimumJointSuccessEstablished: replay.certificate.minimumJointSuccessEstablished,
      hardPathwiseQubitTickCapEstablished: true as const,
      hardwareExecuted: false as const,
    },
  };
}
