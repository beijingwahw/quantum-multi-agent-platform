import {
  toAssignmentQubo,
  toIsing,
  decodeCouplingKey,
  type AssignmentProblem,
  type AssignmentQubo,
} from '../core/quantum-optimizer.js';
import {
  freezeQaoaLandscape,
  auditQaoaMatchedLandscape,
  type QaoaLandscapePlan,
  type QaoaLandscapePolynomial,
  type QaoaCostLayer,
} from './qaoa-landscape-audit.js';

function polynomial(q: AssignmentQubo): QaoaLandscapePolynomial {
  return {
    constant: q.offset,
    linear: Array.from(q.linear),
    couplings: [...q.quadratic]
      .filter(([, v]) => v !== 0)
      .map(([key, v]) => {
        const { q1, q2 } = decodeCouplingKey(key, q.nVariables);
        return { i: q1, j: q2, coefficient: v };
      }),
  };
}
/** Actual assignment compiler cost/penalty decomposition and direct
 * independent quarter-scaled Ising proof. Integer model only. */
export function freezeAssignmentQaoaLandscape(
  problem: AssignmentProblem,
  grid: QaoaLandscapePlan['grid'],
  maxWork: number,
) {
  const total = toAssignmentQubo(problem),
    objective = polynomial(toAssignmentQubo({ ...problem, penaltyOneHot: 0, penaltyCapacity: 0 }));
  const a = polynomial(total),
    off = new Map(objective.couplings.map((e) => [e.i + ':' + e.j, e.coefficient]));
  const all = new Map(a.couplings.map((e) => [e.i + ':' + e.j, e.coefficient]));
  for (const [k, v] of off) all.set(k, (all.get(k) ?? 0) - v);
  const penalty = {
    constant: a.constant - objective.constant,
    linear: a.linear.map((v, i) => v - objective.linear[i]!),
    couplings: [...all]
      .filter(([, v]) => v !== 0)
      .map(([key, coefficient]) => ({
        i: Number(key.split(':')[0]),
        j: Number(key.split(':')[1]),
        coefficient,
      })),
  };
  const plan: QaoaLandscapePlan = {
    variables: total.nVariables,
    objective,
    penalty,
    grid,
    maxWork,
  };
  const frozen = freezeQaoaLandscape(plan),
    ising = toIsing(problem);
  const actual: QaoaCostLayer = {
    fields4: ising.h.map((v) => 4 * v),
    couplings4: [...ising.J]
      .filter(([, v]) => v !== 0)
      .map(([key, v]) => {
        const { q1, q2 } = decodeCouplingKey(key, ising.nqubits);
        return { i: q1, j: q2, coefficient: 4 * v };
      }),
  };
  const expected = frozen.expectedCostLayer,
    actualPairs = new Map(actual.couplings4.map((e) => [e.i + ':' + e.j, e.coefficient]));
  if (
    actual.fields4.length !== expected.fields4.length ||
    actual.fields4.some((v, i) => v !== expected.fields4[i]) ||
    actualPairs.size !== expected.couplings4.length ||
    expected.couplings4.some((e) => actualPairs.get(e.i + ':' + e.j) !== e.coefficient)
  )
    throw new Error('Actual assignment Ising compiler does not match the frozen QUBO');
  return {
    plan,
    frozen,
    actual,
    scope: 'actual-assignment-cost-identity-up-to-global-phase' as const,
  };
}
export interface AssignmentQaoaSyntheticRequest {
  readonly problem: AssignmentProblem;
  readonly grid: QaoaLandscapePlan['grid'];
  readonly shotsPerPoint: number;
  readonly depolarizingWeight: number;
  /** Optional independent classical readout bit-flip after the global mixture. */
  readonly readoutBitFlipProbability?: number;
  readonly maxSimulationWork: number;
  readonly maxAuditWork: number;
}
/** A truly evaluated ideal p=1 statevector and declared global
 * depolarizing mixture, quantized into deterministic finite count
 * records. No random shot claim or hardware model is implied. */
