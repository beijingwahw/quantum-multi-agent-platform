import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface ProjectiveEstimationGramRequest {
  readonly gram: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly referenceAvailable: boolean;
  readonly maxIntegerBits: number;
}
export interface ProjectiveProbeCompatibilityRequest extends ProjectiveEstimationGramRequest {
  readonly overlaps: readonly GaussianRationalInput[];
}
function setup(r: ProjectiveEstimationGramRequest) {
  const n = r.gram.length,
    flag: unknown = r.referenceAvailable;
  if (
    !Number.isSafeInteger(n) ||
    n < 2 ||
    n > 12 ||
    typeof flag !== 'boolean' ||
    r.gram.some((row) => row.length !== n)
  )
    throw new RangeError('Invalid projective generator Gram domain');
  const Q = boundedComplexRational(r.maxIntegerBits),
    g = Array.from(r.gram, (row) => Array.from(row, Q.pc)),
    zero = Q.f(0n),
    one = Q.f(1n),
    half = Q.f(1n, 2n);
  const eq = (a: SignedRational, b: SignedRational) => a.n * b.d === b.n * a.d;
  const ceq = (a: GaussianRational, b: GaussianRational) => eq(a.re, b.re) && eq(a.im, b.im);
  const neg = (a: GaussianRational) => Q.cscale(a, -1n);
  const sub = (a: GaussianRational, b: GaussianRational) => Q.cadd(a, neg(b));
  for (let i = 0; i < n; i++) {
    if (!ceq(g[i]![i]!, Q.one))
      throw new RangeError('Projected-state Gram must have unit diagonal');
    for (let j = 0; j < i; j++)
      if (!ceq(g[i]![j]!, Q.conj(g[j]![i]!)))
        throw new RangeError('Non-Hermitian projected-state Gram');
  }
  function solve(rhs: readonly GaussianRational[]) {
    const m = g.map((row) => [...row]),
      b = [...rhs];
    for (let k = 0; k < n; k++) {
      const p = m[k]![k]!;
      // The paper's overlap normalization uses inverse G, therefore
      // only linearly independent projected states are within this proof.
      if (p.im.n !== 0n || p.re.n <= 0n)
        throw new RangeError('Projected states must have positive definite Gram');
      const div = (v: GaussianRational) => Q.cscale(v, p.re.d, p.re.n);
      for (let j = k; j < n; j++) m[k]![j] = div(m[k]![j]!);
      b[k] = div(b[k]!);
      for (let i = k + 1; i < n; i++) {
        const ratio = m[i]![k]!;
        for (let j = k; j < n; j++) m[i]![j] = sub(m[i]![j]!, Q.cmul(ratio, m[k]![j]!));
        b[i] = sub(b[i]!, Q.cmul(ratio, b[k]!));
      }
    }
    const x = Array<GaussianRational>(n).fill(Q.zero);
    for (let i = n - 1; i >= 0; i--) {
      let v = b[i]!;
      for (let j = i + 1; j < n; j++) v = sub(v, Q.cmul(m[i]![j]!, x[j]!));
      x[i] = v;
    }
    return x;
  }
  solve(Array<GaussianRational>(n).fill(Q.zero));
  return { n, Q, g, zero, one, half, eq, ceq, solve };
}
/** Exact projective-generator overlap geometry, arXiv:2612.46821v1
 * Eq.14–16. Distinguishes probe, statistical and measurement conditions;
 * a declared reference level is orthogonal and acts as generator zero.
 */
export function evaluateProjectiveProbeCompatibility(r: ProjectiveProbeCompatibilityRequest) {
  const { n, Q, g, zero, one, half, eq, solve } = setup(r);
  if (r.overlaps.length !== n) throw new RangeError('Invalid probe overlap population');
  const c = Array.from(r.overlaps, Q.pc),
    a = solve(c),
    signal = Q.dot(c, a);
  if (
    signal.im.n !== 0n ||
    signal.re.n < 0n ||
    signal.re.n > signal.re.d ||
    (!r.referenceAvailable && !eq(signal.re, one))
  )
    throw new RangeError('Probe overlaps incompatible with normalized reference geometry');
  const p = c.map(Q.norm);
  const qfim = p.map((x, i) =>
    p.map((y, j) => {
      const product = Q.cmul(Q.cmul(Q.conj(c[i]!), g[i]![j]!), c[j]!);
      return Q.scale(Q.sub(product.re, Q.mul(x, y)), 4n);
    }),
  );
  const incompatibility = c.map((x, i) =>
    c.map((y, j) => Q.scale(Q.cmul(Q.cmul(Q.conj(x), g[i]![j]!), y).im, 4n)),
  );
  const probeZero = p.every((x) => eq(x, half));
  const statisticalZero = qfim.every((row, i) => row.every((v, j) => i === j || eq(v, zero)));
  const measurementZero = incompatibility.every((row) => row.every((v) => eq(v, zero)));
  return {
    signalWeight: serializeSignedRational(signal.re),
    referenceWeight: serializeSignedRational(Q.sub(one, signal.re)),
    qfim: qfim.map((row) => row.map(serializeSignedRational)),
    weakCommutativity: incompatibility.map((row) => row.map(serializeSignedRational)),
    probeConditionSatisfied: probeZero,
    statisticalConditionSatisfied: statisticalZero,
    measurementConditionSatisfied: measurementZero,
    fullCompatibility: probeZero && statisticalZero && measurementZero,
    scope: 'single-particle-rank-one-projector-with-decoupled-zero-reference' as const,
  };
}
/** Eq.17: all off-diagonal overlaps must be gaugeable to 1/2. Magnitudes
 * alone are insufficient when cycles carry incompatible complex phases.
 * Construct the actual rational-overlap witness (global phase chosen so
 * |c_i|^2=1/2) and replay all three conditions exactly.
 */
export function certifyProjectiveReferenceCompatibility(r: ProjectiveEstimationGramRequest) {
  const { n, Q, g, half, ceq } = setup(r);
  const phases = [Q.one, ...g[0]!.slice(1).map((x) => Q.cscale(Q.conj(x), 2n))];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (Q.norm(g[i]![j]!).n * 4n !== Q.norm(g[i]![j]!).d)
        return {
          status: 'incompatible-single-reference-probe' as const,
          reason: 'pairwise-overlap-magnitude' as const,
          offendingPair: [i, j],
          probe: null,
        };
      const expected = Q.cscale(Q.cmul(phases[i]!, Q.conj(phases[j]!)), half.n, half.d);
      if (!ceq(g[i]![j]!, expected))
        return {
          status: 'incompatible-single-reference-probe' as const,
          reason: 'incompatible-cycle-phase' as const,
          offendingPair: [i, j],
          probe: null,
        };
    }
  if (!r.referenceAvailable)
    return {
      status: 'reference-required' as const,
      reason: 'absent-decoupled-reference' as const,
      offendingPair: null,
      probe: null,
      requiredReferenceWeight: serializeSignedRational(Q.f(1n, BigInt(n + 1))),
    };
  const base = Q.pc({ realNumerator: 1, imaginaryNumerator: 1, denominator: 2 });
  const overlaps = phases.map((x) => Q.serialize(Q.cmul(x, base))),
    probe = evaluateProjectiveProbeCompatibility({ ...r, overlaps });
  if (!probe.fullCompatibility)
    throw new Error('Projective reference witness failed compatibility replay');
  return {
    status: 'fully-compatible' as const,
    reason: null,
    offendingPair: null,
    probe,
    overlaps,
    scope: 'exact-single-particle-projective-reference-geometry-not-hardware-estimation' as const,
  };
}
