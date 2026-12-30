import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Gate = 'h' | 'x' | 'y' | 'z' | 's' | 'sdg' | 't' | 'tdg' | 'cx' | 'cz' | 'ccz';
export interface ExactCliffordTCompositeRequest {
  readonly logicalQubits: number;
  readonly operations: ReadonlyArray<{
    readonly id: string;
    readonly gate: Gate;
    readonly qubits: readonly number[];
  }>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
type Quadratic = { r: SignedRational; s: SignedRational };
type Scalar = { re: Quadratic; im: Quadratic };
/** Exact small symbolic Clifford+T composite in Q(i,√2).
 * Try the eight cyclotomic global phases for a Gaussian-rational
 * representative; failure is an unsupported rationalization, not a
 * proof that no other global phase could work. */
export function certifyExactCliffordTComposite(r: ExactCliffordTCompositeRequest) {
  const q = r.logicalQubits,
    k = 2 ** q;
  if (
    !Number.isSafeInteger(q) ||
    q < 1 ||
    q > 3 ||
    r.operations.length < 1 ||
    r.operations.length > 64 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 10_000_000
  )
    throw new RangeError('Invalid bounded exact Clifford+T composite');
  const work = r.operations.length * (k * k + k * k * k) + k * k * k + 8 * k * k;
  if (work > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork: work, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    z = a.f(0n);
  const Q = (r0 = 0n, s0 = 0n, d = 1n): Quadratic => ({ r: a.f(r0, d), s: a.f(s0, d) });
  const addQ = (x: Quadratic, y: Quadratic): Quadratic => ({
    r: a.add(x.r, y.r),
    s: a.add(x.s, y.s),
  });
  const negQ = (x: Quadratic): Quadratic => ({ r: a.neg(x.r), s: a.neg(x.s) });
  const mulQ = (x: Quadratic, y: Quadratic): Quadratic => ({
    r: a.add(a.mul(x.r, y.r), a.scale(a.mul(x.s, y.s), 2n)),
    s: a.add(a.mul(x.r, y.s), a.mul(x.s, y.r)),
  });
  const add = (x: Scalar, y: Scalar): Scalar => ({ re: addQ(x.re, y.re), im: addQ(x.im, y.im) });
  const neg = (x: Scalar): Scalar => ({ re: negQ(x.re), im: negQ(x.im) });
  const mul = (x: Scalar, y: Scalar): Scalar => ({
    re: addQ(mulQ(x.re, y.re), negQ(mulQ(x.im, y.im))),
    im: addQ(mulQ(x.re, y.im), mulQ(x.im, y.re)),
  });
  const conj = (x: Scalar): Scalar => ({ re: x.re, im: negQ(x.im) });
  const equalQ = (x: Quadratic, y: Quadratic) =>
    a.sub(x.r, y.r).n === 0n && a.sub(x.s, y.s).n === 0n;
  const eq = (x: Scalar, y: Scalar) => equalQ(x.re, y.re) && equalQ(x.im, y.im);
  const zero = { re: Q(), im: Q() },
    one = { re: Q(1n), im: Q() },
    minus = neg(one),
    imag = { re: Q(), im: Q(1n) },
    minusImag = neg(imag);
  const H = { re: Q(0n, 1n, 2n), im: Q() },
    T = { re: Q(0n, 1n, 2n), im: Q(0n, 1n, 2n) };
  type Matrix = Scalar[][];
  const mm = (x: Matrix, y: Matrix) =>
    x.map((row) => y[0]!.map((_, j) => row.reduce((s, v, i) => add(s, mul(v, y[i]![j]!)), zero)));
  const identity = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => (i === j ? one : zero)),
  );
  const seen = new Set<string>();
  let tCount = 0,
    cczCount = 0;
  const matrices = r.operations.map((op) => {
    const arity = ['cx', 'cz'].includes(op.gate) ? 2 : op.gate === 'ccz' ? 3 : 1;
    if (
      !['h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cz', 'ccz'].includes(op.gate) ||
      !op.id ||
      seen.has(op.id) ||
      op.qubits.length !== arity ||
      new Set(op.qubits).size !== arity ||
      op.qubits.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= q)
    )
      throw new RangeError('Invalid symbolic Clifford+T gate');
    seen.add(op.id);
    if (op.gate === 't' || op.gate === 'tdg') tCount++;
    if (op.gate === 'ccz') cczCount++;
    const bit = 1 << op.qubits[0]!,
      second = arity >= 2 ? 1 << op.qubits[1]! : 0,
      third = arity === 3 ? 1 << op.qubits[2]! : 0;
    return Array.from({ length: k }, (_, row) =>
      Array.from({ length: k }, (_, col) => {
        const set = (col & bit) !== 0;
        switch (op.gate) {
          case 'h':
            return row === col || row === (col ^ bit) ? (set && row & bit ? neg(H) : H) : zero;
          case 'x':
            return row === (col ^ bit) ? one : zero;
          case 'y':
            return row === (col ^ bit) ? (set ? minusImag : imag) : zero;
          case 'z':
            return row === col ? (set ? minus : one) : zero;
          case 's':
            return row === col ? (set ? imag : one) : zero;
          case 'sdg':
            return row === col ? (set ? minusImag : one) : zero;
          case 't':
            return row === col ? (set ? T : one) : zero;
          case 'tdg':
            return row === col ? (set ? conj(T) : one) : zero;
          case 'cx':
            return row === (set ? col ^ second : col) ? one : zero;
          case 'cz':
            return row === col ? (set && col & second ? minus : one) : zero;
          case 'ccz':
            return row === col ? (set && col & second && col & third ? minus : one) : zero;
        }
      }),
    );
  });
  const M = matrices.reduce((p, g) => mm(g, p), identity),
    dagger = M.map((row, i) => row.map((_, j) => conj(M[j]![i]!)));
  if (!mm(dagger, M).every((row, i) => row.every((x, j) => eq(x, identity[i]![j]!))))
    throw new Error('Exact Clifford+T composite lost unitarity');
  let phase = one,
    rational: Matrix | null = null,
    phasePower: number | null = null;
  for (let p = 0; p < 8; p++) {
    const candidate = M.map((row) => row.map((x) => mul(phase, x)));
    if (
      candidate.every((row) =>
        row.every((x) => a.sub(x.re.s, z).n === 0n && a.sub(x.im.s, z).n === 0n),
      )
    ) {
      rational = candidate;
      phasePower = p;
      break;
    }
    phase = mul(phase, T);
  }
  const showQ = (x: Quadratic) => ({
    rational: serializeSignedRational(x.r),
    sqrt2: serializeSignedRational(x.s),
  });
  return {
    status: 'exact-unitary-composite' as const,
    requiredWork: work,
    certificate: {
      tCount,
      cczCount,
      unitarityVerified: true as const,
      algebraicMatrix: M.map((row) =>
        row.map((x) => ({ real: showQ(x.re), imaginary: showQ(x.im) })),
      ),
      rationalRepresentative:
        rational === null
          ? null
          : rational.map((row) => row.map((x) => a.serialize({ re: x.re.r, im: x.im.r }))),
      globalRootPhasePower: phasePower,
      rationalizationScope: 'tested-eight-root-phases-only' as const,
    },
    scope: 'exact-small-symbolic-clifford-t-composite-not-hardware' as const,
  };
}
