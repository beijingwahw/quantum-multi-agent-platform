import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  certifyMonitoredSurfacePhaseParityProtocol,
  type MonitoredSurfacePhaseParityProtocolRequest,
} from './monitored-surface-phase-parity-protocol.js';
import { verifyMonitoredSurfacePhaseParityProtocol } from './monitored-surface-phase-parity-protocol-replay.js';
export interface MonitoredSurfaceLinearParityOptimizationRequest {
  readonly model: Omit<MonitoredSurfacePhaseParityProtocolRequest, 'aliceParityMasks'>;
  readonly maximumBits: number;
  readonly maximumSubspaces: number;
  readonly maximumAggregatePopulation: number;
}
/** Complete finite linear one-way parity protocol optimization. Equivalent
 * invertible recodings of the same binary row space are one candidate. */
export function optimizeMonitoredSurfaceLinearParity(
  input: MonitoredSurfaceLinearParityOptimizationRequest,
) {
  const r = structuredClone(input),
    model = r.model,
    alice = model.edges.flatMap((e, i) => (e.observer === 'alice' ? [i] : [])),
    n = alice.length,
    scope = 'complete-finite-one-way-linear-monitored-phase-parity-optimization' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 6 ||
    !safe(r.maximumBits, 0, n) ||
    !safe(r.maximumSubspaces, 1, 10000) ||
    !safe(r.maximumAggregatePopulation, 1, 10000000)
  )
    throw new RangeError('Invalid complete finite parity optimization caps');
  const base = certifyMonitoredSurfacePhaseParityProtocol({ ...model, aliceParityMasks: [] });
  if (!base.certificate)
    return { status: 'monitored-linear-base-proof-withheld' as const, scope, certificate: null };
  const population = base.certificate.population,
    A = boundedComplexRational(model.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => x.n * y.d - y.n * x.d;
  // RREF with low-bit pivots. Adding a vector gives the unique row-space form.
  function extend(basis: number[], vector: number) {
    let x = vector;
    for (const row of basis) {
      const pivot = row & -row;
      if ((x & pivot) !== 0) x ^= row;
    }
    if (x === 0) return null;
    const pivot = x & -x;
    return [...basis.map((row) => ((row & pivot) !== 0 ? row ^ x : row)), x].sort(
      (a, b) => (a & -a) - (b & -b),
    );
  }
  const bases: number[][] = [[]],
    seen = new Set(['']);
  for (const basis of bases) {
    if (basis.length === r.maximumBits) continue;
    for (let x = 1; x < 2 ** n; x++) {
      const next = extend(basis, x);
      if (!next) continue;
      const k = next.join(',');
      if (seen.has(k)) continue;
      if (
        bases.length === r.maximumSubspaces ||
        BigInt(bases.length + 1) * BigInt(population) > BigInt(r.maximumAggregatePopulation)
      )
        return {
          status: 'monitored-linear-subspace-population-withheld' as const,
          scope,
          certificate: null,
        };
      seen.add(k);
      bases.push(next);
    }
  }
  if (BigInt(bases.length) * BigInt(population) > BigInt(r.maximumAggregatePopulation))
    return {
      status: 'monitored-linear-subspace-population-withheld' as const,
      scope,
      certificate: null,
    };
  const compare = (a: number[], b: number[]) => {
    if (a.length !== b.length) return a.length - b.length;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return 0;
  };
  bases.sort(compare);
  const rows = [];
  let best: { basis: number[]; success: ReturnType<typeof f> } | null = null;
  try {
    for (const basis of bases) {
      const masks = basis.map((x) => alice.filter((_, i) => (x & (1 << i)) !== 0)),
        req = { ...model, aliceParityMasks: masks },
        proof = certifyMonitoredSurfacePhaseParityProtocol(req),
        replay = verifyMonitoredSurfacePhaseParityProtocol(req, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'monitored-linear-candidate-proof-withheld' as const,
          scope,
          certificate: null,
        };
      const success = f(replay.certificate.phaseSuccess);
      if (!best || cmp(success, best.success) > 0n) best = { basis, success };
      rows.push({ basis, masks, proof, replay });
    }
    if (!best) throw new Error('Complete finite linear parity population invariant');
    const bestBasis = best.basis;
    const selected = rows.find((x) => JSON.stringify(x.basis) === JSON.stringify(bestBasis))!;
    return {
      status: 'certified-optimal-monitored-surface-linear-parity-protocol' as const,
      scope,
      certificate: {
        rows,
        selectedBasis: best.basis,
        selectedParityMasks: selected.masks,
        maximumPhaseSuccess: selected.replay.certificate.phaseSuccess,
        conditionalModelBellFidelity: selected.replay.certificate.conditionalModelBellFidelity,
        completeLinearOneWayOptimalityEstablished: true as const,
        arbitraryNonlinearInteractiveOptimalityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-linear-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
