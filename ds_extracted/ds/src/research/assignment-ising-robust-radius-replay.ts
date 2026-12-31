import {
  decodeCouplingKey,
  toIsing,
  toAssignmentQubo,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import { digestRoundedHostIsing } from '../core/qpu/rounded-ising-model-digest.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import type {
  AssignmentIsingRobustRadiusRequest,
  certifyAssignmentIsingRobustRadius,
} from './assignment-ising-robust-radius.js';
export type AssignmentIsingRobustRadiusReport = ReturnType<
  typeof certifyAssignmentIsingRobustRadius
>;
/** Independent direct-state replay of actual rounded Ising energy, original
 * hard welfare, robust reference cover and exact XOR disagreement slopes,
 * without trusting Gray-code cache computation. */
export function verifyAssignmentIsingRobustRadius(
  problem: AssignmentProblem,
  input: AssignmentIsingRobustRadiusRequest,
  claimed: AssignmentIsingRobustRadiusReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    model = structuredClone(problem),
    n = model.taskIds.length * model.agentIds.length,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !['hard-feasibility', 'hard-optimality'].includes(r.mode) ||
    !Number.isFinite(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    r.additiveTolerance > 1e12 ||
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 1 ||
    r.maxStates > 65536 ||
    !Number.isSafeInteger(r.maxPairWork) ||
    r.maxPairWork < 1 ||
    r.maxPairWork > 20000000
  )
    throw new RangeError('Invalid Ising radius replay request');
  if (
    p.status !== 'positive-strict-cover-radius' &&
    p.status !== 'no-nonnegative-cover-radius' &&
    p.status !== 'vacuous-unbounded-cover-radius'
  )
    return { status: 'producer-withheld' as const, certificate: null };
  if (n > 16 || 2 ** n > r.maxStates)
    return mismatch('complete declared state population exceeds cap');
  const S = 2 ** n,
    ising = toIsing(model),
    qubo = toAssignmentQubo(model),
    edges = [...ising.J].map(([key, v]) => ({
      ...decodeCouplingKey(key, n),
      units: exactBinary64Units(v),
    })),
    qedges = [...qubo.quadratic].map(([key, v]) => ({
      ...decodeCouplingKey(key, n),
      units: exactBinary64Units(v),
    })),
    H = ising.h.map(exactBinary64Units),
    Q = qubo.linear.map(exactBinary64Units),
    m = model.taskIds.length,
    a = model.agentIds.length,
    eps = exactBinary64Units(r.additiveTolerance),
    rows = [];
  if (S * (2 * n + edges.length + qedges.length + model.couplings.size + 1) > 5000000)
    return mismatch('independent nominal population exceeds cap');
  for (let state = 0; state < S; state++) {
    const bits = Array.from({ length: n }, (_, i) => (state >> i) & 1),
      spins = bits.map((x) => (x === 0 ? 1n : -1n)),
      agents = new Set<number>();
    let valid = true;
    for (let t = 0; t < m; t++) {
      let count = 0;
      for (let j = 0; j < a; j++)
        if (bits[t * a + j] === 1) {
          count++;
          if (model.ineligible[t]![j] || agents.has(j)) valid = false;
          agents.add(j);
        }
      if (count !== 1) valid = false;
    }
    const welfare =
        model.weights.flat().reduce((s, x, i) => s + exactBinary64Units(x) * BigInt(bits[i]!), 0n) +
        [...model.couplings].reduce((s, [k, x]) => {
          const { q1, q2 } = decodeCouplingKey(k, n);
          return s + exactBinary64Units(x) * BigInt(bits[q1]! * bits[q2]!);
        }, 0n),
      energy =
        exactBinary64Units(ising.offset) +
        H.reduce((s, x, i) => s + x * spins[i]!, 0n) +
        edges.reduce((s, x) => s + x.units * spins[x.q1]! * spins[x.q2]!, 0n),
      qe =
        exactBinary64Units(qubo.offset) +
        Q.reduce((s, x, i) => s + x * BigInt(bits[i]!), 0n) +
        qedges.reduce((s, x) => s + x.units * BigInt(bits[x.q1]! * bits[x.q2]!), 0n);
    rows.push({ state, valid, welfare, energy, qe, spins });
  }
  const feasible = rows.filter((x) => x.valid),
    bad = rows.filter((x) => !x.valid);
  if (!feasible.length) return mismatch('hard feasible nominal population absent');
  const best = feasible.map((x) => x.welfare).reduce((a, b) => (a > b ? a : b)),
    minGood = feasible.map((x) => x.energy).reduce((a, b) => (a < b ? a : b)),
    minBad = bad.length ? bad.map((x) => x.energy).reduce((a, b) => (a < b ? a : b)) : null,
    gap = minBad === null ? null : minBad - minGood,
    anchor = rows[0]!.energy - rows[0]!.qe,
    abs = (x: bigint) => (x < 0n ? -x : x),
    error = rows.map((x) => abs(x.energy - x.qe - anchor)).reduce((a, b) => (a > b ? a : b));
  const nominal = {
    status: 'complete',
    statesVisited: S,
    feasibleStates: feasible.length,
    isingModelDigest: digestRoundedHostIsing(ising),
    marginNumerator: gap === null ? null : String(gap),
    allNearGroundHardFeasible: gap === null || gap > eps,
    allFeasibleGroundStatesHardOptimal: feasible
      .filter((x) => x.energy === minGood)
      .every((x) => x.welfare === best),
    relativeEnergyErrorMaxNumerator: String(error),
    exponent2: -1074,
    scope: 'exact-rounded-host-ising-polynomial-census-not-device-programming',
  };
  if (JSON.stringify(nominal) !== JSON.stringify(p.nominal))
    return mismatch('independent rounded Ising nominal proof differs');
  const allowed = feasible.filter((x) => r.mode === 'hard-feasibility' || x.welfare === best),
    excluded = rows.filter((x) => !x.valid || (r.mode === 'hard-optimality' && x.welfare !== best));
  if (
    p.excludedStates !== excluded.length ||
    !Object.is(p.exactIndependentBoxCriterion, true) ||
    !Object.is(p.scope, 'uniform-absolute-radius-on-present-host-ising-terms-not-device')
  )
    return mismatch('allowed/excluded model scope differs');
  if (!excluded.length)
    return p.status === 'vacuous-unbounded-cover-radius' &&
      Object.is(p.strictRadiusCeiling, null) &&
      Object.is(p.witness, null) &&
      p.work === 0
      ? {
          status: 'verified-assignment-Ising-robust-radius' as const,
          certificate: { strictRadiusCeiling: null, hardwareExecuted: false as const },
        }
      : mismatch('vacuous radius claim differs');
  if (p.status === 'vacuous-unbounded-cover-radius')
    return mismatch('nonempty excluded population in vacuous claim');
  const degrees = Array<number>(n).fill(0);
  for (const e of edges) {
    degrees[e.q1] = degrees[e.q1]! + 1;
    degrees[e.q2] = degrees[e.q2]! + 1;
  }
  const prework =
    1 + n + edges.length + degrees.reduce((s, d, i) => s + 2 ** (n - i - 1) * (3 + 2 * d), 0);
  if (
    prework + allowed.length * excluded.length > r.maxPairWork ||
    allowed.length * excluded.length * (n + edges.length) > 20000000
  )
    return { status: 'independent-Ising-radius-replay-work-withheld' as const, certificate: null };
  type Ratio = { num: bigint; den: number; reference: number; alternative: number };
  const gt = (x: Ratio, y: Ratio) => x.num * BigInt(y.den) > y.num * BigInt(x.den);
  let limit: Ratio | null = null;
  for (const x of excluded) {
    let row: Ratio | null = null;
    for (const y of allowed) {
      const den =
          2 *
          (x.spins.reduce((s, v, i) => s + (v === y.spins[i] ? 0 : 1), 0) +
            edges.reduce(
              (s, e) =>
                s + (x.spins[e.q1]! * x.spins[e.q2]! === y.spins[e.q1]! * y.spins[e.q2]! ? 0 : 1),
              0,
            )),
        ratio = { num: x.energy - y.energy - eps, den, reference: y.state, alternative: x.state };
      if (!row || gt(ratio, row)) row = ratio;
    }
    if (!row) return mismatch('allowed reference missing');
    if (!limit || gt(limit, row)) limit = row;
  }
  if (!limit) return mismatch('limiting excluded state missing');
  const ceiling = {
      numerator: String(limit.num),
      denominator: limit.den,
      exponent2: -1074,
      strict: true,
    },
    bits = (x: number) => Array.from({ length: n }, (_, i) => String((x >> i) & 1)).join(''),
    witness = { referenceBits: bits(limit.reference), excludedBits: bits(limit.alternative) };
  if (
    JSON.stringify([
      p.status,
      p.work,
      p.precomputedStateWork,
      p.pairedStateComparisons,
      p.strictRadiusCeiling,
      p.witness,
    ]) !==
    JSON.stringify([
      limit.num > 0n ? 'positive-strict-cover-radius' : 'no-nonnegative-cover-radius',
      prework + allowed.length * excluded.length,
      prework,
      allowed.length * excluded.length,
      ceiling,
      witness,
    ])
  )
    return mismatch('independent Ising strict radius and work census differs');
  return {
    status: 'verified-assignment-Ising-robust-radius' as const,
    certificate: { strictRadiusCeiling: ceiling, hardwareExecuted: false as const },
  };
}
