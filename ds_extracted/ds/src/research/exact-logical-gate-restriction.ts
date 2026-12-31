import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface ExactLogicalGateRestrictionRequest {
  readonly codeVectors: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly physicalUnitary: MatrixInput;
  readonly intendedLogicalUnitary?: MatrixInput;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Exact finite code-space restriction and Clifford-generator test.
 * General rational complex adapted code, not a stabilizer-code assumption.
 * No claim that the physical operation is locality-preserving. */
export function certifyExactLogicalGateRestriction(r: ExactLogicalGateRestrictionRequest) {
  const k = r.codeVectors.length,
    d = r.codeVectors[0]?.length ?? 0;
  if (
    d < 2 ||
    d > 16 ||
    k < 2 ||
    k > 8 ||
    k > d ||
    (k & (k - 1)) !== 0 ||
    r.codeVectors.some((v) => v.length !== d) ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 10_000_000
  )
    throw new RangeError('Invalid bounded exact logical gate dimensions');
  const logicalQubits = Math.log2(k);
  const requiredWork =
    d * d * d + d * k * k + d * d * k + 2 * k * k * d + 4 * logicalQubits * k * k * k;
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    parse = (x: MatrixInput, n: number) => {
      if (x.length !== n || x.some((row) => row.length !== n))
        throw new RangeError('Invalid exact gate matrix shape');
      return x.map((row) => row.map(a.pc));
    };
  type Matrix = GaussianRational[][];
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const dagger = (x: Matrix) => x.map((row, i) => row.map((_, j) => a.conj(x[j]![i]!)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      y[0]!.map((_, j) => row.reduce((s, v, i) => a.cadd(s, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  const mv = (x: Matrix, v: readonly GaussianRational[]) =>
    x.map((row) => row.reduce((s, x1, i) => a.cadd(s, a.cmul(x1, v[i]!)), a.zero));
  const isUnitary = (x: Matrix) =>
    mul(dagger(x), x).every((row, i) => row.every((v, j) => eq(v, i === j ? a.one : a.zero)));
  const u = parse(r.physicalUnitary, d);
  if (!isUnitary(u)) throw new RangeError('Physical gate must be exactly unitary');
  const code = r.codeVectors.map((v) => v.map(a.pc));
  for (let i = 0; i < k; i++)
    for (let j = 0; j < k; j++)
      if (!eq(a.dot(code[i]!, code[j]!), i === j ? a.one : a.zero))
        throw new RangeError('Code basis not orthonormal');
  const output = code.map((v) => mv(u, v)),
    L = code.map((v) => output.map((w) => a.dot(v, w)));
  const leaks = output.map((v, j) =>
    a.normV(
      v.map((x, i) =>
        a.cadd(
          x,
          a.cscale(
            code.reduce((s, w, l) => a.cadd(s, a.cmul(w[i]!, L[l]![j]!)), a.zero),
            -1n,
          ),
        ),
      ),
    ),
  );
  const common = {
    requiredWork,
    scope: 'exact-finite-code-space-logical-gate-not-locality-or-hardware' as const,
  };
  if (leaks.some((x) => x.n !== 0n))
    return {
      ...common,
      status: 'physical-gate-leaks-outside-code' as const,
      certificate: { leakSquaredNorms: leaks.map(serializeSignedRational) },
    };
  if (!isUnitary(L)) throw new Error('Code-preserving logical restriction not unitary');
  let intendedMatch: null | { matches: boolean; globalPhase: GaussianRationalInput | null } = null;
  if (r.intendedLogicalUnitary !== undefined) {
    const target = parse(r.intendedLogicalUnitary, k);
    if (!isUnitary(target)) throw new RangeError('Intended logical gate must be exactly unitary');
    let phase: GaussianRational | null = null;
    for (let i = 0; i < k && phase === null; i++)
      for (let j = 0; j < k; j++) {
        const norm = a.norm(target[i]![j]!);
        if (norm.n > 0n) {
          phase = a.cscale(a.cmul(L[i]![j]!, a.conj(target[i]![j]!)), norm.d, norm.n);
          break;
        }
      }
    if (phase === null) throw new Error('Unitary target has no nonzero entry');
    const matches =
      a.norm(phase).n === a.norm(phase).d &&
      L.every((row, i) => row.every((x, j) => eq(x, a.cmul(phase, target[i]![j]!))));
    intendedMatch = { matches, globalPhase: matches ? a.serialize(phase) : null };
  }
  const parity = (x: number) => {
    let q = 0;
    for (; x !== 0; x &= x - 1) q ^= 1;
    return q;
  };
  const pauliImage = (op: Matrix) => {
    const x = op.findIndex((row) => !eq(row[0]!, a.zero));
    if (x < 0) return null;
    const phase = op[x]![0]!;
    const allowedPhases = [
      a.one,
      a.cscale(a.one, -1n),
      { re: a.f(0n), im: a.f(1n) },
      { re: a.f(0n), im: a.f(-1n) },
    ];
    if (!allowedPhases.some((p) => eq(phase, p))) return null;
    let z = 0;
    for (let i = 0; i < logicalQubits; i++) {
      const b = 1 << i,
        v = op[b ^ x]![b]!;
      if (eq(v, a.cscale(phase, -1n))) z |= b;
      else if (!eq(v, phase)) return null;
    }
    for (let b = 0; b < k; b++)
      for (let row = 0; row < k; row++) {
        const expected = row === (b ^ x) ? a.cscale(phase, parity(b & z) ? -1n : 1n) : a.zero;
        if (!eq(op[row]![b]!, expected)) return null;
      }
    return { xMask: x, zMask: z, phase: a.serialize(phase) };
  };
  const generatorImages = [];
  for (let i = 0; i < logicalQubits; i++)
    for (const kind of ['X', 'Z'] as const) {
      const bit = 1 << i;
      const P = Array.from({ length: k }, (_, row) =>
        Array.from({ length: k }, (_, col) =>
          kind === 'X'
            ? row === (col ^ bit)
              ? a.one
              : a.zero
            : row === col
              ? a.cscale(a.one, col & bit ? -1n : 1n)
              : a.zero,
        ),
      );
      const image = pauliImage(mul(mul(L, P), dagger(L)));
      generatorImages.push({ qubit: i, kind, image });
    }
  return {
    ...common,
    status: 'exact-code-preserving-logical-gate' as const,
    certificate: {
      leakSquaredNorms: leaks.map(serializeSignedRational),
      logicalUnitary: L.map((row) => row.map(a.serialize)),
      intendedMatch,
      isLogicalClifford: generatorImages.every((g) => g.image !== null),
      generatorImages,
    },
  };
}
