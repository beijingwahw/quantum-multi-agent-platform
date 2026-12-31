import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';

export interface PassiveMidpointLossRequest {
  readonly initial: readonly GaussianRationalInput[];
  /** H is Hermitian and K=C†C at each declared physical midpoint. */
  readonly steps: ReadonlyArray<{
    readonly duration: { readonly numerator: number; readonly denominator: number };
    readonly hamiltonian: ReadonlyArray<readonly GaussianRationalInput[]>;
    readonly lossFactor: ReadonlyArray<readonly GaussianRationalInput[]>;
  }>;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}

/** Exact finite midpoint contractivity/loss identity. This is a classical
 * certificate for the declared discrete trajectory, not an oracle circuit
 * or a continuous-time approximation error certificate. */
export function certifyPassiveMidpointLoss(r: PassiveMidpointLossRequest) {
  const n = r.initial.length;
  if (
    n < 1 ||
    n > 16 ||
    r.steps.length > 128 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 2_000_000
  )
    throw new RangeError('Invalid bounded passive midpoint request');
  let work = 0;
  for (const step of r.steps) {
    if (
      !Number.isSafeInteger(step.duration.numerator) ||
      step.duration.numerator <= 0 ||
      !Number.isSafeInteger(step.duration.denominator) ||
      step.duration.denominator <= 0 ||
      step.hamiltonian.length !== n ||
      step.hamiltonian.some((row) => row.length !== n) ||
      step.lossFactor.length > 32 ||
      step.lossFactor.some((row) => row.length !== n)
    )
      throw new RangeError('Invalid passive midpoint dimensions or duration');
    work += 3 * n * n * n + (step.lossFactor.length + 3) * n * n;
  }
  if (work > r.maxWork)
    return { status: 'work-budget-exhausted' as const, requiredWork: work, trajectory: null };
  const a = boundedComplexRational(r.maxRationalBits),
    z = a.f(0n);
  const equal = (x: GaussianRational, y: GaussianRational) =>
    x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d;
  const isZero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n;
  const neg = (x: GaussianRational) => a.cscale(x, -1n);
  const div = (x: GaussianRational, y: GaussianRational) => {
    const norm = a.norm(y);
    if (norm.n === 0n) throw new Error('Singular midpoint matrix despite declared passivity');
    return a.cscale(a.cmul(x, a.conj(y)), norm.d, norm.n);
  };
  const mv = (mat: ReadonlyArray<readonly GaussianRational[]>, v: readonly GaussianRational[]) =>
    mat.map((row) => row.reduce((sum, x, i) => a.cadd(sum, a.cmul(x, v[i]!)), a.zero));
  let x = r.initial.map(a.pc),
    loss = z;
  const initialNorm = a.normV(x),
    records = [];
  for (const [index, step] of r.steps.entries()) {
    const h = step.hamiltonian.map((row) => row.map(a.pc)),
      c = step.lossFactor.map((row) => row.map(a.pc)),
      delta = a.f(BigInt(step.duration.numerator), BigInt(step.duration.denominator));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (!equal(h[i]![j]!, a.conj(h[j]![i]!)))
          throw new RangeError('Passive midpoint Hamiltonian must be exactly Hermitian');
    const mat = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => {
        const k = c.reduce((sum, row) => a.cadd(sum, a.cmul(a.conj(row[i]!), row[j]!)), a.zero);
        const hpart = h[i]![j]!,
          ih = { re: a.neg(hpart.im), im: hpart.re };
        return a.cadd(i === j ? a.one : a.zero, a.cscale(a.cadd(ih, k), delta.n, 2n * delta.d));
      }),
    );
    // Solve (I+delta/2 (iH+C†C)) y=x using exact Gaussian elimination.
    const aug = mat.map((row, i) => [...row, x[i]!]);
    for (let j = 0; j < n; j++) {
      const pivot = aug.findIndex((row, i) => i >= j && !isZero(row[j]!));
      if (pivot < 0) throw new Error('Missing exact passive midpoint pivot');
      [aug[j], aug[pivot]] = [aug[pivot]!, aug[j]!];
      const divisor = aug[j]![j]!;
      aug[j] = aug[j]!.map((v) => div(v, divisor));
      for (let i = 0; i < n; i++)
        if (i !== j) {
          const mult = aug[i]![j]!;
          if (!isZero(mult))
            aug[i] = aug[i]!.map((v, k) => a.cadd(v, neg(a.cmul(mult, aug[j]![k]!))));
        }
    }
    const y = aug.map((row) => row[n]!);
    if (mv(mat, y).some((v, i) => !equal(v, x[i]!)))
      throw new Error('Passive midpoint exact residual mismatch');
    const before = a.normV(x),
      output = y.map((v, i) => a.cadd(a.cscale(v, 2n), neg(x[i]!)));
    const after = a.normV(output),
      stepLoss = a.scale(a.normV(mv(c, y)), 2n * delta.n, delta.d);
    if (a.sub(a.sub(before, after), stepLoss).n !== 0n || stepLoss.n < 0n)
      throw new Error('Passive midpoint energy identity mismatch');
    loss = a.add(loss, stepLoss);
    records.push({
      index,
      inputSquaredNorm: serializeSignedRational(before),
      outputSquaredNorm: serializeSignedRational(after),
      lostSquaredNorm: serializeSignedRational(stepLoss),
      endpoint: output.map(a.serialize),
    });
    x = output;
  }
  const finalNorm = a.normV(x);
  if (a.sub(a.sub(initialNorm, finalNorm), loss).n !== 0n)
    throw new Error('Passive midpoint telescoped loss mismatch');
  return {
    status: 'exact-discrete-passivity' as const,
    requiredWork: work,
    trajectory: {
      steps: records,
      initialSquaredNorm: serializeSignedRational(initialNorm),
      finalSquaredNorm: serializeSignedRational(finalNorm),
      totalLostSquaredNorm: serializeSignedRational(loss),
      endpoint: x.map(a.serialize),
    },
    scope: 'exact-rational-midpoint-loss-identity-not-continuous-oracle-simulation' as const,
  };
}
