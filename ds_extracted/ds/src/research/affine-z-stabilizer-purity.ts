/** Exact stabilizer purity in Z[sqrt(2)] for bounded affine-supported pi/8 phases. */
import {
  classifyAffineZStabilizerAction,
  type AffineZStabilizerCertificate,
} from './affine-z-stabilizer.js';
import type { AffineZPhaseTerm, AffineZSupport } from './affine-z-phase.js';
import {
  certifyPureStabilizerAffineSupport,
  type SignedStabilizerGenerator,
  type PureStabilizerAffineCertificate,
} from './stabilizer-affine-tableau.js';

export interface AffineZPurityBudget {
  readonly maxMonomialUpdates: number;
  readonly maxFreeStates: number;
  readonly maxPhaseTermChecks: number;
  /** One butterfly transforms all four exact integer coefficient lanes. */
  readonly maxWalshButterflies: number;
  readonly maxPauliMoments: number;
}

export interface AffineZPurityPlan {
  readonly freeStates: string;
  readonly phaseTermChecks: string;
  readonly walshButterflies: string;
  readonly pauliMoments: string;
}
export interface ExactStabilizerPurity {
  /** (rationalNumerator + sqrt2Numerator * sqrt(2)) / denominator. */
  readonly rationalNumerator: string;
  readonly sqrt2Numerator: string;
  readonly denominator: string;
}
export interface AffineZPurityResult {
  readonly status: 'exact-symbolic' | 'budget-exceeded';
  readonly scope: 'pure-stabilizer-on-declared-affine-support';
  readonly method: 'stabilizer-proof' | 'integer-walsh' | 'not-run';
  readonly action: AffineZStabilizerCertificate;
  readonly plan: AffineZPurityPlan;
  readonly exactPurity: ExactStabilizerPurity | null;
  /** Floating presentation of the symbolic value, not a sampled result. */
  readonly approximatePurity: number | null;
  readonly approximateM2: number | null;
}

function validCap(value: number, maximum: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= maximum;
}
function mod16(x: number): number {
  return ((x % 16) + 16) % 16;
}
function odd(x: number): boolean {
  let bit = 0;
  for (let v = x; v !== 0; v &= v - 1) bit ^= 1;
  return bit === 1;
}
const one: ExactStabilizerPurity = Object.freeze({
  rationalNumerator: '1',
  sqrt2Numerator: '0',
  denominator: '1',
});

/** Eq. (2) of arXiv:2612.39792 defines P2=d^-1 sum_P |<P>|^4.
 * Clifford invariance removes the affine encoding and the initial stabilizer
 * phase, leaving the uniform free-coordinate phase state. Its XOR correlation
 * at shift a, transformed in character b, equals the Pauli expectation up to
 * unit complex phase. Because pi/8 Z rotation exponents differ by even integers,
 * the unnormalized correlation belongs to Z[zeta_8]. Hadamard butterflies are
 * exact integers; fourth moments accumulate in Z[sqrt(2)] using BigInt.
 * The result is exact given the ideal input assumptions, without QPU shots.
 */
