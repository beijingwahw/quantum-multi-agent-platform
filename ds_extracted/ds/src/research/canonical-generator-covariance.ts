import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';

type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
type Matrix = GaussianRational[][];
export interface CanonicalGeneratorCovarianceRequest {
  readonly dimension: number;
  /** Images of E_jk, in j*d+k order. No complete positivity is assumed. */
  readonly generatorImages: readonly MatrixInput[];
  readonly unitaryGenerators: ReadonlyArray<{ readonly id: string; readonly matrix: MatrixInput }>;
  readonly maxRationalBits: number;
}

/** Certify the canonical, traceless Hamiltonian extraction and separate
 * covariance of the exact finite generator under declared unitary generators.
 * This checks a single time-local generator, not physicality of an entire
 * reduced dynamical family or divisibility. */
export function certifyCanonicalGeneratorCovariance(r: CanonicalGeneratorCovarianceRequest) {
  const d = r.dimension;
  if (
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d > 4 ||
    r.generatorImages.length !== d * d ||
    r.unitaryGenerators.length < 1 ||
    r.unitaryGenerators.length > 16
  )
    throw new RangeError('Invalid finite canonical covariance dimensions');
  const a = boundedComplexRational(r.maxRationalBits);
  const zero = (): Matrix =>
    Array.from({ length: d }, () => Array<GaussianRational>(d).fill(a.zero));
  const basis = (j: number, k: number) => {
    const e = zero();
    e[j]![k] = a.one;
    return e;
  };
  const parse = (m: MatrixInput) => {
    if (m.length !== d || m.some((row) => row.length !== d))
      throw new RangeError('Invalid canonical generator matrix shape');
    return m.map((row) => row.map(a.pc));
  };
  const add = (x: Matrix, y: Matrix) => x.map((row, i) => row.map((v, j) => a.cadd(v, y[i]![j]!)));
  const scale = (x: Matrix, c: GaussianRational) => x.map((row) => row.map((v) => a.cmul(v, c)));
  const minus = { re: a.f(-1n), im: a.f(0n) };
  const sub = (x: Matrix, y: Matrix) => add(x, scale(y, minus));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      Array.from({ length: d }, (_, j) =>
        row.reduce((sum, v, k) => a.cadd(sum, a.cmul(v, y[k]![j]!)), a.zero),
      ),
    );
  const dagger = (x: Matrix) => x.map((row, i) => row.map((_, j) => a.conj(x[j]![i]!)));
  const isZero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n;
  const eq = (x: Matrix, y: Matrix) => sub(x, y).every((row) => row.every(isZero));
  const comm = (x: Matrix, y: Matrix) => sub(mul(x, y), mul(y, x));
  const trace = (x: Matrix) => x.reduce((sum, row, i) => a.cadd(sum, row[i]!), a.zero);
  const images = r.generatorImages.map(parse);
  let h = zero();
  for (let j = 0; j < d; j++)
    for (let k = 0; k < d; k++) {
      if (!isZero(trace(images[j * d + k]!)) || !eq(images[j * d + k]!, dagger(images[k * d + j]!)))
        throw new RangeError('Generator must be trace annihilating and Hermiticity preserving');
      h = add(h, comm(basis(j, k), images[k * d + j]!));
    }
  h = scale(h, { re: a.f(0n), im: a.f(-1n, BigInt(2 * d)) });
  if (!eq(h, dagger(h)) || !isZero(trace(h)))
    throw new Error('Canonical Hamiltonian trace/Hermiticity invariant violated');
  const coherent = Array.from({ length: d * d }, (_, l) =>
    scale(comm(h, basis(Math.floor(l / d), l % d)), { re: a.f(0n), im: a.f(-1n) }),
  );
  const dissipative = images.map((v, l) => sub(v, coherent[l]!));
  const apply = (op: readonly Matrix[], x: Matrix) => {
    let result = zero();
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++) result = add(result, scale(op[j * d + k]!, x[j]![k]!));
    return result;
  };
  const identity = zero();
  for (let i = 0; i < d; i++) identity[i]![i] = a.one;
  const seen = new Set<string>();
  const checks = r.unitaryGenerators.map((g) => {
    if (!g.id || seen.has(g.id))
      throw new RangeError('Duplicate/empty symmetry generator identity');
    seen.add(g.id);
    const u = parse(g.matrix),
      ud = dagger(u);
    if (!eq(mul(u, ud), identity) || !eq(mul(ud, u), identity))
      throw new RangeError('Symmetry matrix must be exactly unitary');
    const conj = (m: Matrix) => mul(mul(u, m), ud);
    const firstMismatch = (op: readonly Matrix[]) => {
      for (let l = 0; l < d * d; l++)
        if (!eq(apply(op, conj(basis(Math.floor(l / d), l % d))), conj(op[l]!))) return l;
      return null;
    };
    const full = firstMismatch(images),
      hamiltonian = firstMismatch(coherent),
      dissipator = firstMismatch(dissipative);
    const commutingH = eq(comm(h, u), zero());
    if (
      commutingH !== (hamiltonian === null) ||
      (full === null) !== (hamiltonian === null && dissipator === null)
    )
      throw new Error('Canonical covariance decomposition invariant violated');
    return {
      id: g.id,
      fullCovariant: full === null,
      hamiltonianCovariant: hamiltonian === null,
      dissipatorCovariant: dissipator === null,
      firstFullMismatch: full,
      firstHamiltonianMismatch: hamiltonian,
      firstDissipatorMismatch: dissipator,
    };
  });
  return {
    canonicalHamiltonian: h.map((row) => row.map(a.serialize)),
    canonicalDissipatorImages: dissipative.map((m) => m.map((row) => row.map(a.serialize))),
    checks,
    covariantUnderDeclaredGenerators: checks.every((x) => x.fullCovariant),
    scope:
      'exact-single-time-local-generator-covariance-not-cp-divisibility-or-microscopic-model' as const,
  };
}
