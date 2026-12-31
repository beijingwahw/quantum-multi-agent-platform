import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';

type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface ExactLogicalCodeTransportRequest {
  readonly sourceCode: MatrixInput;
  readonly targetCode: MatrixInput;
  /** Old data tensor explicitly prepared pure ancilla in the declared order. */
  readonly preparedAncilla: readonly GaussianRationalInput[];
  readonly physicalUnitary: MatrixInput;
  readonly intendedLogicalUnitary: MatrixInput;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}

/** Verify an explicit finite unitary transports one code isometry to another
 * (possibly enlarged with a declared pure ancilla) without leakage and with
 * the intended logical unitary up to a common phase. No locality/synthesis
 * or assumption of physically noiseless ancilla preparation is inferred. */
export function certifyExactLogicalCodeTransport(r: ExactLogicalCodeTransportRequest) {
  const k = r.sourceCode.length,
    base = r.sourceCode[0]?.length ?? 0,
    d = r.targetCode[0]?.length ?? 0,
    f = r.preparedAncilla.length;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(k, 2, 8) ||
    !safe(base, k, 16) ||
    !safe(d, k, 16) ||
    !safe(f, 1, 8) ||
    base * f !== d ||
    (base & (base - 1)) !== 0 ||
    (d & (d - 1)) !== 0 ||
    (f & (f - 1)) !== 0 ||
    r.sourceCode.some((row) => row.length !== base) ||
    r.targetCode.length !== k ||
    r.targetCode.some((row) => row.length !== d) ||
    r.physicalUnitary.length !== d ||
    r.physicalUnitary.some((row) => row.length !== d) ||
    r.intendedLogicalUnitary.length !== k ||
    r.intendedLogicalUnitary.some((row) => row.length !== k) ||
    !safe(r.maxWork, 1, 10000000)
  )
    throw new RangeError('Invalid finite exact code transport dimensions');
  const requiredWork = d * d * d + 2 * d * d * k + 4 * d * k * k + 2 * k * k * k;
  const scope =
    'exact-declared-unitary-code-transport-with-pure-ancilla-not-physical-preparation-or-synthesis' as const;
  if (requiredWork > r.maxWork)
    return { status: 'work-budget-exhausted' as const, scope, requiredWork, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits);
  const parse = (m: MatrixInput) => m.map((row) => row.map(a.pc));
  const source = parse(r.sourceCode),
    target = parse(r.targetCode),
    U = parse(r.physicalUnitary),
    intended = parse(r.intendedLogicalUnitary),
    ancilla = r.preparedAncilla.map(a.pc);
  const equal = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const orthonormal = (v: GaussianRational[][]) =>
    v.every((x, i) => v.every((y, j) => equal(a.dot(x, y), i === j ? a.one : a.zero)));
  if (!orthonormal(source) || !orthonormal(target) || !equal(a.dot(ancilla, ancilla), a.one))
    throw new RangeError(
      'Source/target bases or explicit ancilla are not exactly normalized isometries',
    );
  if (!orthonormal(U) || !orthonormal(intended))
    throw new RangeError('Code transport matrices must be exactly unitary');
  const embedded = source.map((v) => v.flatMap((x) => ancilla.map((y) => a.cmul(x, y))));
  const output = embedded.map((v) =>
    U.map((row) => row.reduce((s, x, i) => a.cadd(s, a.cmul(x, v[i]!)), a.zero)),
  );
  const logical = target.map((v) => output.map((w) => a.dot(v, w)));
  const leaks = output.map((v, j) =>
    a.normV(
      v.map((x, i) => {
        const replay = target.reduce(
          (sum, w, l) => a.cadd(sum, a.cmul(w[i]!, logical[l]![j]!)),
          a.zero,
        );
        return a.cadd(x, a.cscale(replay, -1n));
      }),
    ),
  );
  const common = { scope, requiredWork };
  if (leaks.some((x) => x.n !== 0n))
    return {
      ...common,
      status: 'transport-leaks-outside-target-code' as const,
      certificate: { leakSquaredNorms: leaks.map(serializeSignedRational) },
    };
  if (!orthonormal(logical)) throw new Error('Exact code transport logical isometry mismatch');
  let phase: GaussianRational | null = null;
  for (let i = 0; i < k && phase === null; i++)
    for (let j = 0; j < k; j++) {
      const norm = a.norm(intended[i]![j]!);
      if (norm.n !== 0n) {
        phase = a.cscale(a.cmul(logical[i]![j]!, a.conj(intended[i]![j]!)), norm.d, norm.n);
        break;
      }
    }
  const commonPhase = phase;
  const matches =
    commonPhase !== null &&
    equal(a.cmul(commonPhase, a.conj(commonPhase)), a.one) &&
    logical.every((row, i) => row.every((x, j) => equal(x, a.cmul(commonPhase, intended[i]![j]!))));
  const serialize = (m: GaussianRational[][]) => m.map((row) => row.map(a.serialize));
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        basis: 'exact-code-transport-v1',
        source: serialize(source),
        target: serialize(target),
        ancilla: ancilla.map(a.serialize),
        unitary: serialize(U),
        intended: serialize(intended),
      }),
    )
    .digest('hex');
  return {
    ...common,
    status: matches
      ? ('exact-intended-logical-code-transport' as const)
      : ('logical-transport-target-not-matched' as const),
    certificate: {
      digest,
      logicalUnitary: serialize(logical),
      globalPhase: matches ? a.serialize(commonPhase) : null,
      leakSquaredNorms: leaks.map(serializeSignedRational),
      addedRegisterQubits: Math.log2(f),
      sourceDimension: base,
      targetDimension: d,
    },
  };
}
