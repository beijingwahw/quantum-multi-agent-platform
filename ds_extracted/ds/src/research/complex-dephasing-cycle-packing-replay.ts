import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyComplexDephasingCyclePenalty } from './complex-dephasing-cycle-penalty-replay.js';
import type {
  ComplexDephasingCyclePackingRequest,
  certifyComplexDephasingCyclePacking,
} from './complex-dephasing-cycle-packing.js';
export type ComplexDephasingCyclePackingReport = ReturnType<
  typeof certifyComplexDephasingCyclePacking
>;
/** Independently enumerate every feasible subset (no occupancy-state merging),
 * reconstruct cycle edge masks and verify the strongest declared penalty. */
export function verifyComplexDephasingCyclePacking(
  input: ComplexDephasingCyclePackingRequest,
  claimed: ComplexDephasingCyclePackingReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.weightedCorrelation.length;
  if (
    !Number.isSafeInteger(r.maximumPackingWork) ||
    r.maximumPackingWork < 1 ||
    r.maximumPackingWork > 10000000 ||
    r.candidateCycles.length > 20
  )
    throw new RangeError('Invalid cycle packing replay budget');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxIntegerBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    request = (edgeDisjointCycles: ReadonlyArray<readonly number[]>) => ({
      weightedCorrelation: r.weightedCorrelation,
      maxIntegerBits: r.maxIntegerBits,
      edgeDisjointCycles,
    });
  const base = verifyComplexDephasingCyclePenalty(request([]), c.baseProof);
  if (!base.certificate || r.candidateCycles.length !== c.candidates.length)
    return mismatch('base or candidate population differs');
  try {
    const candidates: Array<{ mask: bigint; weight: SignedRational }> = [];
    for (const [i, cycle] of r.candidateCycles.entries()) {
      const x = c.candidates[i]!,
        v = verifyComplexDephasingCyclePenalty(request([cycle]), x.proof);
      if (
        !v.certificate ||
        JSON.stringify([v, v.certificate.totalCyclePenalty]) !==
          JSON.stringify([x.replay, x.penalty])
      )
        return mismatch('candidate cycle evidence differs');
      let mask = 0n;
      for (let j = 0; j < cycle.length; j++) {
        const u = cycle[j]!,
          w = cycle[(j + 1) % cycle.length]!;
        mask |= 1n << BigInt((u < w ? u : w) * n + (u < w ? w : u));
      }
      if (mask.toString() !== x.edgeMask) return mismatch('candidate edge mask differs');
      candidates.push({ mask, weight: parse(x.penalty) });
    }
    let best = { selection: 0n, weight: zero },
      work = 0;
    const state = { exhausted: false };
    function walk(i: number, mask: bigint, selection: bigint, weight: SignedRational) {
      if (state.exhausted) return;
      if (i === candidates.length) {
        if (
          cmp(weight, best.weight) > 0n ||
          (cmp(weight, best.weight) === 0n && selection < best.selection)
        )
          best = { selection, weight };
        return;
      }
      if (++work > r.maximumPackingWork) {
        state.exhausted = true;
        return;
      }
      walk(i + 1, mask, selection, weight);
      const x = candidates[i]!;
      if ((mask & x.mask) === 0n)
        walk(i + 1, mask | x.mask, selection | (1n << BigInt(i)), A.add(weight, x.weight));
    }
    walk(0, 0n, 0n, zero);
    if (state.exhausted)
      return { status: 'packing-replay-work-withheld' as const, certificate: null };
    const selected = r.candidateCycles.flatMap((_, i) =>
        (best.selection & (1n << BigInt(i))) !== 0n ? [i] : [],
      ),
      replay = verifyComplexDephasingCyclePenalty(
        request(selected.map((i) => r.candidateCycles[i]!)),
        c.selectedProof,
      );
    if (
      !replay.certificate ||
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedCandidateIndices,
        c.selectedReplay,
        c.maximumDeclaredCyclePenalty,
        c.cycleRefinedUpperBound,
        c.completeDeclaredMenuOptimalityEstablished,
        c.completeGraphCycleOptimalityEstablished,
        c.exactRecoveryOptimumEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-declared-dephasing-cycle-packing',
          'exact-declared-finite-dephasing-cycle-packing-upper-bound',
          selected,
          replay,
          serializeSignedRational(best.weight),
          replay.certificate.cycleRefinedUpperBound,
          true,
          false,
          false,
          false,
        ])
    )
      return mismatch('selected strongest declared packing or bound differs');
    return {
      status: 'verified-optimal-declared-dephasing-cycle-packing' as const,
      certificate: {
        selectedCandidateIndices: selected,
        maximumDeclaredCyclePenalty: serializeSignedRational(best.weight),
        cycleRefinedUpperBound: replay.certificate.cycleRefinedUpperBound,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'packing-replay-integer-budget-withheld' as const, certificate: null };
    throw e;
  }
}
