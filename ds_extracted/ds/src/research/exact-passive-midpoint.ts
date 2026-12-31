import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';

type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface ExactPassiveMidpointRequest {
  /** Hermitian transport H and explicitly factored dissipation K = C†C. */
  readonly transport: MatrixInput;
  readonly dissipationFactor: MatrixInput;
  readonly stepNumerator: number;
  readonly stepDenominator: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}

/** Exact finite midpoint contraction for generator -iH-C†C.
 * Certify the all-input matrix identity, not just one trajectory.
 * No continuous-time error or quantum-query claim is inferred. */
export function certifyExactPassiveMidpoint(r: ExactPassiveMidpointRequest) {
  const d = r.transport.length,
    k = r.dissipationFactor.length;
  const integer = (x: number, lo: number, hi: number) =>
    Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    d < 1 ||
    d > 16 ||
    k > 32 ||
    r.transport.some((row) => row.length !== d) ||
    r.dissipationFactor.some((row) => row.length !== d) ||
    !integer(r.stepNumerator, 1, 1000000) ||
    !integer(r.stepDenominator, 1, 1000000) ||
    !integer(r.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid bounded passive midpoint dimensions or step');
  const a = boundedComplexRational(r.maxRationalBits);
  const requiredWork = 12 * d * d * d + 4 * k * d * d + 8 * d * d;
  const scope =
    'exact-finite-midpoint-passivity-not-continuous-time-error-or-query-complexity' as const;
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork, scope, certificate: null };
  type Matrix = GaussianRational[][];
  const parse = (x: MatrixInput) => x.map((row) => row.map(a.pc));
  const H = parse(r.transport),
    C = parse(r.dissipationFactor);
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const zero = (z: GaussianRational) => z.re.n === 0n && z.im.n === 0n;
  const dagger = (x: Matrix) =>
    Array.from({ length: x[0]!.length }, (_, i) => x.map((row) => a.conj(row[i]!)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      y[0]!.map((_, j) => row.reduce((sum, v, i) => a.cadd(sum, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  const sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n));
  const ident = Array.from({ length: d }, (_, i) =>
    Array.from({ length: d }, (_, j) => (i === j ? a.one : a.zero)),
  );
  const matrixEq = (x: Matrix, y: Matrix) =>
    x.every((row, i) => row.every((v, j) => eq(v, y[i]![j]!)));
  if (!matrixEq(H, dagger(H)))
    throw new RangeError('Passive midpoint transport must be exactly Hermitian');
  const K = k === 0 ? ident.map((row) => row.map(() => a.zero)) : mul(dagger(C), C),
    G = H.map((row, i) => row.map((v, j) => sub({ re: v.im, im: a.neg(v.re) }, K[i]![j]!)));
  const step = a.f(BigInt(r.stepNumerator), BigInt(r.stepDenominator));
  const left = G.map((row, i) =>
    row.map((v, j) => sub(ident[i]![j]!, a.cscale(v, step.n, 2n * step.d))),
  );
  // Invert I - ΔG/2 over the exact field. A passive generator makes it nonsingular.
  const aug = left.map((row, i) => [...row, ...ident[i]!]);
  for (let p = 0; p < d; p++) {
    let q = p;
    while (q < d && zero(aug[q]![p]!)) q++;
    if (q === d) throw new Error('Passive midpoint nonsingularity invariant');
    [aug[p], aug[q]] = [aug[q]!, aug[p]!];
    const pivot = aug[p]![p]!,
      norm = a.norm(pivot);
    const inv = a.cscale(a.conj(pivot), norm.d, norm.n);
    aug[p] = aug[p]!.map((v) => a.cmul(v, inv));
    for (let i = 0; i < d; i++)
      if (i !== p) {
        const entry = aug[i]![p]!;
        if (!zero(entry)) aug[i] = aug[i]!.map((v, j) => sub(v, a.cmul(entry, aug[p]![j]!)));
      }
  }
  const M = aug.map((row) => row.slice(d));
  if (!matrixEq(mul(left, M), ident) || !matrixEq(mul(M, left), ident))
    throw new Error('Exact midpoint inverse replay mismatch');
  const P = M.map((row, i) => row.map((v, j) => sub(a.cscale(v, 2n), ident[i]![j]!)));
  const loss = mul(C, M),
    rawGram = k === 0 ? ident.map((row) => row.map(() => a.zero)) : mul(dagger(loss), loss),
    productGram = mul(dagger(P), P);
  const weight = a.f(2n * step.n, step.d);
  const lossGram = rawGram.map((row) => row.map((v) => a.cscale(v, weight.n, weight.d)));
  const difference = productGram.map((row, i) => row.map((v, j) => sub(ident[i]![j]!, v)));
  if (!matrixEq(lossGram, difference)) throw new Error('Exact midpoint passivity Gram mismatch');
  const serialize = (x: Matrix) => x.map((row) => row.map(a.serialize));
  return {
    status: 'certified' as const,
    requiredWork,
    scope,
    certificate: {
      propagator: serialize(P),
      midpointMap: serialize(M),
      lossMap: serialize(loss),
      lossWeight: serializeSignedRational(weight),
      lossGram: serialize(lossGram),
      allInputPassivityVerified: true as const,
    },
  };
}
