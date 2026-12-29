import { createHash } from 'node:crypto';
import {
  assignmentObjectiveDigest,
  decodeCouplingKey,
  decodeAssignment,
  isValidAssignment,
  toAssignmentQubo,
  toIsing,
  validateAssignmentProblem,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { QuantumEngineError } from '../utils/errors.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
interface Polynomial {
  linear: bigint[];
  quadratic: Map<number, bigint>;
  offset: bigint;
  exponent2: -1074 | -1076;
}
export interface ExactAssignmentCompilerOptions {
  readonly maxCoefficientWork?: number;
  readonly maxSpectrumStates?: number;
  readonly maxSpectrumWork?: number;
}
const abs = (v: bigint) => (v < 0n ? -v : v);
const canonical = (p: Polynomial, n: number) => ({
  exponent2: p.exponent2,
  linearUnits: p.linear.map(String),
  quadratic: [...p.quadratic]
    .filter(([, v]) => v !== 0n)
    .sort(([a], [b]) => a - b)
    .map(([key, v]) => ({ ...decodeCouplingKey(key, n), units: v.toString() })),
  offsetUnits: p.offset.toString(),
});
const plus = (p: Map<number, bigint>, k: number, x: bigint) => p.set(k, (p.get(k) ?? 0n) + x);
function differenceBound(a: Polynomial, b: Polynomial) {
  const keys = new Set([...a.quadratic.keys(), ...b.quadratic.keys()]);
  return (
    abs(a.offset - b.offset) +
    a.linear.reduce((s, x, i) => s + abs(x - b.linear[i]!), 0n) +
    [...keys].reduce((s, k) => s + abs((a.quadratic.get(k) ?? 0n) - (b.quadratic.get(k) ?? 0n)), 0n)
  );
}
function evaluate(p: Polynomial, state: number, n: number, ising: boolean) {
  let e = p.offset;
  for (let i = 0; i < n; i++) {
    const bit = (state >>> i) & 1;
    e += p.linear[i]! * BigInt(ising ? 1 - 2 * bit : bit);
  }
  for (const [key, u] of p.quadratic) {
    const { q1, q2 } = decodeCouplingKey(key, n),
      a = (state >>> q1) & 1,
      b = (state >>> q2) & 1;
    e += u * BigInt(ising ? (1 - 2 * a) * (1 - 2 * b) : a * b);
  }
  return e;
}
/** Exact dyadic Hamiltonian lowering from the declared assignment primitives.
 * QUBO uses 2^-1074 units; Ising uses 2^-1076 units to avoid even subnormal
 * division loss. Actual binary64 hardware export is audited separately, with
 * an all-state coefficient L1 error bound and optional exhaustive ground-set
 * comparison. This does not claim actual device quantization or performance. */
export function certifyExactAssignmentCompiler(
  problem: AssignmentProblem,
  options: ExactAssignmentCompilerOptions = {},
) {
  validateAssignmentProblem(problem);
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    N = m * n;
  const maxCoefficientWork = options.maxCoefficientWork ?? 2_000_000,
    maxSpectrumStates = options.maxSpectrumStates ?? 65536,
    maxSpectrumWork = options.maxSpectrumWork ?? 5_000_000;
  if (
    !Number.isSafeInteger(maxCoefficientWork) ||
    maxCoefficientWork < 1 ||
    maxCoefficientWork > 2_000_000 ||
    !Number.isSafeInteger(maxSpectrumStates) ||
    maxSpectrumStates < 0 ||
    maxSpectrumStates > 65536 ||
    !Number.isSafeInteger(maxSpectrumWork) ||
    maxSpectrumWork < 1 ||
    maxSpectrumWork > 5_000_000 ||
    N > 4096 ||
    N * (m + n + 1) + problem.couplings.size > maxCoefficientWork
  )
    throw new RangeError('Exact assignment compiler admission bound exceeded');
  const one = exactBinary64Units(problem.penaltyOneHot),
    cap = exactBinary64Units(problem.penaltyCapacity);
  const q: Polynomial = {
    linear: Array.from(
      { length: N },
      (_, i) =>
        -exactBinary64Units(problem.weights[Math.floor(i / n)]![i % n]!) -
        one +
        (problem.ineligible[Math.floor(i / n)]![i % n] ? 2n * one : 0n),
    ),
    quadratic: new Map(),
    offset: one * BigInt(m),
    exponent2: -1074,
  };
  for (let t = 0; t < m; t++)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) plus(q.quadratic, (t * n + a) * N + t * n + b, 2n * one);
  for (let a = 0; a < n; a++)
    for (let t = 0; t < m; t++)
      for (let u = t + 1; u < m; u++) plus(q.quadratic, (t * n + a) * N + u * n + a, cap);
  for (const [k, v] of problem.couplings) plus(q.quadratic, k, -exactBinary64Units(v));
  const z: Polynomial = {
    linear: q.linear.map((x) => -2n * x),
    quadratic: new Map(q.quadratic),
    offset: 4n * q.offset + 2n * q.linear.reduce((s, x) => s + x, 0n),
    exponent2: -1076,
  };
  for (const [k, v] of q.quadratic) {
    const { q1, q2 } = decodeCouplingKey(k, N);
    z.linear[q1]! -= v;
    z.linear[q2]! -= v;
    z.offset += v;
  }
  const sourceProblemDigest = assignmentObjectiveDigest(problem, 'hardware-qubo'),
    exactQubo = canonical(q, N),
    exactIsing = canonical(z, N);
  let roundedQ: Polynomial | null = null,
    roundedZ: Polynomial | null = null;
  try {
    const x = toAssignmentQubo(problem);
    roundedQ = {
      linear: x.linear.map(exactBinary64Units),
      quadratic: new Map([...x.quadratic].map(([k, v]) => [k, exactBinary64Units(v)])),
      offset: exactBinary64Units(x.offset),
      exponent2: -1074,
    };
  } catch (error) {
    if (
      !(error instanceof QuantumEngineError) ||
      !error.message.includes('coefficients exceed finite range')
    )
      throw error;
  } // Host export may exceed finite binary64 range.
  try {
    const x = toIsing(problem);
    roundedZ = {
      linear: x.h.map((v) => 4n * exactBinary64Units(v)),
      quadratic: new Map([...x.J].map(([k, v]) => [k, 4n * exactBinary64Units(v)])),
      offset: 4n * exactBinary64Units(x.offset),
      exponent2: -1076,
    };
  } catch (error) {
    if (
      !(error instanceof QuantumEngineError) ||
      !error.message.includes('coefficients exceed finite range')
    )
      throw error;
  }
  const qb = roundedQ === null ? null : differenceBound(q, roundedQ),
    zb = roundedZ === null ? null : differenceBound(z, roundedZ);
  const states = N <= 16 ? 2 ** N : Infinity,
    exhaustive =
      states <= maxSpectrumStates &&
      states *
        (N +
          q.quadratic.size +
          z.quadratic.size +
          (roundedQ?.quadratic.size ?? 0) +
          (roundedZ?.quadratic.size ?? 0) +
          1) <=
        maxSpectrumWork;
  let ground: bigint | null = null,
    second: bigint | null = null,
    groundCount = 0,
    maxQ = 0n,
    maxZ = 0n,
    qMin: bigint | null = null,
    zMin: bigint | null = null,
    qGround: number[] = [],
    zGround: number[] = [],
    exactGround = new Set<number>();
  if (exhaustive)
    for (let state = 0; state < states; state++) {
      const qe = evaluate(q, state, N, false),
        ze = evaluate(z, state, N, true);
      if (4n * qe !== ze) throw new Error('Exact QUBO/Ising lowering identity failed');
      if (ground === null || qe < ground) {
        second = ground;
        ground = qe;
        groundCount = 1;
        exactGround = new Set([state]);
      } else if (qe === ground) {
        groundCount++;
        exactGround.add(state);
      } else if (second === null || qe < second) second = qe;
      if (roundedQ !== null) {
        const e = evaluate(roundedQ, state, N, false),
          d = abs(e - qe);
        if (d > maxQ) maxQ = d;
        if (qMin === null || e < qMin) {
          qMin = e;
          qGround = [state];
        } else if (e === qMin) qGround.push(state);
      }
      if (roundedZ !== null) {
        const e = evaluate(roundedZ, state, N, true),
          d = abs(e - ze);
        if (d > maxZ) maxZ = d;
        if (zMin === null || e < zMin) {
          zMin = e;
          zGround = [state];
        } else if (e === zMin) zGround.push(state);
      }
    }
  if (exhaustive && ((qb !== null && maxQ > qb) || (zb !== null && maxZ > zb)))
    throw new Error('Exact coefficient error bound contradicted');
  const gap = ground !== null && second !== null ? second - ground : null;
  const hardValid = (state: number) => isValidAssignment(problem, decodeAssignment(state, m, n));
  const audit = (
    p: Polynomial | null,
    bound: bigint | null,
    error: bigint,
    minima: number[],
    ising: boolean,
  ) => ({
    status:
      p === null
        ? 'binary64-export-unavailable'
        : bound === 0n
          ? 'exact-coefficients'
          : 'rounded-coefficients',
    exponent2: ising ? (-1076 as const) : (-1074 as const),
    l1AllStateErrorUpperUnits: bound?.toString() ?? null,
    actualMaxAbsoluteErrorUnits: exhaustive && p !== null ? error.toString() : null,
    roundedGroundCount: exhaustive && p !== null ? minima.length : null,
    roundedGroundAllHardFeasible: exhaustive && p !== null ? minima.every(hardValid) : null,
    roundedGroundSubsetOfExact:
      exhaustive && p !== null ? minima.every((k) => exactGround.has(k)) : null,
    strictGapSufficientForGroundContainment:
      gap !== null && bound !== null ? (ising ? 4n * gap : gap) > 2n * bound : null,
  });
  return {
    sourceProblemDigest,
    compilerDigest: createHash('sha256')
      .update(JSON.stringify({ sourceProblemDigest, exactQubo, exactIsing }))
      .digest('hex'),
    variables: N,
    exactQubo,
    exactIsing,
    exactAlgebraicIdentity: true,
    enumeratedStates: exhaustive ? states : 0,
    exactPrimitiveGroundCount: exhaustive ? groundCount : null,
    exactPrimitiveGroundAllHardFeasible: exhaustive ? [...exactGround].every(hardValid) : null,
    exactPrimitiveGroundEnergyUnits: ground?.toString() ?? null,
    strictNonGroundGapUnits: gap?.toString() ?? null,
    roundedQuboAudit: audit(roundedQ, qb, maxQ, qGround, false),
    roundedIsingAudit: audit(roundedZ, zb, maxZ, zGround, true),
    hardwareAdvantageClaimAllowed: false as const,
  };
}
