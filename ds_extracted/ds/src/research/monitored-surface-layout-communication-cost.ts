import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizeMonitoredSurfaceLinearParity,
  type MonitoredSurfaceLinearParityOptimizationRequest,
} from './monitored-surface-linear-parity-optimization.js';
import { verifyMonitoredSurfaceLinearParity } from './monitored-surface-linear-parity-optimization-replay.js';
export interface MonitoredSurfaceLayoutCommunicationCostRequest {
  readonly layouts: ReadonlyArray<{
    readonly id: string;
    readonly probability: { readonly numerator: string; readonly denominator: string };
    readonly model: MonitoredSurfaceLinearParityOptimizationRequest['model'];
  }>;
  readonly maximumBits: number;
  readonly maximumSubspacesPerLayout: number;
  readonly maximumPopulationPerLayout: number;
  readonly maximumAggregatePopulation: number;
  readonly targetFidelity: { readonly numerator: string; readonly denominator: string };
  readonly maxRationalBits: number;
}
/** Exact finite public-layout averaged one-way linear communication cost.
 * Choose the best allowed parity subspace separately on each public layout;
 * average the products of per-layout spin and phase probabilities. */
export function certifyMonitoredSurfaceLayoutCommunicationCost(
  input: MonitoredSurfaceLayoutCommunicationCostRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-declared-public-layout-finite-linear-communication-cost' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.layouts.length, 1, 32) ||
    !safe(r.maximumBits, 0, 6) ||
    !safe(r.maximumSubspacesPerLayout, 1, 10000) ||
    !safe(r.maximumPopulationPerLayout, 1, 10000000) ||
    !safe(r.maximumAggregatePopulation, 1, 100000000) ||
    new Set(r.layouts.map((x) => x.id)).size !== r.layouts.length ||
    r.layouts.some((x) => !x.id)
  )
    throw new RangeError('Invalid finite public layout communication caps');
  if (
    BigInt(r.layouts.length) * BigInt(r.maximumPopulationPerLayout) >
    BigInt(r.maximumAggregatePopulation)
  )
    return {
      status: 'monitored-layout-aggregate-population-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    target = f(r.targetFidelity),
    weights = r.layouts.map((x) => f(x.probability));
  if (
    target.n * 2n <= target.d ||
    target.n > target.d ||
    weights.some((x) => x.n < 0n || x.n > x.d) ||
    cmp(weights.reduce(A.add, zero), one) !== 0n
  )
    throw new RangeError('Invalid layout distribution or fidelity target');
  try {
    const layouts = [];
    for (const x of r.layouts) {
      const req = {
          model: x.model,
          maximumBits: Math.min(
            r.maximumBits,
            x.model.edges.filter((e) => e.observer === 'alice').length,
          ),
          maximumSubspaces: r.maximumSubspacesPerLayout,
          maximumAggregatePopulation: r.maximumPopulationPerLayout,
        },
        proof = optimizeMonitoredSurfaceLinearParity(req),
        replay = verifyMonitoredSurfaceLinearParity(req, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'monitored-layout-linear-proof-withheld' as const,
          scope,
          certificate: null,
        };
      layouts.push({ id: x.id, proof, replay });
    }
    const curve = [];
    let minimumBits: number | null = null;
    for (let bits = 0; bits <= r.maximumBits; bits++) {
      let mean = zero;
      const selected = [];
      for (const [i, item] of layouts.entries()) {
        const best = item.proof.certificate.rows
            .filter((x) => x.basis.length <= bits)
            .reduce((a, b) =>
              cmp(
                f(b.replay.certificate.conditionalModelBellFidelity),
                f(a.replay.certificate.conditionalModelBellFidelity),
              ) > 0n
                ? b
                : a,
            ),
          fidelity = f(best.replay.certificate.conditionalModelBellFidelity);
        mean = A.add(mean, A.mul(weights[i]!, fidelity));
        selected.push({
          id: item.id,
          basis: best.basis,
          parityMasks: best.masks,
          conditionalModelBellFidelity: serializeSignedRational(fidelity),
        });
      }
      if (minimumBits === null && cmp(mean, target) >= 0n) minimumBits = bits;
      curve.push({ bits, selected, layoutAveragedFidelity: serializeSignedRational(mean) });
    }
    return {
      status: 'certified-monitored-layout-linear-communication-cost' as const,
      scope,
      certificate: {
        layouts,
        curve,
        minimumBits,
        targetAttainableWithinDeclaredBudget: minimumBits !== null,
        completeFiniteLinearProtocolCostEstablished: true as const,
        arbitraryNonlinearInteractiveCostEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-layout-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
