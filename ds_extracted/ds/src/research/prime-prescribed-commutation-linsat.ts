import { createHash } from 'node:crypto';
export interface PrimePrescribedCommutationLinSatRequest {
  readonly prime: number;
  readonly commutation: ReadonlyArray<readonly number[]>;
  readonly equations: ReadonlyArray<{
    readonly coefficients: readonly number[];
    readonly target: number;
  }>;
  readonly maximumAlgebraWork: number;
}
type Label = { x: number[]; z: number[]; phase: number };
const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
function prime(p: number) {
  if (!valid(p, 2, 97)) return false;
  for (let q = 2; q * q <= p; q++) if (p % q === 0) return false;
  return true;
}
/** Constructive prime Lin-Sat with prescribed alternating commutation,
 * arXiv:2612.47354v1 Theorem 16 and Corollary 17. Labels represent
 * exp(pi i phase/p) X^x Z^z; phase arithmetic is modulo 2p. */
export function solvePrimePrescribedCommutationLinSat(
  input: PrimePrescribedCommutationLinSatRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-prime-alternating-commutation-operator-linear-satisfiability-minimal-Pauli-realization' as const,
    p = r.prime,
    n = r.commutation.length,
    m = r.equations.length;
  const mod = (x: number) => ((x % p) + p) % p,
    phase = (x: number) => ((x % (2 * p)) + 2 * p) % (2 * p);
  if (
    !prime(p) ||
    !valid(n, 1, 128) ||
    !valid(m, 1, 128) ||
    !valid(r.maximumAlgebraWork, 1, 100000000) ||
    r.commutation.some((row) => row.length !== n || row.some((x) => !valid(x, 0, p - 1))) ||
    r.equations.some(
      (e) =>
        e.coefficients.length !== n ||
        e.coefficients.some((x) => !valid(x, 0, p - 1)) ||
        !valid(e.target, 0, p - 1),
    )
  )
    throw new RangeError('Invalid prime Lin-Sat dimensions or entries');
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (
        (i === j && r.commutation[i]![j] !== 0) ||
        mod(r.commutation[i]![j]! + r.commutation[j]![i]!) !== 0
      )
        throw new RangeError('Commutation matrix must be alternating');
  const estimatedWork =
    8 * n * n * n + 8 * m * n * n + 8 * m * m * (n + m) + 8 * m * n + 8 * p * n * n;
  if (estimatedWork > r.maximumAlgebraWork)
    return { status: 'prime-linsat-work-withheld' as const, scope, certificate: null };
  for (let t = 0; t < m; t++)
    for (let i = 0; i < n; i++)
      if (r.equations[t]!.coefficients[i] !== 0)
        for (let j = i + 1; j < n; j++)
          if (r.equations[t]!.coefficients[j] !== 0 && r.commutation[i]![j] !== 0)
            return {
              status: 'prime-linsat-local-compatibility-withheld' as const,
              scope,
              certificate: { equation: t, variables: [i, j], commutator: r.commutation[i]![j]! },
            };
  const dot = (x: readonly number[], y: readonly number[]) =>
    x.reduce((a, b, i) => mod(a + b * y[i]!), 0);
  for (let t = 0; t < m; t++)
    for (let i = 0; i < n; i++) {
      const value = dot(r.commutation[i]!, r.equations[t]!.coefficients);
      if (value !== 0)
        return {
          status: 'prime-linsat-noncentral-equation-unsatisfiable' as const,
          scope,
          certificate: { equation: t, variable: i, commutator: value },
        };
    }
  const inv = (a: number) => {
    for (let x = 1; x < p; x++) if (mod(a * x) === 1) return x;
    throw new Error('zero inverse');
  };
  const residual = r.commutation.map((x) => [...x]),
    labels: Label[] = Array.from({ length: n }, () => ({ x: [], z: [], phase: 0 }));
  for (;;) {
    let i = -1,
      j = -1;
    for (let a = 0; a < n && i < 0; a++)
      for (let b = a + 1; b < n; b++)
        if (residual[a]![b] !== 0) {
          i = a;
          j = b;
          break;
        }
    if (i < 0) break;
    const u = residual[i]![j]!,
      X = residual[i]!.slice(),
      Z = residual.map((row) => mod(row[j]! * inv(u)));
    for (let k = 0; k < n; k++) {
      labels[k]!.x.push(X[k]!);
      labels[k]!.z.push(Z[k]!);
    }
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++)
        residual[a]![b] = mod(residual[a]![b]! - Z[a]! * X[b]! + Z[b]! * X[a]!);
  }
  const qudits = labels[0]!.x.length;
  for (const a of labels) a.phase = phase((p - 1) * dot(a.x, a.z)) % 2;
  const multiply = (a: Label, b: Label): Label => ({
    x: a.x.map((v, i) => mod(v + b.x[i]!)),
    z: a.z.map((v, i) => mod(v + b.z[i]!)),
    phase: phase(a.phase + b.phase + 2 * dot(a.z, b.x)),
  });
  const power = (a: Label, k: number): Label => ({
    x: a.x.map((v) => mod(k * v)),
    z: a.z.map((v) => mod(k * v)),
    phase: phase(k * a.phase + k * (k - 1) * dot(a.z, a.x)),
  });
  const identity = (): Label => ({
    x: Array<number>(qudits).fill(0),
    z: Array<number>(qudits).fill(0),
    phase: 0,
  });
  const equationValues = (ls: Label[]) =>
    r.equations.map((e) => {
      const product = e.coefficients.reduce((a, k, i) => multiply(a, power(ls[i]!, k)), identity());
      if (
        product.x.some((x) => x !== 0) ||
        product.z.some((x) => x !== 0) ||
        product.phase % 2 !== 0
      )
        throw new Error('Central equation did not yield a pth-root scalar');
      return product.phase / 2;
    });
  const initial = equationValues(labels);
  const solve = (rhs: readonly number[]) => {
    const aug = r.equations.map((e, i) => [
      ...e.coefficients,
      rhs[i]!,
      ...Array.from({ length: m }, (_, j) => +(i === j)),
    ]);
    let row = 0;
    const pivots: number[] = [];
    for (let col = 0; col < n && row < m; col++) {
      const ix = aug.findIndex((a, i) => i >= row && a[col] !== 0);
      if (ix < 0) continue;
      [aug[row], aug[ix]] = [aug[ix]!, aug[row]!];
      const a = aug[row]!,
        f = inv(a[col]!);
      for (let j = 0; j < a.length; j++) a[j] = mod(a[j]! * f);
      for (let i = 0; i < m; i++)
        if (i !== row) {
          const b = aug[i]!,
            x = b[col]!;
          if (x) for (let j = 0; j < b.length; j++) b[j] = mod(b[j]! - x * a[j]!);
        }
      pivots.push(col);
      row++;
    }
    const bad = aug.find((a) => a.slice(0, n).every((x) => x === 0) && a[n] !== 0);
    if (bad)
      return { kind: 'inconsistent' as const, witness: bad.slice(n + 1), nonzeroRhs: bad[n]! };
    const solution = Array<number>(n).fill(0);
    for (let i = 0; i < pivots.length; i++) solution[pivots[i]!] = aug[i]![n]!;
    return { kind: 'satisfiable' as const, solution };
  };
  const classical = solve(r.equations.map((e) => e.target)),
    correction = solve(r.equations.map((e, i) => mod(e.target - initial[i]!)));
  const base = labels.map((a) => ({ x: [...a.x], z: [...a.z], phase: a.phase }));
  let assignment: Label[] | null = null;
  if (correction.kind === 'satisfiable') {
    assignment = labels.map((a, i) => ({
      ...a,
      phase: phase(a.phase + 2 * correction.solution[i]!),
    }));
    if (!equationValues(assignment).every((v, i) => v === r.equations[i]!.target))
      throw new Error('Solved phases do not verify');
  }
  const payload = {
    minimalPauliQudits: qudits,
    hilbertDimension: String(BigInt(p) ** BigInt(qudits)),
    base,
    initialEquationPhases: initial,
    classical,
    correction,
    assignment,
    operatorSatisfiable: assignment !== null,
    classicalSatisfiable: classical.kind === 'satisfiable',
    contextualGap: assignment !== null && classical.kind === 'inconsistent',
    algebraWorkUpperEstimate: estimatedWork,
    physicalContextualityExperimentExecuted: false as const,
  };
  return {
    status:
      assignment !== null
        ? ('certified-prime-linsat-operator-satisfiable' as const)
        : ('certified-prime-linsat-phase-inconsistent' as const),
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
