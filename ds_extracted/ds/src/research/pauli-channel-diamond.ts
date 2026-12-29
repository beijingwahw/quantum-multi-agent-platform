import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';

/** Exact diamond distance for two *declared classical Pauli mixtures*
 * in the same ordered logical register and reference context.
 * Bell/Choi input separates orthogonal Paulis, giving the L1 lower
 * bound; the triangle inequality gives the matching upper bound.
 * No inference about arbitrary coherent/noisy experimental channels. */
export interface PauliMixture {
  readonly contextId: string;
  readonly orderedQubits: readonly string[];
  readonly outcomes: ReadonlyArray<{
    readonly pauli: string;
    readonly numerator: number;
    readonly denominator: number;
  }>;
}
export interface PauliDiamondRequest {
  readonly reference: PauliMixture;
  readonly candidate: PauliMixture;
  readonly maxRationalBits: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const zero = { p: 0n, q: 1n };
const serialize = (v: ExactProbability) => serializeExactProbability(v);
export function certifyPauliChannelDiamond(r: PauliDiamondRequest) {
  const { reference, candidate, maxRationalBits: bits } = r;
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 16_384)
    throw new RangeError('Invalid rational bit budget');
  function parse(m: PauliMixture) {
    if (
      typeof m.contextId !== 'string' ||
      !m.contextId.trim() ||
      !isArray(m.orderedQubits) ||
      m.orderedQubits.length < 1 ||
      m.orderedQubits.length > 256 ||
      !Array.from(m.orderedQubits).every((q) => typeof q === 'string' && !!q.trim()) ||
      new Set(m.orderedQubits).size !== m.orderedQubits.length ||
      !isArray(m.outcomes) ||
      m.outcomes.length < 1 ||
      m.outcomes.length > 4096
    )
      throw new RangeError('Invalid declared Pauli mixture');
    const probabilities = new Map<string, ExactProbability>();
    let total: ExactProbability = zero;
    for (const e of m.outcomes) {
      if (
        typeof e.pauli !== 'string' ||
        e.pauli.length !== m.orderedQubits.length ||
        /[^IXYZ]/.test(e.pauli) ||
        probabilities.has(e.pauli) ||
        !Number.isSafeInteger(e.numerator) ||
        !Number.isSafeInteger(e.denominator)
      )
        throw new RangeError('Invalid or duplicate Pauli outcome');
      const p = exactProbability(BigInt(e.numerator), BigInt(e.denominator), bits);
      probabilities.set(e.pauli, p);
      total = addExactProbability(total, p, bits);
    }
    if (total.p !== total.q) throw new RangeError('Pauli mixture must be normalized exactly');
    return probabilities;
  }
  const a = parse(reference),
    b = parse(candidate),
    n = reference.orderedQubits.length;
  if (
    reference.contextId !== candidate.contextId ||
    n !== candidate.orderedQubits.length ||
    reference.orderedQubits.some((q, i) => q !== candidate.orderedQubits[i])
  )
    throw new RangeError('Mismatched channel context or register order');
  const digest = (m: PauliMixture, p: Map<string, ExactProbability>) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          m.contextId,
          m.orderedQubits,
          [...p.entries()]
            .filter(([, v]) => v.p !== 0n)
            .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
            .map(([k, v]) => [k, serialize(v)]),
        ]),
      )
      .digest('hex');
  let positive: ExactProbability = zero,
    negative: ExactProbability = zero;
  const spectrum = [];
  const absDiff = (x: ExactProbability, y: ExactProbability) => {
    const d = x.p * y.q - y.p * x.q;
    return {
      sign: d > 0n ? 1 : d < 0n ? -1 : 0,
      probability: exactProbability(d < 0n ? -d : d, x.q * y.q, bits),
    };
  };
  const labels = [...new Set([...a.keys(), ...b.keys()])].sort();
  for (const pauli of labels) {
    const { sign, probability } = absDiff(b.get(pauli) ?? zero, a.get(pauli) ?? zero);
    if (sign === 0) continue;
    if (sign > 0) positive = addExactProbability(positive, probability, bits);
    else negative = addExactProbability(negative, probability, bits);
    spectrum.push({ pauli, sign, absoluteEigenvalue: serialize(probability) });
  }
  if (positive.p !== negative.p || positive.q !== negative.q)
    throw new Error('Nonzero Choi trace difference');
  const double = (v: ExactProbability) => {
    const numerator = v.p * 2n,
      even = v.q % 2n === 0n;
    return {
      numerator: (even ? numerator / 2n : numerator).toString(),
      denominator: (even ? v.q / 2n : v.q).toString(),
    };
  };
  // For a single qubit, the unassisted optimum is the largest
  // Bloch-axis contraction difference (twice the difference in flip probabilities).
  let unassistedSingleQubit: null | { axis: string; outputTraceNorm: ReturnType<typeof double> } =
    null;
  if (n === 1) {
    let best: ExactProbability = zero,
      axis = 'X';
    for (const x of ['X', 'Y', 'Z']) {
      const flips = (map: Map<string, ExactProbability>) =>
        ['X', 'Y', 'Z']
          .filter((y) => y !== x)
          .reduce((s, y) => addExactProbability(s, map.get(y) ?? zero, bits), zero);
      const d = absDiff(flips(a), flips(b)).probability;
      if (d.p * best.q > best.p * d.q) {
        best = d;
        axis = x;
      }
    }
    unassistedSingleQubit = { axis, outputTraceNorm: double(best) };
  }
  return {
    referenceDigest: digest(reference, a),
    candidateDigest: digest(candidate, b),
    diamondNorm: double(positive),
    diamondDistance: serialize(positive),
    normalizedChoiDifference: spectrum,
    implicitZeroEigenvalues: ((1n << BigInt(2 * n)) - BigInt(spectrum.length)).toString(),
    unassistedSingleQubit,
    scope: 'exact-declared-pauli-mixtures' as const,
  };
}
