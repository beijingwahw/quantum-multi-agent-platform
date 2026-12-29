import {
  evaluateSymmetryDistance,
  type SymmetryRestrictedTarget,
} from './symmetry-diamond-floor.js';

type DiagonalTarget = Extract<SymmetryRestrictedTarget, { kind: 'diagonal-phase-polynomial' }>;
/** Construct both theorem-attaining corrected diagonal phase polynomials
 * from arXiv:2612.39981v1 using the existing exact directed interval
 * certificate. Expand the parity correction ∏(1-2b_i); the full-support
 * term cancels modulo 2π, and every remaining term is at most (n-1)-local.
 * No finite hardware gate-library depth or pulse claim.
 */
export function expandSymmetryCorrectedDiagonals(
  target: DiagonalTarget,
  maxLocality: number,
  maxExpandedTerms: number,
) {
  const floor = evaluateSymmetryDistance(target, maxLocality),
    n = target.qubits;
  if (!Number.isSafeInteger(maxExpandedTerms) || maxExpandedTerms < 1 || maxExpandedTerms > 4096)
    throw new RangeError('Invalid bounded symmetry expansion budget');
  if (floor.chordMixture === null)
    return {
      status: 'not-certified-for-smaller-locality' as const,
      floor,
      plus: null,
      minus: null,
    };
  if (n > 12 || 2 ** n > maxExpandedTerms)
    return { status: 'budget-exceeded' as const, floor, plus: null, minus: null };
  const D = 1n << BigInt(n),
    den = BigInt(floor.chordMixture.phaseDenominator),
    period = 2n * den,
    mod = (v: bigint) => ((v % period) + period) % period;
  const original = new Map<number, bigint>();
  for (const t of target.terms) {
    const mask = t.support.reduce((s, q) => s | (1 << q), 0);
    original.set(mask, mod((original.get(mask) ?? 0n) + BigInt(t.phaseNumerator) * D));
  }
  const pop = (v: number) => {
    let w = 0;
    for (let x = v; x !== 0; x &= x - 1) w++;
    return w;
  };
  function expand(c: bigint) {
    const terms = [];
    for (let mask = 0; mask < Number(D); mask++) {
      const exponent = mod((original.get(mask) ?? 0n) + c * (-2n) ** BigInt(pop(mask)));
      if (mask === Number(D) - 1 && exponent !== 0n)
        throw new Error('Full-support parity correction failed');
      if (exponent !== 0n)
        terms.push({
          support: Array.from({ length: n }, (_, i) => i).filter((q) => (mask & (1 << q)) !== 0),
          phaseNumerator: String(exponent),
        });
    }
    return { phaseDenominator: String(den), terms };
  }
  return {
    status: 'certified' as const,
    floor,
    plus: expand(BigInt(floor.chordMixture.firstEvenPhaseNumerator)),
    minus: expand(BigInt(floor.chordMixture.secondEvenPhaseNumerator)),
  };
}
