import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyMonitoredSurfaceLinearParity } from './monitored-surface-linear-parity-optimization-replay.js';
import type {
  MonitoredSurfaceLayoutCommunicationCostRequest,
  certifyMonitoredSurfaceLayoutCommunicationCost,
} from './monitored-surface-layout-communication-cost.js';
export type MonitoredSurfaceLayoutCommunicationCostReport = ReturnType<
  typeof certifyMonitoredSurfaceLayoutCommunicationCost
>;
/** Independently replay complete per-layout subspace populations, reconstruct
 * the budget curve by rational weighted layout-conditional products, and
 * verify the first threshold crossing. */
export function verifyMonitoredSurfaceLayoutCommunicationCost(
  input: MonitoredSurfaceLayoutCommunicationCostRequest,
  claimed: MonitoredSurfaceLayoutCommunicationCostReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
    throw new RangeError('Invalid layout communication replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    target = f(r.targetFidelity),
    weights = r.layouts.map((x) => f(x.probability));
  if (
    target.n * 2n <= target.d ||
    target.n > target.d ||
    weights.some((x) => x.n < 0n || x.n > x.d) ||
    cmp(weights.reduce(A.add, zero), one) !== 0n
  )
    throw new RangeError('Invalid replay layout probability or target');
  if (
    BigInt(r.layouts.length) * BigInt(r.maximumPopulationPerLayout) >
      BigInt(r.maximumAggregatePopulation) ||
    c.layouts.length !== r.layouts.length ||
    c.curve.length !== r.maximumBits + 1
  )
    return mismatch('layout or aggregate population differs');
  try {
    const compare = (x: number[], y: number[]) => {
      if (x.length !== y.length) return x.length - y.length;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
      return 0;
    };
    for (const [i, x] of r.layouts.entries()) {
      const row = c.layouts[i]!,
        req = {
          model: x.model,
          maximumBits: Math.min(
            r.maximumBits,
            x.model.edges.filter((e) => e.observer === 'alice').length,
          ),
          maximumSubspaces: r.maximumSubspacesPerLayout,
          maximumAggregatePopulation: r.maximumPopulationPerLayout,
        },
        v = verifyMonitoredSurfaceLinearParity(req, row.proof);
      if (row.id !== x.id || !v.certificate || JSON.stringify(v) !== JSON.stringify(row.replay))
        return mismatch('public layout linear protocol proof differs');
    }
    const curve = [];
    let minimum: number | null = null;
    for (let bits = 0; bits <= r.maximumBits; bits++) {
      let mean = zero;
      const selected = [];
      for (const [i, item] of c.layouts.entries()) {
        const rows = item.proof.certificate.rows.filter((x) => x.basis.length <= bits),
          best = rows.reduce((a, b) => {
            const delta = cmp(
              f(b.replay.certificate.conditionalModelBellFidelity),
              f(a.replay.certificate.conditionalModelBellFidelity),
            );
            return delta > 0n || (delta === 0n && compare(b.basis, a.basis) < 0) ? b : a;
          });
        const fidelity = f(best.replay.certificate.conditionalModelBellFidelity);
        mean = A.add(mean, A.mul(weights[i]!, fidelity));
        selected.push({
          id: item.id,
          basis: best.basis,
          parityMasks: best.masks,
          conditionalModelBellFidelity: serializeSignedRational(fidelity),
        });
      }
      if (minimum === null && cmp(mean, target) >= 0n) minimum = bits;
      curve.push({ bits, selected, layoutAveragedFidelity: serializeSignedRational(mean) });
    }
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.curve,
        c.minimumBits,
        c.targetAttainableWithinDeclaredBudget,
        c.completeFiniteLinearProtocolCostEstablished,
        c.arbitraryNonlinearInteractiveCostEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-monitored-layout-linear-communication-cost',
        'exact-declared-public-layout-finite-linear-communication-cost',
        curve,
        minimum,
        minimum !== null,
        true,
        false,
        false,
      ])
    )
      return mismatch('layout averaged budget curve or threshold crossing differs');
    return {
      status: 'verified-monitored-layout-linear-communication-cost' as const,
      certificate: {
        minimumBits: minimum,
        curve: curve.map((x) => ({
          bits: x.bits,
          layoutAveragedFidelity: x.layoutAveragedFidelity,
        })),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-layout-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
