/** Exact stabilizer-preserving action on a declared pure-stabilizer affine support. */
import {
  reduceAffineZPhases,
  type AffineZSupport,
  type AffineZPhaseTerm,
  type AffineZPhaseReduction,
} from './affine-z-phase.js';

export interface AffineZStabilizerCertificate {
  readonly status: 'stabilizer-preserving' | 'nonstabilizer-generating' | 'undetermined-budget';
  /** This assumes an actual pure stabilizer initial state with exactly this occupied support. */
  readonly scope: 'pure-stabilizer-on-declared-affine-support';
  readonly proof: 'even-rotations' | 'modular-polynomial' | 'budget-exceeded';
  readonly restriction: AffineZPhaseReduction;
  readonly plannedMonomialUpdates: string;
  readonly checkedMonomialUpdates: number;
  readonly witness?: {
    readonly freeIndices: readonly number[];
    readonly coefficientModulo16: number;
    /** A stabilizer-compatible coefficient must be divisible by this integer. */
    readonly requiredDivisor: 4 | 8 | 16;
  };
}

function mod16(value: number): number {
  return ((value % 16) + 16) % 16;
}

function supportIndices(mask: string): number[] {
  const indices: number[] = [];
  for (let j = 0; j < mask.length; j++) if (mask[j] === '1') indices.push(j);
  return indices;
}

interface Monomial {
  readonly indices: readonly number[];
  readonly coefficient: number;
  readonly divisor: 4 | 8 | 16;
}

/**
 * On the free bits, phase exponents of a pure stabilizer state (up to global
 * phase) are 4*linear + 8*quadratic modulo 16, with no higher-order terms.
 * The relative phase of a Z rotation is k * (prod_j (1-2*y_j) - 1).
 * Modulo 16, all degree >= 4 coefficients vanish. The remaining coefficients
 * are -2k, 4k, -8k for degrees 1, 2, 3. Their unique multilinear representation
 * over the Boolean cube follows from invertible subset Möbius inversion, even
 * over Z/16Z. Divisibility therefore proves or refutes stabilizer preservation
 * for the declared pure stabilizer input, without enumerating all 2^r states.
 */
export function classifyAffineZStabilizerAction(
  support: AffineZSupport,
  terms: readonly AffineZPhaseTerm[],
  maxMonomialUpdates: number,
): AffineZStabilizerCertificate {
  if (
    !Number.isSafeInteger(maxMonomialUpdates) ||
    maxMonomialUpdates < 1 ||
    maxMonomialUpdates > 1_000_000
  ) {
    throw new RangeError('Invalid affine stabilizer monomial update budget');
  }
  // Only algebraic restriction: a nontrivial support has >=2 words, so this
  // one-word budget cannot start an exhaustive non-global phase check.
  const restriction = reduceAffineZPhases(support, terms, {
    maxSupportStates: 1,
    maxParityChecks: 1,
  });
  const rotations = restriction.restrictedRotations.map((term) => ({
    indices: supportIndices(term.freeMask),
    quarterTurns: term.quarterTurns,
  }));
  const planned = rotations.reduce((sum, rotation) => {
    const w = BigInt(rotation.indices.length);
    return sum + w + (w * (w - 1n)) / 2n + (w * (w - 1n) * (w - 2n)) / 6n;
  }, 0n);
  const common = {
    scope: 'pure-stabilizer-on-declared-affine-support' as const,
    restriction,
    plannedMonomialUpdates: planned.toString(),
  };
  if (rotations.every((term) => term.quarterTurns % 2 === 0)) {
    return {
      ...common,
      status: 'stabilizer-preserving',
      proof: 'even-rotations',
      checkedMonomialUpdates: 0,
    };
  }
  if (planned > BigInt(maxMonomialUpdates)) {
    return {
      ...common,
      status: 'undetermined-budget',
      proof: 'budget-exceeded',
      checkedMonomialUpdates: 0,
    };
  }
  const monomials = new Map<string, Monomial>();
  let checked = 0;
  function add(indices: number[], delta: number, divisor: Monomial['divisor']): void {
    const key = indices.join(',');
    const coefficient = mod16((monomials.get(key)?.coefficient ?? 0) + delta);
    if (coefficient === 0) monomials.delete(key);
    else monomials.set(key, { indices, coefficient, divisor });
    checked++;
  }
  for (const rotation of rotations) {
    const { indices, quarterTurns: k } = rotation;
    for (let i = 0; i < indices.length; i++) {
      add([indices[i]!], -2 * k, 4);
      for (let j = i + 1; j < indices.length; j++) {
        add([indices[i]!, indices[j]!], 4 * k, 8);
        for (let l = j + 1; l < indices.length; l++) {
          add([indices[i]!, indices[j]!, indices[l]!], -8 * k, 16);
        }
      }
    }
  }
  let bad: Monomial | undefined;
  for (const candidate of monomials.values()) {
    if (candidate.coefficient % candidate.divisor === 0) continue;
    if (
      !bad ||
      candidate.indices.length < bad.indices.length ||
      (candidate.indices.length === bad.indices.length &&
        candidate.indices.reduce((order, index, j) => order || index - bad!.indices[j]!, 0) < 0)
    )
      bad = candidate;
  }
  if (bad) {
    return {
      ...common,
      status: 'nonstabilizer-generating',
      proof: 'modular-polynomial',
      checkedMonomialUpdates: checked,
      witness: {
        freeIndices: bad.indices,
        coefficientModulo16: bad.coefficient,
        requiredDivisor: bad.divisor,
      },
    };
  }
  return {
    ...common,
    status: 'stabilizer-preserving',
    proof: 'modular-polynomial',
    checkedMonomialUpdates: checked,
  };
}
