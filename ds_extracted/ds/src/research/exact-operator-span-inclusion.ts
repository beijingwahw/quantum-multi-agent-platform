import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
  serializeSignedRational,
} from './bounded-complex-rational.js';

type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface ExactOperatorSpanInclusionRequest {
  readonly generators: readonly MatrixInput[];
  readonly targets: readonly MatrixInput[];
  readonly maxRationalBits: number;
  readonly maxWork: number;
}

/** Exact Gaussian-rational operator-span membership, retaining coefficients
 * in the original declared generator list. Rational orthogonal elimination
 * avoids square roots; every accepted target is independently reconstructed. */
export function certifyExactOperatorSpanInclusion(r: ExactOperatorSpanInclusionRequest) {
  const n = r.generators.length,
    m = r.targets.length,
    d = r.generators[0]?.length ?? 0;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(n, 1, 32) ||
    !safe(m, 1, 16) ||
    !safe(d, 1, 16) ||
    !safe(r.maxWork, 1, 10000000) ||
    [...r.generators, ...r.targets].some((x) => x.length !== d || x.some((row) => row.length !== d))
  )
    throw new RangeError('Invalid bounded exact operator span dimensions');
  const requiredWork = (n + m) * n * (2 * d * d + 2 * n) + (m + 2 * n) * n * d * d;
  const scope =
    'exact-gaussian-rational-operator-span-membership-not-channel-or-hardware-authentication' as const;
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits);
  const parse = (x: MatrixInput) => x.flatMap((row) => row.map(a.pc));
  const generators = r.generators.map(parse),
    targets = r.targets.map(parse);
  type Vector = GaussianRational[];
  const equal = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const subtract = (v: Vector, w: Vector, z: GaussianRational) =>
    v.map((x, i) => a.cadd(x, a.cscale(a.cmul(z, w[i]!), -1n)));
  const orthogonal: Array<{ vector: Vector; coefficients: Vector; norm: ReturnType<typeof a.f> }> =
    [];
  const projection = (v: Vector, b: (typeof orthogonal)[number]) =>
    a.cscale(a.dot(b.vector, v), b.norm.d, b.norm.n);
  for (const [i, g] of generators.entries()) {
    let residual = [...g],
      coefficients = Array.from({ length: n }, (_, j) => (j === i ? a.one : a.zero));
    for (const b of orthogonal) {
      const z = projection(residual, b);
      residual = subtract(residual, b.vector, z);
      coefficients = subtract(coefficients, b.coefficients, z);
    }
    const norm = a.normV(residual);
    if (orthogonal.some((b) => !equal(a.dot(b.vector, residual), a.zero)))
      throw new Error('Exact operator orthogonal elimination invariant');
    const rebuilt = Array.from({ length: d * d }, (_, k) =>
      generators.reduce((sum, v, j) => a.cadd(sum, a.cmul(coefficients[j]!, v[k]!)), a.zero),
    );
    if (!rebuilt.every((x, j) => equal(x, residual[j]!)))
      throw new Error('Exact operator basis reconstruction mismatch');
    if (norm.n !== 0n) orthogonal.push({ vector: residual, coefficients, norm });
  }
  const records = targets.map((v) => {
    let residual = [...v],
      coefficients = Array<GaussianRational>(n).fill(a.zero);
    for (const b of orthogonal) {
      const z = projection(residual, b);
      residual = subtract(residual, b.vector, z);
      coefficients = coefficients.map((x, i) => a.cadd(x, a.cmul(z, b.coefficients[i]!)));
    }
    const replay = Array.from({ length: d * d }, (_, i) =>
      generators.reduce((s, g, j) => a.cadd(s, a.cmul(coefficients[j]!, g[i]!)), a.zero),
    );
    if (!replay.every((x, i) => equal(a.cadd(x, residual[i]!), v[i]!)))
      throw new Error('Exact operator span coefficient replay mismatch');
    const norm = a.normV(residual);
    return {
      contained: norm.n === 0n,
      coefficients: coefficients.map(a.serialize),
      residualSquaredNorm: serializeSignedRational(norm),
    };
  });
  return {
    status: records.every((x) => x.contained)
      ? ('exact-target-span-included' as const)
      : ('target-outside-declared-span' as const),
    scope,
    requiredWork,
    certificate: { generatorRank: orthogonal.length, targets: records },
  };
}