export function evaluateSyntheticAssignmentQaoaLandscape(r: AssignmentQaoaSyntheticRequest) {
  const { plan, frozen, actual } = freezeAssignmentQaoaLandscape(r.problem, r.grid, r.maxAuditWork);
  const n = plan.variables,
    N = 1 << n,
    flip = r.readoutBitFlipProbability ?? 0;
  if (
    n > 12 ||
    r.grid.length > 64 ||
    !Number.isSafeInteger(r.shotsPerPoint) ||
    r.shotsPerPoint < 1 ||
    r.shotsPerPoint > 1_000_000 ||
    !Number.isFinite(r.depolarizingWeight) ||
    r.depolarizingWeight < 0 ||
    r.depolarizingWeight > 1 ||
    !Number.isFinite(flip) ||
    flip < 0 ||
    flip > 1 ||
    !Number.isSafeInteger(r.maxSimulationWork) ||
    r.maxSimulationWork < 1 ||
    r.maxSimulationWork > 50_000_000
  )
    throw new RangeError('Invalid bounded assignment landscape simulation');
  const q = toAssignmentQubo(r.problem);
  const pairs = [...q.quadratic].map(([key, v]) => ({ ...decodeCouplingKey(key, n), v }));
  const work =
    N *
    (n + pairs.length + 1 + r.grid.length * (n + Math.ceil(Math.log2(N)) + 4 + (flip > 0 ? n : 0)));
  if (work > r.maxSimulationWork)
    throw new RangeError('Assignment landscape simulation work exceeded');
  const E = Float64Array.from({ length: N }, (_, s) => {
    let v = q.offset;
    for (const [i, a] of q.linear.entries()) if (s & (1 << i)) v += a;
    for (const e of pairs) if (s & (1 << e.q1) && s & (1 << e.q2)) v += e.v;
    return v;
  });
  function quantize(p: readonly number[]) {
    const raw = p.map((x) => Math.max(0, x) * r.shotsPerPoint),
      counts = raw.map(Math.floor);
    const left = r.shotsPerPoint - counts.reduce((s, v) => s + v, 0);
    if (left < 0 || left > p.length)
      throw new Error('Synthetic landscape count normalization failed');
    const order = raw
      .map((v, i) => ({ i, remainder: v - counts[i]! }))
      .sort((a, b) => b.remainder - a.remainder || a.i - b.i);
    for (let i = 0; i < left; i++) counts[order[i]!.i]!++;
    return counts.flatMap((count, state) => (count > 0 ? [{ state, count }] : []));
  }
  const idealPoints = [],
    conditionPoints = [],
    exactEnergy = [];
  for (const g of r.grid) {
    const re = Float64Array.from(E, (v) => Math.cos(g.gamma * v) / Math.sqrt(N));
    const im = Float64Array.from(E, (v) => -Math.sin(g.gamma * v) / Math.sqrt(N));
    const c = Math.cos(g.beta),
      s = Math.sin(g.beta);
    for (let bit = 0; bit < n; bit++)
      for (let x = 0; x < N; x++) {
        if (x & (1 << bit)) continue;
        const y = x | (1 << bit),
          a = re[x]!,
          b = im[x]!,
          u = re[y]!,
          v = im[y]!;
        re[x] = c * a + s * v;
        im[x] = c * b - s * u;
        re[y] = c * u + s * b;
        im[y] = c * v - s * a;
      }
    const probability = Array.from(re, (v, i) => v * v + im[i]! ** 2),
      norm = probability.reduce((s, v) => s + v, 0);
    if (Math.abs(norm - 1) > 1e-10) throw new Error('Assignment QAOA state normalization failed');
    const p = probability.map((x) => x / norm);
    idealPoints.push({ id: g.id, counts: quantize(p) });
    const mixed = p.map((x) => (1 - r.depolarizingWeight) * x + r.depolarizingWeight / N);
    if (flip > 0)
      for (let bit = 0; bit < n; bit++)
        for (let x = 0; x < N; x++) {
          if (x & (1 << bit)) continue;
          const y = x | (1 << bit),
            a = mixed[x]!,
            b = mixed[y]!;
          mixed[x] = (1 - flip) * a + flip * b;
          mixed[y] = flip * a + (1 - flip) * b;
        }
    conditionPoints.push({ id: g.id, counts: quantize(mixed) });
    exactEnergy.push({ id: g.id, energy: p.reduce((v, x, i) => v + x * E[i]!, 0) });
  }
  const diagnostic = auditQaoaMatchedLandscape(
    plan,
    {
      planDigest: frozen.digest,
      cohortId: 'ideal-synthetic',
      costLayer: actual,
      points: idealPoints,
    },
    {
      planDigest: frozen.digest,
      cohortId: 'mixture-synthetic',
      costLayer: actual,
      points: conditionPoints,
    },
  );
  return {
    diagnostic,
    exactEnergy,
    simulationWork: work,
    scope: 'actual-compiled-QUBO-ideal-p1-and-declared-noise-mixture-not-hardware' as const,
  };
}
