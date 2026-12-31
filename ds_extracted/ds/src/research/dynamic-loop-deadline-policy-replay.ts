import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  certifyDynamicLoopMappingDeadlineDistribution,
  type DynamicLoopMappingDeadlineDistributionRequest,
} from './dynamic-loop-mapping-deadline-distribution.js';
import { verifyDynamicLoopMappingDeadlineDistribution } from './dynamic-loop-mapping-deadline-distribution-replay.js';
import type {
  DynamicLoopDeadlinePolicyRequest,
  optimizeDynamicLoopDeadlinePolicy,
} from './dynamic-loop-deadline-policy.js';
export type DynamicLoopDeadlinePolicyReport = ReturnType<typeof optimizeDynamicLoopDeadlinePolicy>;
/** Independently enumerate the complete policy product recursively in
 * reverse slot order, materialize every declared repair choice and replay
 * exact finite joint deadline distribution. Verify objective and ties
 * against the complete population. */
export function verifyDynamicLoopDeadlinePolicy(
  input: DynamicLoopDeadlinePolicyRequest,
  claimed: DynamicLoopDeadlinePolicyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxRationalBits),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maxPolicies, 1, 128) ||
    !safe(r.maxTotalOutcomeTransitions, 1, 10_000_000) ||
    !safe(r.maxOutcomeTransitionsPerPolicy, 1, 2_000_000) ||
    !safe(r.representatives.length, 1, 12)
  )
    throw new RangeError('Invalid deadline policy replay budget');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    slots = r.representatives.flatMap((rep) => rep.outcomes);
  if (
    slots.length < 1 ||
    slots.some(
      (x) =>
        !['continue', 'exit'].includes(x.disposition) ||
        x.alternatives.length < 1 ||
        x.alternatives.length > 16 ||
        new Set(x.alternatives.map((y) => y.id)).size !== x.alternatives.length ||
        x.alternatives.some(
          (a) => !a.id || (a.nextRepresentativeId === null) !== (x.disposition === 'exit'),
        ),
    )
  )
    throw new RangeError('Invalid deadline policy alternatives or disposition');
  let count = 1;
  for (const x of slots) {
    count *= x.alternatives.length;
    if (count > r.maxPolicies) return mismatch('policy census exceeds cap');
  }
  if (
    count * r.maxOutcomeTransitionsPerPolicy > r.maxTotalOutcomeTransitions ||
    c.policyCount !== count ||
    c.rows.length !== count
  )
    return mismatch('complete policy/work budget differs');
  const f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    threshold = f(r.minimumJointSuccess),
    cmp = (a: typeof threshold, b: typeof threshold) => a.n * b.d - b.n * a.d;
  if (threshold.n < 0n || threshold.n > threshold.d)
    throw new RangeError('Invalid minimum joint success');
  const selection = Array.from({ length: slots.length }, () => 0),
    requests: DynamicLoopMappingDeadlineDistributionRequest[] = [];
  function materialize(indices: readonly number[]): DynamicLoopMappingDeadlineDistributionRequest {
    let i = 0;
    const representatives = r.representatives.map((rep) => ({
      id: rep.id,
      layout: rep.layout,
      bodySwaps: rep.bodySwaps,
      outcomes: rep.outcomes.map((o) => {
        const a = o.alternatives[indices[i++]!]!;
        return {
          id: o.id,
          probability: o.probability,
          bodyOutputLayout: o.bodyOutputLayout,
          nextRepresentativeId: a.nextRepresentativeId,
          repair: a.repair,
        };
      }),
    }));
    return {
      model: {
        qubits: r.qubits,
        edges: r.edges,
        exitLayout: r.exitLayout,
        initial: r.initial,
        maxRationalBits: r.maxRationalBits,
        representatives,
      },
      maximumIterations: r.maximumIterations,
      maximumSwaps: r.maximumSwaps,
      maxActiveStates: r.maxActiveStatesPerPolicy,
      maxOutcomeTransitions: r.maxOutcomeTransitionsPerPolicy,
    };
  }
  type Winner = {
    index: number;
    selection: number[];
    success: typeof threshold;
    overflow: typeof threshold;
  };
  const progress: { best: Winner | null; at: number; failed: boolean } = {
    best: null,
    at: 0,
    failed: false,
  };
  function visit(slot: number) {
    if (slot < 0) {
      const req = materialize(selection),
        proof = certifyDynamicLoopMappingDeadlineDistribution(req),
        v = verifyDynamicLoopMappingDeadlineDistribution(req, proof);
      if (!v.certificate) {
        progress.failed = true;
        return;
      }
      const success = f(v.certificate.exitWithinDeadlineAndSwapBudget),
        overflow = f(v.certificate.overflowSwapBudget),
        row = c.rows[progress.at]!;
      if (
        JSON.stringify([row.selection, row.success, row.overflow, row.unfinished]) !==
        JSON.stringify([
          selection,
          v.certificate.exitWithinDeadlineAndSwapBudget,
          v.certificate.overflowSwapBudget,
          v.certificate.unfinishedWithinSwapBudget,
        ])
      ) {
        progress.failed = true;
        return;
      }
      requests.push(req);
      if (
        !progress.best ||
        cmp(success, progress.best.success) > 0n ||
        (cmp(success, progress.best.success) === 0n && cmp(overflow, progress.best.overflow) < 0n)
      )
        progress.best = { index: progress.at, selection: [...selection], success, overflow };
      progress.at++;
      return;
    }
    for (let i = 0; i < slots[slot]!.alternatives.length; i++) {
      selection[slot] = i;
      visit(slot - 1);
      if (progress.failed) return;
    }
  }
  try {
    visit(slots.length - 1);
    if (progress.failed || progress.at !== count || !progress.best)
      return mismatch('independent complete deadline policy census differs');
    const winner: {
        index: number;
        selection: number[];
        success: typeof threshold;
        overflow: typeof threshold;
      } = progress.best,
      req = requests[winner.index]!,
      v = verifyDynamicLoopMappingDeadlineDistribution(req, c.selectedProof);
    if (
      !v.certificate ||
      JSON.stringify([
        c.selectedAlternativeIndices,
        c.selectedRequest,
        c.maximumJointSuccess,
        c.selectedOverflow,
        c.minimumSuccessEstablished,
        c.completePolicyOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          winner.selection,
          req,
          v.certificate.exitWithinDeadlineAndSwapBudget,
          v.certificate.overflowSwapBudget,
          cmp(winner.success, threshold) >= 0n,
          true,
          false,
        ]) ||
      cmp(f(v.certificate.exitWithinDeadlineAndSwapBudget), winner.success) !== 0n ||
      cmp(f(v.certificate.overflowSwapBudget), winner.overflow) !== 0n
    )
      return mismatch('selected optimum or deadline policy scope differs');
    return {
      status: 'verified-optimal-dynamic-loop-deadline-policy' as const,
      certificate: {
        selectedAlternativeIndices: winner.selection,
        maximumJointSuccess: c.maximumJointSuccess,
        minimumSuccessEstablished: c.minimumSuccessEstablished,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-deadline-policy-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
