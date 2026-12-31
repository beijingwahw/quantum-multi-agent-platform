import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyMonitoredSurfacePhaseParityProtocol } from './monitored-surface-phase-parity-protocol-replay.js';
import type {
  MonitoredSurfaceLinearParityOptimizationRequest,
  optimizeMonitoredSurfaceLinearParity,
} from './monitored-surface-linear-parity-optimization.js';
export type MonitoredSurfaceLinearParityOptimizationReport = ReturnType<
  typeof optimizeMonitoredSurfaceLinearParity
>;
/** Independently generate RREF pivot sets and free coefficient assignments,
 * checking complete declared linear row-space protocol optimality. */
export function verifyMonitoredSurfaceLinearParity(
  input: MonitoredSurfaceLinearParityOptimizationRequest,
  claimed: MonitoredSurfaceLinearParityOptimizationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    model = r.model,
    alice = model.edges.flatMap((e, i) => (e.observer === 'alice' ? [i] : [])),
    n = alice.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 6 ||
    !safe(r.maximumBits, 0, n) ||
    !safe(r.maximumSubspaces, 1, 10000) ||
    !safe(r.maximumAggregatePopulation, 1, 10000000)
  )
    throw new RangeError('Invalid complete linear parity replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(model.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    map = new Map(c.rows.map((x) => [x.basis.join(','), x])),
    compare = (a: number[], b: number[]) => {
      if (a.length !== b.length) return a.length - b.length;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      return 0;
    };
  if (map.size !== c.rows.length || map.size > r.maximumSubspaces)
    return mismatch('declared subspace population differs');
  try {
    let count = 0,
      aggregate = 0n,
      best: { basis: number[]; success: SignedRational } | null = null;
    for (let pivotMask = 0; pivotMask < 2 ** n; pivotMask++) {
      const pivots = Array.from({ length: n }, (_, i) => i).filter(
        (i) => (pivotMask & (1 << i)) !== 0,
      );
      if (pivots.length > r.maximumBits) continue;
      const free = pivots.flatMap((pivot, row) =>
        Array.from({ length: n }, (_, i) => i)
          .filter((i) => i > pivot && (pivotMask & (1 << i)) === 0)
          .map((col) => ({ row, col })),
      );
      for (let bits = 0; bits < 2 ** free.length; bits++) {
        if (++count > r.maximumSubspaces) return mismatch('complete RREF population exceeds cap');
        const basis = pivots.map((i) => 1 << i);
        for (const [i, entry] of free.entries())
          if ((bits & (1 << i)) !== 0) basis[entry.row] = basis[entry.row]! | (1 << entry.col);
        const row = map.get(basis.join(','));
        if (!row) return mismatch('missing canonical linear row space');
        const masks = basis.map((x) => alice.filter((_, i) => (x & (1 << i)) !== 0));
        if (JSON.stringify(masks) !== JSON.stringify(row.masks))
          return mismatch('parity basis mask differs');
        const v = verifyMonitoredSurfacePhaseParityProtocol(
          { ...model, aliceParityMasks: masks },
          row.proof,
        );
        if (
          !v.certificate ||
          Object.is(row.proof.certificate, null) ||
          JSON.stringify(v) !== JSON.stringify(row.replay)
        )
          return mismatch('phase posterior replay differs');
        aggregate += BigInt(row.proof.certificate.population);
        if (aggregate > BigInt(r.maximumAggregatePopulation))
          return mismatch('aggregate model population exceeds cap');
        const success = f(v.certificate.phaseSuccess);
        if (
          !best ||
          cmp(success, best.success) > 0n ||
          (cmp(success, best.success) === 0n && compare(basis, best.basis) < 0)
        )
          best = { basis, success };
      }
    }
    if (!best || count !== map.size) return mismatch('complete linear row-space census differs');
    const selected = map.get(best.basis.join(','))!;
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedBasis,
        c.selectedParityMasks,
        c.maximumPhaseSuccess,
        c.conditionalModelBellFidelity,
        c.completeLinearOneWayOptimalityEstablished,
        c.arbitraryNonlinearInteractiveOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-optimal-monitored-surface-linear-parity-protocol',
        'complete-finite-one-way-linear-monitored-phase-parity-optimization',
        best.basis,
        selected.masks,
        serializeSignedRational(best.success),
        selected.replay.certificate.conditionalModelBellFidelity,
        true,
        false,
        false,
      ])
    )
      return mismatch('strongest finite linear transcript or scope differs');
    return {
      status: 'verified-optimal-monitored-surface-linear-parity-protocol' as const,
      certificate: {
        selectedParityMasks: selected.masks,
        maximumPhaseSuccess: serializeSignedRational(best.success),
        conditionalModelBellFidelity: selected.replay.certificate.conditionalModelBellFidelity,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-linear-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
