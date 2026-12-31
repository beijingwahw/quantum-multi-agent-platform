import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface NonpauliKnillLaflammeRequest {
  /** One vector per logical basis state, with a common physical dimension. */
  readonly codeVectors: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly errors: ReadonlyArray<{
    readonly id: string;
    readonly family: 'existing' | 'new';
    readonly matrix: MatrixInput;
  }>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Exact finite non-Pauli Knill-Laflamme certificate over the combined
 * error list, including cross-products and coherent sums as supplied.
 * Also evaluates the paper's normalized Frobenius violation; no recovery
 * circuit, channel normalization, or optimal code search is inferred. */
export function certifyNonpauliKnillLaflamme(r: NonpauliKnillLaflammeRequest) {
  const k = r.codeVectors.length,
    d = r.codeVectors[0]?.length ?? 0,
    m = r.errors.length;
  if (
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20_000_000 ||
    k < 1 ||
    k > 16 ||
    d < k ||
    d > 64 ||
    m < 1 ||
    m > 32 ||
    r.codeVectors.some((v) => v.length !== d)
  )
    throw new RangeError('Invalid finite non-Pauli code dimensions');
  const seen = new Set<string>();
  for (const e of r.errors) {
    const family: unknown = e.family;
    if (
      !e.id ||
      seen.has(e.id) ||
      (family !== 'existing' && family !== 'new') ||
      e.matrix.length !== d ||
      e.matrix.some((row) => row.length !== d)
    )
      throw new RangeError('Invalid non-Pauli error manifest');
    seen.add(e.id);
  }
  const requiredWork = d * k * k + m * k * d * d + m * m * k * k * (d + 2);
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    vectors = r.codeVectors.map((v) => v.map(a.pc));
  const eq = (x: ReturnType<typeof a.pc>, y: ReturnType<typeof a.pc>) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const sub = (x: ReturnType<typeof a.pc>, y: ReturnType<typeof a.pc>) =>
    a.cadd(x, a.cscale(y, -1n));
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++)
      if (!eq(a.dot(vectors[i]!, vectors[j]!), i === j ? a.one : a.zero))
        throw new RangeError('Code basis must be exactly orthonormal');
  const images = r.errors.map((e) => {
    const matrix = e.matrix.map((row) => row.map(a.pc));
    return vectors.map((v) =>
      matrix.map((row) => row.reduce((sum, x, j) => a.cadd(sum, a.cmul(x, v[j]!)), a.zero)),
    );
  });
  let loss = a.f(0n),
    pairFailures = 0,
    crossPairFailures = 0;
  const alpha: Array<Array<ReturnType<typeof a.serialize>>> = Array.from({ length: m }, () => []);
  let firstFailure: {
    leftErrorId: string;
    rightErrorId: string;
    leftFamily: string;
    rightFamily: string;
    logicalRow: number;
    logicalColumn: number;
    residual: ReturnType<typeof a.serialize>;
  } | null = null;
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const compression = Array.from({ length: k }, (_, a1) =>
        Array.from({ length: k }, (_, b) => a.dot(images[i]![a1]!, images[j]![b]!)),
      );
      const mean = a.cscale(
        compression.reduce((sum, row, l) => a.cadd(sum, row[l]!), a.zero),
        1n,
        BigInt(k),
      );
      alpha[i]!.push(a.serialize(mean));
      let failed = false;
      for (let u = 0; u < k; u++)
        for (let v = 0; v < k; v++) {
          const residual = sub(compression[u]![v]!, u === v ? mean : a.zero);
          const square = a.norm(residual);
          loss = a.add(loss, square);
          if (square.n !== 0n) {
            failed = true;
            firstFailure ??= {
              leftErrorId: r.errors[i]!.id,
              rightErrorId: r.errors[j]!.id,
              leftFamily: r.errors[i]!.family,
              rightFamily: r.errors[j]!.family,
              logicalRow: u,
              logicalColumn: v,
              residual: a.serialize(residual),
            };
          }
        }
      if (failed) {
        pairFailures++;
        if (r.errors[i]!.family !== r.errors[j]!.family) crossPairFailures++;
      }
    }
  const normalizedLoss = a.scale(loss, 1n, BigInt(k * m * m));
  return {
    status:
      pairFailures === 0
        ? ('exact-correctable-combined-span' as const)
        : ('combined-span-not-correctable' as const),
    requiredWork,
    certificate: {
      logicalDimension: k,
      physicalDimension: d,
      orderedErrorPairs: m * m,
      pairFailures,
      crossPairFailures,
      alpha,
      normalizedLoss: serializeSignedRational(normalizedLoss),
      firstFailure,
    },
    scope: 'exact-declared-dense-error-span-not-recovery-circuit-or-device' as const,
  };
}
