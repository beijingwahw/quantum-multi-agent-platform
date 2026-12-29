import { createHash } from 'node:crypto';
import { integerPauliInertia } from './rational-pauli-inertia.js';
/** Complete small-state stabilizer positivity versus ordinary PSD, from
 * arXiv:2612.40447v1 Definition 6. This does NOT implement hidden Pauli
 * measurements, an LWE cryptographic protocol or BQP soundness. */
export interface StabilizerPseudostateRequest {
  readonly contextId: string;
  readonly qubits: 1 | 2;
  readonly denominator: number;
  /** R=(sum c_P P)/2^n, c_P=numerator/denominator; omitted terms mean zero. */
  readonly coefficients: ReadonlyArray<{ readonly pauli: string; readonly numerator: number }>;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const axes = 'XYZ';
function product(a: string, b: string) {
  let phase = 0,
    label = '';
  for (let q = 0; q < a.length; q++) {
    const x = a[q]!,
      y = b[q]!;
    if (x === 'I') label += y;
    else if (y === 'I') label += x;
    else if (x === y) label += 'I';
    else {
      const i = axes.indexOf(x),
        j = axes.indexOf(y);
      label += axes[3 - i - j]!;
      phase += (i + 1) % 3 === j ? 1 : 3;
    }
  }
  return { label, phase: phase % 4 };
}
export function certifyStabilizerPseudostate(r: StabilizerPseudostateRequest) {
  const { contextId, qubits: n, denominator, coefficients } = r,
    nInput: unknown = n;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    (nInput !== 1 && nInput !== 2) ||
    !Number.isSafeInteger(denominator) ||
    denominator < 1 ||
    !isArray(coefficients) ||
    coefficients.length < 1 ||
    coefficients.length > 4 ** n
  )
    throw new RangeError('Invalid bounded stabilizer pseudostate declaration');
  const map = new Map<string, bigint>(),
    den = BigInt(denominator),
    identity = 'I'.repeat(n);
  for (const c of coefficients) {
    if (
      typeof c.pauli !== 'string' ||
      c.pauli.length !== n ||
      /[^IXYZ]/.test(c.pauli) ||
      map.has(c.pauli) ||
      !Number.isSafeInteger(c.numerator)
    )
      throw new RangeError('Invalid or duplicate Pauli coefficient');
    map.set(c.pauli, BigInt(c.numerator));
  }
  if (map.get(identity) !== den) throw new RangeError('Pseudostate must have exactly unit trace');
  const labels = Array.from({ length: 4 ** n - 1 }, (_, k) =>
    Array.from({ length: n }, (_, q) => 'IXYZ'[((k + 1) >> (2 * q)) & 3]!).join(''),
  ).sort();
  const groups = new Set<string>();
  let census = 0;
  const minimum: {
    numerator: bigint | null;
    witness: Array<{ pauli: string; sign: number }> | null;
  } = { numerator: null, witness: null };
  const value = (p: string) => map.get(p) ?? 0n;
  function check(signed: Array<{ pauli: string; sign: number }>) {
    const p = den + signed.reduce((s, e) => s + BigInt(e.sign) * value(e.pauli), 0n);
    census++;
    if (minimum.numerator === null || p < minimum.numerator) {
      minimum.numerator = p;
      minimum.witness = signed;
    }
  }
  if (n === 1) {
    for (const p of labels) for (const sign of [-1, 1]) check([{ pauli: p, sign }]);
  } else {
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]!,
          b = labels[j]!,
          c = product(a, b);
        if (c.phase % 2 !== 0) continue;
        const key = [a, b, c.label].sort().join(',');
        if (groups.has(key)) continue;
        groups.add(key);
        for (const s of [-1, 1])
          for (const t of [-1, 1])
            check([
              { pauli: a, sign: s },
              { pauli: b, sign: t },
              { pauli: c.label, sign: s * t * (c.phase === 0 ? 1 : -1) },
            ]);
      }
  }
  if (census !== (n === 1 ? 6 : 60) || minimum.numerator === null || minimum.witness === null)
    throw new Error('Incomplete stabilizer projector census');
  const inertia = integerPauliInertia(n, map),
    stabilizerPositive = minimum.numerator >= 0n,
    positiveSemidefinite = inertia.negative === 0;
  if (positiveSemidefinite && !stabilizerPositive)
    throw new Error('PSD operator violates stabilizer positivity invariant');
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        n,
        den.toString(),
        [...map.entries()]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => [k, v.toString()]),
      ]),
    )
    .digest('hex');
  return {
    contextDigest: digest,
    projectorCensus: census,
    stabilizerPositive,
    positiveSemidefinite,
    inertia,
    minimumProjectorExpectation: {
      numerator: minimum.numerator.toString(),
      denominator: (den * BigInt(1 << n)).toString(),
    },
    minimizingSignedPaulis: minimum.witness,
    isPseudostateNotDensity: stabilizerPositive && !positiveSemidefinite,
    scope: 'complete-declared-one-or-two-qubit-stabilizer-positivity' as const,
  };
}

/** Minimal nonnegative identity admixture along the declared uniform
 * correction ray, for the complete stabilizer projector census only.
 * This never purports to reconstruct a physical density matrix. */
export function correctToStabilizerPositive(r: StabilizerPseudostateRequest) {
  const original = certifyStabilizerPseudostate(r),
    m = BigInt(original.minimumProjectorExpectation.numerator),
    den = BigInt(r.denominator),
    shift = m < 0n ? -m : 0n,
    correctedDen = den + shift,
    identity = 'I'.repeat(r.qubits);
  const corrected = new Map(
    r.coefficients.map((t) => [t.pauli, t.pauli === identity ? correctedDen : BigInt(t.numerator)]),
  );
  const inertia = integerPauliInertia(r.qubits, corrected);
  // For every original stabilizer projector its numerator is increased
  // by exactly shift. The minimum was exhaustively enumerated, so
  // minimality of the admixture follows from the minimizing projector.
  return {
    original,
    correctedDenominator: correctedDen.toString(),
    correctedCoefficients: [...corrected.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([pauli, numerator]) => ({ pauli, numerator: numerator.toString() })),
    identityMixingWeight: { numerator: shift.toString(), denominator: correctedDen.toString() },
    correctedMinimumProjectorExpectation: {
      numerator: (m + shift).toString(),
      denominator: (correctedDen * BigInt(1 << r.qubits)).toString(),
    },
    correctedStabilizerPositive: true as const,
    correctedPositiveSemidefinite: inertia.negative === 0,
    correctedInertia: inertia,
    scope: 'minimal-identity-mix-for-complete-declared-stabilizer-positivity' as const,
  };
}
