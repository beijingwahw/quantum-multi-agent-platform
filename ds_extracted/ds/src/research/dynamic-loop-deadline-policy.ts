import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type { DynamicLoopMappingPolicyRequest } from './dynamic-loop-mapping-policy.js';
import type { DynamicLoopMappingRewardRequest } from './dynamic-loop-mapping-reward.js';
import {
  certifyDynamicLoopMappingDeadlineDistribution,
  type DynamicLoopMappingDeadlineDistributionRequest,
} from './dynamic-loop-mapping-deadline-distribution.js';
import { verifyDynamicLoopMappingDeadlineDistribution } from './dynamic-loop-mapping-deadline-distribution-replay.js';
export interface DynamicLoopDeadlinePolicyRequest extends Omit<
  DynamicLoopMappingPolicyRequest,
  'maxPolicies' | 'maxWork' | 'maximumExpectedIterations'
> {
  readonly maxPolicies: number;
  readonly maxTotalOutcomeTransitions: number;
  readonly maximumIterations: number;
  readonly maximumSwaps: number;
  readonly maxActiveStatesPerPolicy: number;
  readonly maxOutcomeTransitionsPerPolicy: number;
  readonly minimumJointSuccess: { readonly numerator: string; readonly denominator: string };
}
/** Optimize finite joint deadline/SWAP success probability over all
 * declared stationary mapping-repair policies. A policy cannot alter exit
 * versus continue semantics. Secondary objective minimizes overflow mass.
 * Total worst-case transition budget prevents incomplete policy census. */
export function optimizeDynamicLoopDeadlinePolicy(input: DynamicLoopDeadlinePolicyRequest) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxRationalBits),
    scope = 'complete-finite-dynamic-loop-joint-deadline-policy-optimum' as const,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maxPolicies, 1, 128) ||
    !safe(r.maxTotalOutcomeTransitions, 1, 10_000_000) ||
    !safe(r.maxOutcomeTransitionsPerPolicy, 1, 2_000_000) ||
    !safe(r.representatives.length, 1, 12)
  )
    throw new RangeError('Invalid finite loop deadline policy budget');
  const slots = r.representatives.flatMap((rep) => rep.outcomes);
  if (
    slots.length < 1 ||
    slots.some((x) => {
      const disposition = x.disposition;
      return (
        !['continue', 'exit'].includes(disposition) ||
        x.alternatives.length < 1 ||
        x.alternatives.length > 16 ||
        new Set(x.alternatives.map((a) => a.id)).size !== x.alternatives.length ||
        x.alternatives.some(
          (a) => !a.id || (a.nextRepresentativeId === null) !== (disposition === 'exit'),
        )
      );
    })
  )
    throw new RangeError('Invalid deadline policy alternatives or disposition');
  let count = 1;
  for (const x of slots) {
    count *= x.alternatives.length;
    if (count > r.maxPolicies)
      return {
        status: 'dynamic-loop-deadline-policy-budget-withheld' as const,
        scope,
        certificate: null,
      };
  }
  if (count * r.maxOutcomeTransitionsPerPolicy > r.maxTotalOutcomeTransitions)
    return {
      status: 'dynamic-loop-deadline-policy-work-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    threshold = f(r.minimumJointSuccess);
  if (threshold.n < 0n || threshold.n > threshold.d)
    throw new RangeError('Invalid minimum joint loop success probability');
  const cmp = (a: typeof threshold, b: typeof threshold) => a.n * b.d - b.n * a.d,
    rows = [];
  let best: {
    selection: number[];
    success: typeof threshold;
    overflow: typeof threshold;
    request: DynamicLoopMappingDeadlineDistributionRequest;
    proof: ReturnType<typeof certifyDynamicLoopMappingDeadlineDistribution>;
  } | null = null;
  try {
    for (let k = 0; k < count; k++) {
      let z = k;
      const selection = slots.map((o) => {
        const i = z % o.alternatives.length;
        z = Math.floor(z / o.alternatives.length);
        return i;
      });
      let at = 0;
      const representatives: DynamicLoopMappingRewardRequest['representatives'] =
        r.representatives.map((rep) => ({
          id: rep.id,
          layout: rep.layout,
          bodySwaps: rep.bodySwaps,
          outcomes: rep.outcomes.map((o) => {
            const a = o.alternatives[selection[at++]!]!;
            return {
              id: o.id,
              probability: o.probability,
              bodyOutputLayout: o.bodyOutputLayout,
              nextRepresentativeId: a.nextRepresentativeId,
              repair: a.repair,
            };
          }),
        }));
      const model = {
          qubits: r.qubits,
          edges: r.edges,
          exitLayout: r.exitLayout,
          initial: r.initial,
          maxRationalBits: r.maxRationalBits,
          representatives,
        },
        request = {
          model,
          maximumIterations: r.maximumIterations,
          maximumSwaps: r.maximumSwaps,
          maxActiveStates: r.maxActiveStatesPerPolicy,
          maxOutcomeTransitions: r.maxOutcomeTransitionsPerPolicy,
        },
        proof = certifyDynamicLoopMappingDeadlineDistribution(request),
        v = verifyDynamicLoopMappingDeadlineDistribution(request, proof);
      if (!v.certificate)
        return {
          status: 'dynamic-loop-deadline-policy-row-withheld' as const,
          scope,
          certificate: null,
        };
      const success = f(v.certificate.exitWithinDeadlineAndSwapBudget),
        overflow = f(v.certificate.overflowSwapBudget);
      rows.push({
        selection,
        success: serializeSignedRational(success),
        overflow: serializeSignedRational(overflow),
        unfinished: v.certificate.unfinishedWithinSwapBudget,
      });
      if (
        !best ||
        cmp(success, best.success) > 0n ||
        (cmp(success, best.success) === 0n && cmp(overflow, best.overflow) < 0n)
      )
        best = { selection, success, overflow, request, proof };
    }
    if (!best) throw new Error('Complete deadline policy population empty');
    return {
      status: 'certified-optimal-dynamic-loop-deadline-policy' as const,
      scope,
      certificate: {
        policyCount: count,
        rows,
        selectedAlternativeIndices: best.selection,
        selectedRequest: best.request,
        selectedProof: best.proof,
        maximumJointSuccess: serializeSignedRational(best.success),
        selectedOverflow: serializeSignedRational(best.overflow),
        minimumSuccessEstablished: cmp(best.success, threshold) >= 0n,
        completePolicyOptimalityEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dynamic-loop-deadline-policy-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
