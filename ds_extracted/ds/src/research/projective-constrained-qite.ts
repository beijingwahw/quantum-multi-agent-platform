import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';

type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
type Vector = readonly GaussianRational[];
export interface ProjectiveConstrainedQiteRequest {
  readonly state: readonly GaussianRationalInput[];
  readonly hamiltonian: MatrixInput;
  readonly constraints: readonly MatrixInput[];
  readonly generatorPool: readonly MatrixInput[];
  readonly maxIntegerBits: number;
}
/** Exact pointwise CQITE geometry, arXiv:2612.46788v1 Eqs. 2, 12–23.
 * Rational dense reference, not a finite-step or trajectory error guarantee.
 * Orthogonalization handles redundant directions exactly, without numerical
 * cutoff or a claim that nonunique coefficients are minimum norm.
 */
export function certifyProjectiveConstrainedQite(request: ProjectiveConstrainedQiteRequest) {
  const n = request.state.length;
  if (n < 1 || n > 16 || request.constraints.length > 8 || request.generatorPool.length > 16)
    throw new RangeError('Invalid bounded CQITE dimensions');
  const A = boundedComplexRational(request.maxIntegerBits);
  const zero = A.f(0n),
    one = A.f(1n);
  const eq = (a: SignedRational, b: SignedRational) => a.n === b.n && a.d === b.d;
  const ceq = (a: GaussianRational, b: GaussianRational) => eq(a.re, b.re) && eq(a.im, b.im);
  const divide = (a: SignedRational, b: SignedRational) => {
    if (b.n === 0n) throw new Error('Rational division by zero');
    return A.f(a.n * b.d * (b.n < 0n ? -1n : 1n), a.d * (b.n < 0n ? -b.n : b.n));
  };
  const psi = request.state.map(A.pc);
  if (!eq(A.normV(psi), one)) throw new RangeError('CQITE requires an exactly normalized state');
  const blank = () => Array<GaussianRational>(n).fill(A.zero);
  const add = (a: Vector, b: Vector) => a.map((v, i) => A.cadd(v, b[i]!));
  const scale = (a: Vector, s: SignedRational) =>
    a.map((v) => ({ re: A.mul(v.re, s), im: A.mul(v.im, s) }));
  const subtract = (a: Vector, b: Vector) => add(a, scale(b, A.neg(one)));
  const minusI = (a: Vector) => a.map((v) => ({ re: v.im, im: A.neg(v.re) }));
  const dot = (a: Vector, b: Vector) => A.dot(a, b).re;
  const norm2 = (a: Vector) => A.normV(a);
  const mat = (input: MatrixInput) => {
    if (input.length !== n || input.some((row) => row.length !== n))
      throw new RangeError('CQITE matrix dimension mismatch');
    const matrix = input.map((row) => row.map(A.pc));
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++)
        if (!ceq(matrix[i]![j]!, A.conj(matrix[j]![i]!)))
          throw new RangeError('CQITE operators must be Hermitian');
    return matrix;
  };
  const multiply = (matrix: readonly Vector[], vector: Vector) =>
    matrix.map((row) => row.reduce((sum, x, i) => A.cadd(sum, A.cmul(x, vector[i]!)), A.zero));
  const H = mat(request.hamiltonian),
    B = request.constraints.map(mat),
    P = request.generatorPool.map(mat);
  // Constraint operators are the commuting observables of the paper.
  for (let i = 0; i < B.length; i++)
    for (let j = 0; j < i; j++)
      for (let k = 0; k < n; k++) {
        const e = blank();
        e[k] = A.one;
        if (
          subtract(multiply(B[i]!, multiply(B[j]!, e)), multiply(B[j]!, multiply(B[i]!, e))).some(
            (z) => z.re.n !== 0n || z.im.n !== 0n,
          )
        )
          throw new RangeError('CQITE constraint operators must commute');
      }
  const centered = (operator: readonly Vector[]) => {
    const action = multiply(operator, psi),
      mean = A.dot(psi, action);
    if (mean.im.n !== 0n) throw new Error('Hermitian expectation invariant');
    return subtract(action, scale(psi, mean.re));
  };
  const h = centered(H),
    constraints = B.map(centered);
  interface Projection {
    readonly vector: Vector;
    readonly coefficients: readonly SignedRational[];
    readonly rank: number;
  }
  // Each orthogonal basis vector retains its exact combination of input columns.
  function replay(columns: readonly Vector[], coefficients: readonly SignedRational[]): Vector {
    return columns.reduce((sum, column, i) => add(sum, scale(column, coefficients[i]!)), blank());
  }
  function project(target: Vector, columns: readonly Vector[]): Projection {
    interface Basis {
      readonly vector: Vector;
      readonly combination: readonly SignedRational[];
      readonly squaredNorm: SignedRational;
    }
    const basis: Basis[] = [];
    for (let i = 0; i < columns.length; i++) {
      let vector = columns[i]!;
      let combination = Array.from({ length: columns.length }, (_, j) => (i === j ? one : zero));
      for (const q of basis) {
        const c = divide(dot(q.vector, vector), q.squaredNorm);
        vector = subtract(vector, scale(q.vector, c));
        combination = combination.map((v, j) => A.sub(v, A.mul(c, q.combination[j]!)));
      }
      const squaredNorm = norm2(vector);
      if (squaredNorm.n !== 0n) basis.push({ vector, combination, squaredNorm });
    }
    let vector: Vector = blank();
    let coefficients = Array<SignedRational>(columns.length).fill(zero);
    for (const q of basis) {
      const c = divide(dot(q.vector, target), q.squaredNorm);
      vector = add(vector, scale(q.vector, c));
      coefficients = coefficients.map((v, j) => A.add(v, A.mul(c, q.combination[j]!)));
    }
    const residual = subtract(target, vector);
    if (
      columns.some((column) => dot(column, residual).n !== 0n) ||
      norm2(subtract(replay(columns, coefficients), vector)).n !== 0n
    )
      throw new Error('CQITE orthogonality or coefficient replay invariant');
    return { vector, coefficients, rank: basis.length };
  }
  const uncorrected = scale(h, A.neg(one));
  const removed = project(uncorrected, constraints);
  const exact = subtract(uncorrected, removed.vector);
  const raw = P.map((operator) => minusI(multiply(operator, psi))),
    phase = minusI(psi);
  const jointColumns = [...raw, phase];
  const zeroFit = project(exact, raw),
    jointFit = project(exact, jointColumns);
  // Optional stronger local fit: restrict coefficients to the exact nullspace
  // of all first-order constraint rates rather than assuming the pool preserves them.
  function nullspace(rows: SignedRational[][], width: number): SignedRational[][] {
    const pivots: number[] = [];
    for (let column = 0; column < width; column++) {
      const pivot = rows.findIndex((row, i) => i >= pivots.length && row[column]!.n !== 0n);
      if (pivot < 0) continue;
      const r = pivots.length;
      [rows[r], rows[pivot]] = [rows[pivot]!, rows[r]!];
      const divisor = rows[r][column]!;
      rows[r] = rows[r].map((v) => divide(v, divisor));
      for (let i = 0; i < rows.length; i++)
        if (i !== r && rows[i]![column]!.n !== 0n) {
          const v = rows[i]![column]!;
          rows[i] = rows[i]!.map((x, j) => A.sub(x, A.mul(v, rows[r]![j]!)));
        }
      pivots.push(column);
    }
    return Array.from({ length: width }, (_, i) => i)
      .filter((i) => !pivots.includes(i))
      .map((free) => {
        const vector = Array<SignedRational>(width).fill(zero);
        vector[free] = one;
        pivots.forEach((column, i) => {
          vector[column] = A.neg(rows[i]![free]!);
        });
        return vector;
      });
  }
  const feasibleCombinations = nullspace(
    constraints.map((b) => jointColumns.map((column) => dot(b, column))),
    jointColumns.length,
  );
  const feasibleColumns = feasibleCombinations.map((combination) =>
    jointColumns.reduce((sum, column, i) => add(sum, scale(column, combination[i]!)), blank()),
  );
  const feasibleFit0 = project(exact, feasibleColumns);
  const feasibleFit: Projection = {
    ...feasibleFit0,
    coefficients: jointColumns.map((_, j) =>
      feasibleFit0.coefficients.reduce(
        (sum, c, i) => A.add(sum, A.mul(c, feasibleCombinations[i]![j]!)),
        zero,
      ),
    ),
  };
  const rate = (observable: Vector, tangent: Vector) => A.scale(dot(observable, tangent), 2n);
  const serialize = serializeSignedRational;
  function summarize(fit: Projection) {
    return {
      rank: fit.rank,
      coefficients: fit.coefficients.map(serialize),
      tangent: fit.vector.map(A.serialize),
      residualSquared: serialize(norm2(subtract(exact, fit.vector))),
      constraintRates: constraints.map((b) => serialize(rate(b, fit.vector))),
      energyRate: serialize(rate(h, fit.vector)),
      phaseDirectionComponent: serialize(dot(phase, fit.vector)),
    };
  }
  const rez = norm2(subtract(exact, zeroFit.vector)),
    rej = norm2(subtract(exact, jointFit.vector));
  const gain = A.sub(rez, rej),
    difference = norm2(subtract(jointFit.vector, zeroFit.vector));
  if (
    gain.n < 0n ||
    !eq(gain, difference) ||
    gain.n > 0n !== (dot(phase, zeroFit.vector).n !== 0n) ||
    dot(phase, jointFit.vector).n !== 0n
  )
    throw new Error('CQITE Pythagorean identity failed');
  const bothPreserve = constraints.every(
    (b) => rate(b, zeroFit.vector).n === 0n && rate(b, jointFit.vector).n === 0n,
  );
  const exactEnergyRate = rate(h, exact);
  if (!eq(exactEnergyRate, A.scale(norm2(exact), -2n)))
    throw new Error('CQITE exact descent identity failed');
  if (
    bothPreserve &&
    !eq(A.sub(rate(h, jointFit.vector), rate(h, zeroFit.vector)), A.scale(gain, -2n))
  )
    throw new Error('CQITE conditional fitted descent identity failed');
  const feasibleResidual = norm2(subtract(exact, feasibleFit.vector));
  if (
    constraints.some((b) => rate(b, feasibleFit.vector).n !== 0n) ||
    norm2(subtract(replay(jointColumns, feasibleFit.coefficients), feasibleFit.vector)).n !== 0n ||
    !eq(rate(h, feasibleFit.vector), A.add(exactEnergyRate, A.scale(feasibleResidual, 2n))) ||
    A.sub(feasibleResidual, rej).n < 0n
  )
    throw new Error('CQITE feasible projected descent invariant');
  return {
    constraintMultipliers: removed.coefficients.map(serialize),
    constraintRank: removed.rank,
    exactTangent: exact.map(A.serialize),
    exactEnergyRate: serialize(exactEnergyRate),
    zeroPhase: summarize(zeroFit),
    jointPhase: summarize(jointFit),
    constraintPreservingJoint: summarize(feasibleFit),
    residualGain: serialize(gain),
    strictGain: gain.n > 0n,
    bothPreserveConstraints: bothPreserve,
    conditionalEnergyDescentIdentity: bothPreserve,
  };
}
