import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

/** Exact admissibility for the six dominant two-logical-qubit Kraus terms
 * proposed in arXiv:2612.26230v1 Eq. 3. A fitted truncated list is not deemed
 * trace preserving simply because its average normalization is one.
 * No claim of replicating the paper's complete circuit-level noise channel. */
export interface KrausCoefficient {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface ErasureCnotKrausModel {
  readonly contextId: string;
  readonly orderedQubits: readonly [string, string];
  /** p_I, c_1, c_2, c_3, c_4, c_5 (squared prefactors). */
  readonly rates: readonly KrausCoefficient[];
  readonly maxRationalBits: number;
}
const pair = (x: unknown): boolean => Array.isArray(x) && x.length === 2;
const isArray = (v: unknown): boolean => Array.isArray(v);
const validLabel = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 1024;
function prepare(m: ErasureCnotKrausModel) {
  const { contextId, orderedQubits, rates, maxRationalBits: bits } = m;
  if (
    !validLabel(contextId) ||
    !pair(orderedQubits) ||
    !Array.from(orderedQubits).every(validLabel) ||
    new Set(orderedQubits).size !== 2 ||
    !isArray(rates) ||
    rates.length !== 6
  )
    throw new RangeError('Invalid two-logical-qubit Kraus model');
  const a = boundedComplexRational(bits);
  const weights = Array.from(rates, (rate) => {
    const raw: unknown = rate;
    if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid Kraus rate');
    const p = parseExactProbabilityFraction(rate.numerator, rate.denominator, bits);
    return a.f(p.p, p.q);
  });
  const [pI, c1, c2, c3, c4, c5] = weights as [
    (typeof weights)[number],
    (typeof weights)[number],
    (typeof weights)[number],
    (typeof weights)[number],
    (typeof weights)[number],
    (typeof weights)[number],
  ];
  // K1=2 SWAP. K2^2=2(I+XX), K3^2=2(I+ZZ),
  // K4^2=2(I-ZZ), K5^2=2(I-XX).
  const scalar = a.add(
    a.add(pI, a.scale(c1, 4n)),
    a.scale([c2, c3, c4, c5].reduce(a.add, a.f(0n)), 2n),
  );
  const xx = a.scale(a.sub(c2, c5), 2n),
    zz = a.scale(a.sub(c3, c4), 2n);
  const spectrum = (
    [
      ['Phi+', 1n, 1n],
      ['Phi-', -1n, 1n],
      ['Psi+', 1n, -1n],
      ['Psi-', -1n, -1n],
    ] as const
  ).map(([bell, x, z]) => {
    const mass = a.add(a.add(scalar, a.scale(xx, x)), a.scale(zz, z));
    const deficit = a.sub(a.f(1n), mass);
    if (mass.n < 0n) throw new Error('Kraus completeness cannot be negative');
    return { bell, mass, deficit };
  });
  const traceNonincreasing = spectrum.every((v) => v.deficit.n >= 0n);
  const tracePreserving = spectrum.every((v) => v.deficit.n === 0n);
  const report = {
    contextDigest: createHash('sha256')
      .update(JSON.stringify([contextId, orderedQubits, weights.map(serializeSignedRational)]))
      .digest('hex'),
    status: tracePreserving
      ? 'trace-preserving'
      : traceNonincreasing
        ? 'trace-nonincreasing-partial'
        : 'trace-increasing-invalid',
    tracePreserving,
    traceNonincreasing,
    effect: {
      II: serializeSignedRational(scalar),
      XX: serializeSignedRational(xx),
      ZZ: serializeSignedRational(zz),
    },
    bellSpectrum: spectrum.map((v) => ({
      bell: v.bell,
      mass: serializeSignedRational(v.mass),
      deficit: serializeSignedRational(v.deficit),
    })),
    // A positive residual effect admits a CP completion (e.g. its positive square root),
    // but the physical missing channel is not identified by these weights.
    cpCompletionExists: traceNonincreasing,
    physicalResidualIdentified: false as const,
  };
  return { a, weights, report, spectrum };
}
export function certifyErasureCnotKraus(m: ErasureCnotKrausModel) {
  return prepare(m).report;
}

type Pauli = 'I' | 'X' | 'Y' | 'Z';
type Term = readonly [Pauli, Pauli, 1n | -1n];
const groups: ReadonlyArray<readonly Term[]> = [
  [['I', 'I', 1n]],
  [
    ['I', 'I', 1n],
    ['X', 'X', 1n],
    ['Y', 'Y', 1n],
    ['Z', 'Z', 1n],
  ],
  [
    ['I', 'X', 1n],
    ['X', 'I', 1n],
  ],
  [
    ['I', 'Z', 1n],
    ['Z', 'I', 1n],
  ],
  [
    ['X', 'Y', 1n],
    ['Y', 'X', -1n],
  ],
  [
    ['Y', 'Z', 1n],
    ['Z', 'Y', -1n],
  ],
];
/** Exact unnormalized event masses for coherent grouped Kraus operators and
 * their Pauli twirl on the same supplied normalized input and rank-one probe.
 * For TP channels the difference is an operational trace-distance lower
 * bound on this input, not an exact diamond distance. */
export function compareErasureCnotKrausProbe(
  m: ErasureCnotKrausModel,
  input: readonly GaussianRationalInput[],
  probe: readonly GaussianRationalInput[],
) {
  const { a, weights, report } = prepare(m);
  if (!report.traceNonincreasing)
    throw new RangeError('Invalid trace-increasing Kraus approximation');
  function parse(v: readonly GaussianRationalInput[]) {
    if (!isArray(v) || v.length !== 4) throw new RangeError('Expected two-qubit amplitude vector');
    const x = Array.from(v, a.pc),
      norm = a.normV(x);
    if (norm.n !== norm.d) throw new RangeError('Expected exactly normalized pure state');
    return x;
  }
  const psi = parse(input),
    phi = parse(probe);
  // Left Pauli acts on the most significant bit of the computational basis index.
  const apply = (term: Term) => {
    const out: GaussianRational[] = Array.from({ length: 4 }, () => a.zero);
    for (let index = 0; index < 4; index++) {
      let destination = index,
        amplitude = a.cscale(psi[index]!, term[2]);
      for (const [p, bit] of [
        [term[0], 2],
        [term[1], 1],
      ] as const) {
        if (p === 'X' || p === 'Y') destination ^= bit;
        if (p === 'Z' && (index & bit) !== 0) amplitude = a.cscale(amplitude, -1n);
        if (p === 'Y') {
          const sign = (index & bit) === 0 ? 1n : -1n;
          amplitude = { re: a.scale(amplitude.im, -sign), im: a.scale(amplitude.re, sign) };
        }
      }
      out[destination] = amplitude;
    }
    return out;
  };
  let groupedEvent = a.f(0n),
    twirledEvent = a.f(0n),
    groupedSurvival = a.f(0n),
    twirledSurvival = a.f(0n);
  for (const [i, terms] of groups.entries()) {
    let sum = Array.from({ length: 4 }, () => a.zero);
    for (const term of terms) {
      const v = apply(term);
      sum = sum.map((entry, j) => a.cadd(entry, v[j]!));
      twirledEvent = a.add(twirledEvent, a.mul(weights[i]!, a.norm(a.dot(phi, v))));
      twirledSurvival = a.add(twirledSurvival, a.mul(weights[i]!, a.normV(v)));
    }
    groupedEvent = a.add(groupedEvent, a.mul(weights[i]!, a.norm(a.dot(phi, sum))));
    groupedSurvival = a.add(groupedSurvival, a.mul(weights[i]!, a.normV(sum)));
  }
  if (groupedSurvival.n > groupedSurvival.d || twirledSurvival.n > twirledSurvival.d)
    throw new Error('Probe replay contradicted admissibility');
  const difference = a.sub(groupedEvent, twirledEvent);
  const abs = difference.n < 0n ? a.neg(difference) : difference;
  return {
    ...report,
    groupedEvent: serializeSignedRational(groupedEvent),
    twirledEvent: serializeSignedRational(twirledEvent),
    groupedSurvival: serializeSignedRational(groupedSurvival),
    twirledSurvival: serializeSignedRational(twirledSurvival),
    absoluteEventDifference: serializeSignedRational(abs),
    traceDistanceLowerBound: report.tracePreserving ? serializeSignedRational(abs) : null,
  };
}