export function evaluateAffineZStabilizerPurity(
  support: AffineZSupport,
  terms: readonly AffineZPhaseTerm[],
  budget: AffineZPurityBudget,
): AffineZPurityResult {
  if (
    !validCap(budget.maxFreeStates, 4096) ||
    !validCap(budget.maxPhaseTermChecks, 100_000_000) ||
    !validCap(budget.maxWalshButterflies, 100_000_000) ||
    !validCap(budget.maxPauliMoments, 16_777_216)
  )
    throw new RangeError('Invalid exact stabilizer purity work budget');
  const action = classifyAffineZStabilizerAction(support, terms, budget.maxMonomialUpdates);
  const r = action.restriction.supportDimension;
  const dBig = 1n << BigInt(r);
  const pairs = dBig * dBig;
  const phaseChecks = dBig * BigInt(action.restriction.restrictedRotations.length);
  const butterflies = (pairs * BigInt(r)) / 2n;
  const plan: AffineZPurityPlan = {
    freeStates: dBig.toString(),
    phaseTermChecks: phaseChecks.toString(),
    walshButterflies: butterflies.toString(),
    pauliMoments: pairs.toString(),
  };
  const common = { scope: 'pure-stabilizer-on-declared-affine-support' as const, action, plan };
  if (action.status === 'stabilizer-preserving')
    return {
      ...common,
      status: 'exact-symbolic',
      method: 'stabilizer-proof',
      exactPurity: one,
      approximatePurity: 1,
      approximateM2: 0,
    };
  if (
    dBig > BigInt(budget.maxFreeStates) ||
    phaseChecks > BigInt(budget.maxPhaseTermChecks) ||
    butterflies > BigInt(budget.maxWalshButterflies) ||
    pairs > BigInt(budget.maxPauliMoments)
  )
    return {
      ...common,
      status: 'budget-exceeded',
      method: 'not-run',
      exactPurity: null,
      approximatePurity: null,
      approximateM2: null,
    };
  const d = Number(dBig);
  const masks = action.restriction.restrictedRotations.map((term) => ({
    mask: [...term.freeMask].reduce((m, b, i) => m | (Number(b) << i), 0),
    quarterTurns: term.quarterTurns,
  }));
  const phases = new Uint8Array(d);
  for (let y = 0; y < d; y++) {
    let q = 0; // scalar part cancels in correlations
    for (const term of masks)
      q = mod16(q + (odd(term.mask & y) ? -term.quarterTurns : term.quarterTurns));
    phases[y] = q;
  }
  const lane = Array.from({ length: 4 }, () => new Int32Array(d));
  let rational = 0n,
    radical = 0n;
  for (let a = 0; a < d; a++) {
    for (const l of lane) l.fill(0);
    for (let y = 0; y < d; y++) {
      const delta = mod16(phases[y ^ a]! - phases[y]!);
      if (delta % 2 !== 0)
        throw new Error('Affine Z correlation unexpectedly escaped eighth roots');
      const root = delta / 2;
      lane[root % 4]![y] = root < 4 ? 1 : -1;
    }
    for (let h = 1; h < d; h *= 2)
      for (let base = 0; base < d; base += 2 * h)
        for (let j = 0; j < h; j++)
          for (const l of lane) {
            const x = base + j,
              z = x + h,
              u = l[x]!,
              v = l[z]!;
            l[x] = u + v;
            l[z] = u - v;
          }
    for (let b = 0; b < d; b++) {
      const p = BigInt(lane[0]![b]!),
        q = BigInt(lane[1]![b]!),
        s = BigInt(lane[2]![b]!),
        t = BigInt(lane[3]![b]!);
      const A = p * p + q * q + s * s + t * t;
      const B = p * (q - t) + s * (q + t);
      rational += A * A + 2n * B * B;
      radical += 2n * A * B;
    }
  }
  const denominator = dBig ** 5n;
  // The Galois automorphism ζ8 -> ζ8^3 sends sqrt(2) to -sqrt(2).
  // It triples each quarter-turn coefficient; that is the original commuting
  // circuit followed by its square, a product of Clifford rotations. Purity is
  // Clifford invariant, so the radical part must vanish exactly. This is an
  // independent algebraic consistency check, not floating-point cancellation.
  if (radical !== 0n)
    throw new Error('Exact stabilizer purity violates the Galois/Clifford invariant');
  if (rational < denominator / dBig || rational > denominator)
    throw new Error('Exact stabilizer purity outside pure-state bounds');
  if (action.status === 'nonstabilizer-generating' && rational === denominator)
    throw new Error('Symbolic magic result contradicts nonstabilizer witness');
  const estimate = Number(rational) / Number(denominator);
  const deficit = Number(denominator - rational) / Number(denominator);
  if (!Number.isFinite(estimate) || estimate <= 0 || !Number.isFinite(deficit) || deficit < 0)
    throw new Error('Nonfinite purity presentation');
  const approximatePurity = Math.max(1 / d, Math.min(1, estimate));
  const approximateM2 =
    deficit === 0
      ? 0
      : approximatePurity >= 0.5
        ? -Math.log1p(-deficit) / Math.LN2
        : -Math.log2(approximatePurity);
  return {
    ...common,
    status: 'exact-symbolic',
    method: 'integer-walsh',
    exactPurity: {
      rationalNumerator: rational.toString(),
      sqrt2Numerator: radical.toString(),
      denominator: denominator.toString(),
    },
    approximatePurity,
    approximateM2,
  };
}

export function evaluateStabilizerTableauZPurity(
  physicalQubits: number,
  generators: readonly SignedStabilizerGenerator[],
  terms: readonly AffineZPhaseTerm[],
  budget: AffineZPurityBudget,
): {
  readonly initialState: PureStabilizerAffineCertificate;
  readonly purity: AffineZPurityResult;
} {
  const initialState = certifyPureStabilizerAffineSupport(physicalQubits, generators);
  return {
    initialState,
    purity: evaluateAffineZStabilizerPurity(initialState.support, terms, budget),
  };
}
