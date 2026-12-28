import { createHash } from 'node:crypto';
const S = 1_000_000n;
export interface RepetitionLayoutQubit {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly t1Ns: number;
  readonly t2Ns: number;
  readonly readoutErrorPpm: number;
  readonly rbErrorPpm: number;
  readonly simultaneousRbErrorPpm: number;
}
export interface RepetitionLayoutCoupler {
  readonly a: string;
  readonly b: string;
  readonly czErrorPpm: number;
}
export interface RepetitionLayoutModel {
  readonly calibrationId: string;
  readonly distance: number;
  readonly rounds: number;
  readonly qubits: readonly RepetitionLayoutQubit[];
  readonly couplers: readonly RepetitionLayoutCoupler[];
  readonly cutoffPpm: number;
  readonly t1ReferenceNs: number;
  readonly t2ReferenceNs: number;
  readonly weights: {
    readonly twoQubitPpm: number;
    readonly readoutPpm: number;
    readonly rbPpm: number;
    readonly t1Ppm: number;
    readonly t2Ppm: number;
    readonly crosstalkPpm: number;
    readonly bendPpm: number;
  };
}
export interface RepetitionLayoutSearch extends RepetitionLayoutModel {
  readonly beamWidth: number;
  readonly maxBeamWork: number;
  readonly maxExactWork: number;
}
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const text = (x: string) => typeof x === 'string' && x.length > 0 && x.length <= 256;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
type Node = { path: number[]; cost: bigint; bound: bigint };
const isArray = (x: unknown): boolean => Array.isArray(x);
function compile(m: RepetitionLayoutModel) {
  const { distance: d, rounds: R, t1ReferenceNs: t1, t2ReferenceNs: t2, cutoffPpm, weights: w } = m;
  const length = 2 * d - 1;
  if (
    !text(m.calibrationId) ||
    !int(d, 3, 31) ||
    d % 2 === 0 ||
    !int(R, 1, 1000) ||
    !int(t1, 1, 1_000_000_000) ||
    !int(t2, 1, 1_000_000_000) ||
    !int(cutoffPpm, 0, 1_000_000) ||
    !isArray(m.qubits) ||
    !int(m.qubits.length, length, 256) ||
    !isArray(m.couplers) ||
    m.couplers.length > 32640 ||
    [w.twoQubitPpm, w.readoutPpm, w.rbPpm, w.t1Ppm, w.t2Ppm, w.crosstalkPpm, w.bendPpm].some(
      (v) => !int(v, 0, 100_000_000),
    )
  )
    throw new RangeError('Invalid bounded repetition-layout model');
  const q = [...m.qubits].sort((a, b) => cmp(a.id, b.id)),
    index = new Map<string, number>(),
    positions = new Set<string>();
  const r1 = BigInt(t1),
    r2 = BigInt(t2),
    refs = r1 * r2,
    rounds = BigInt(R),
    den = S * S * refs;
  const roleCost: Array<[bigint, bigint]> = [],
    sense: bigint[] = [];
  for (const [i, v] of q.entries()) {
    if (
      !text(v.id) ||
      index.has(v.id) ||
      !int(v.x, -1_000_000, 1_000_000) ||
      !int(v.y, -1_000_000, 1_000_000) ||
      positions.has(JSON.stringify([v.x, v.y])) ||
      !int(v.t1Ns, 0, 1_000_000_000) ||
      !int(v.t2Ns, 0, 1_000_000_000) ||
      [v.readoutErrorPpm, v.rbErrorPpm, v.simultaneousRbErrorPpm].some((x) => !int(x, 0, 1_000_000))
    )
      throw new RangeError('Invalid, duplicate qubit or coordinate');
    index.set(v.id, i);
    positions.add(JSON.stringify([v.x, v.y]));
    const e = BigInt(Math.max(0, v.simultaneousRbErrorPpm - v.rbErrorPpm));
    sense.push(e);
    const common =
      rounds *
      (BigInt(w.rbPpm) * BigInt(v.rbErrorPpm) * refs +
        BigInt(w.crosstalkPpm) * e * refs +
        BigInt(w.t1Ppm) * BigInt(Math.max(0, t1 - v.t1Ns)) * S * r2 +
        BigInt(w.t2Ppm) * BigInt(Math.max(0, t2 - v.t2Ns)) * S * r1);
    const read = BigInt(w.readoutPpm) * BigInt(v.readoutErrorPpm) * refs;
    roleCost.push([common + read, common + rounds * read]);
  }
  const edges: Array<{ a: string; b: string; czErrorPpm: number }> = [],
    seen = new Set<string>(),
    adj: Array<Array<{ to: number; cost: bigint }>> = q.map(() => []);
  let minEdge: bigint | null = null;
  for (const e of m.couplers) {
    const a = index.get(e.a),
      b = index.get(e.b);
    if (a === undefined || b === undefined || a === b || !int(e.czErrorPpm, 0, 1_000_000))
      throw new RangeError('Invalid coupler');
    const key = JSON.stringify([Math.min(a, b), Math.max(a, b)]);
    if (seen.has(key)) throw new RangeError('Duplicate undirected coupler');
    seen.add(key);
    edges.push({ a: q[Math.min(a, b)]!.id, b: q[Math.max(a, b)]!.id, czErrorPpm: e.czErrorPpm });
    if (e.czErrorPpm > cutoffPpm) continue;
    const cost = rounds * BigInt(w.twoQubitPpm) * BigInt(e.czErrorPpm) * refs;
    adj[a]!.push({ to: b, cost });
    adj[b]!.push({ to: a, cost });
    minEdge = minEdge === null || cost < minEdge ? cost : minEdge;
  }
  for (const a of adj) a.sort((x, y) => x.to - y.to);
  const orderedRoles = [0, 1].map((role) =>
    q
      .map((_, i) => i)
      .sort((a, b) =>
        roleCost[a]![role]! < roleCost[b]![role]!
          ? -1
          : roleCost[a]![role]! > roleCost[b]![role]!
            ? 1
            : a - b,
      ),
  );
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        calibrationId: m.calibrationId,
        distance: d,
        rounds: R,
        t1ReferenceNs: t1,
        t2ReferenceNs: t2,
        cutoffPpm,
        weights: {
          twoQubitPpm: w.twoQubitPpm,
          readoutPpm: w.readoutPpm,
          rbPpm: w.rbPpm,
          t1Ppm: w.t1Ppm,
          t2Ppm: w.t2Ppm,
          crosstalkPpm: w.crosstalkPpm,
          bendPpm: w.bendPpm,
        },
        qubits: q.map((v) => ({
          id: v.id,
          x: v.x,
          y: v.y,
          t1Ns: v.t1Ns,
          t2Ns: v.t2Ns,
          readoutErrorPpm: v.readoutErrorPpm,
          rbErrorPpm: v.rbErrorPpm,
          simultaneousRbErrorPpm: v.simultaneousRbErrorPpm,
        })),
        couplers: edges.sort((x, y) => cmp(x.a, y.a) || cmp(x.b, y.b)),
      }),
    )
    .digest('hex');
  function bend(path: number[], to: number) {
    let max = 0n,
      contacts = 0;
    const v = q[to]!;
    for (let i = 0; i < path.length - 1; i++) {
      const j = path[i]!,
        p = q[j]!;
      if (Math.abs(p.x - v.x) + Math.abs(p.y - v.y) !== 1) continue;
      contacts++;
      const e = sense[j]! + sense[to]!;
      if (e > max) max = e;
    }
    return { cost: rounds * BigInt(w.bendPpm) * max * refs, contacts };
  }
  function extend(path: number[], cost: bigint, to: number, edgeCost: bigint) {
    return cost + edgeCost + roleCost[to]![path.length % 2]! + bend(path, to).cost;
  }
  function bound(path: number[], cost: bigint) {
    const remain = length - path.length;
    let total = cost + BigInt(remain) * (minEdge ?? 0n);
    // Independently choose optimistic role minima among unused vertices;
    // overlaps between the two choices can only lower the actual cost.
    for (let role = 0; role < 2; role++) {
      let need = 0;
      for (let k = path.length; k < length; k++) if (k % 2 === role) need++;
      for (const v of orderedRoles[role]!)
        if (need > 0 && !path.includes(v)) {
          total += roleCost[v]![role]!;
          need--;
        }
      if (need !== 0) throw new Error('Impossible role bound');
    }
    return total;
  }
  function replay(ids: readonly string[]) {
    if (ids.length !== length || new Set(ids).size !== length)
      throw new RangeError('Invalid complete layout length or uniqueness');
    const path: number[] = [];
    let cost = 0n,
      contacts = 0,
      bendCost = 0n;
    for (const id of ids) {
      const i = index.get(id);
      if (i === undefined) throw new RangeError('Unknown physical qubit');
      if (path.length === 0) cost = roleCost[i]![0]!;
      else {
        const edge = adj[path.at(-1)!]!.find((e) => e.to === i);
        if (!edge) throw new RangeError('Missing or over-cutoff layout coupler');
        cost = extend(path, cost, i, edge.cost);
        const b = bend(path, i);
        contacts += b.contacts;
        bendCost += b.cost;
      }
      path.push(i);
    }
    return {
      modelDigest: digest,
      layoutDigest: createHash('sha256')
        .update(JSON.stringify({ modelDigest: digest, path: [...ids] }))
        .digest('hex'),
      path: [...ids],
      dataQubits: ids.filter((_, i) => i % 2 === 0),
      ancillaQubits: ids.filter((_, i) => i % 2 === 1),
      cost: { numerator: cost.toString(), denominator: den.toString() },
      bendCost: { numerator: bendCost.toString(), denominator: den.toString() },
      nonconsecutiveContacts: contacts,
      expectedCzGates: 2 * R * (d - 1),
      scope: 'declared-calibration-proxy-not-logical-error-prediction' as const,
    };
  }
  return { q, adj, roleCost, length, den, digest, extend, bound, replay };
}
export function verifyRepetitionLayout(model: RepetitionLayoutModel, path: readonly string[]) {
  return compile(model).replay(path);
}
/** arXiv:2612.36532v1 Eqs. 14–18 and Algorithm 1: exact ppm objective,
 * paper-style beam baseline, and bounded deterministic branch-and-bound
 * with a valid lower bound over every still-open prefix. Unlike beam
 * exhaustion, exhaustion of the exact frontier can prove infeasibility.
 * The objective is calibration proxy cost; no logical error prediction.
 */
export function searchRepetitionLayout(r: RepetitionLayoutSearch) {
  if (
    !int(r.beamWidth, 1, 4096) ||
    !int(r.maxBeamWork, 1, 1_000_000) ||
    !int(r.maxExactWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid layout search budgets');
  const c = compile(r),
    { q, adj, length, den } = c;
  const pathCmp = (a: number[], b: number[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return a.length - b.length;
  };
  const costCmp = (a: Node, b: Node) =>
    a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : pathCmp(a.path, b.path);
  const boundCmp = (a: Node, b: Node) =>
    a.bound < b.bound ? -1 : a.bound > b.bound ? 1 : costCmp(a, b);
  const initial = q.map((_, i) => ({
    path: [i],
    cost: c.roleCost[i]![0],
    bound: c.bound([i], c.roleCost[i]![0]),
  }));
  let beam = initial,
    beamWork = 0,
    beamExhausted = false,
    beamBest: Node | null = null;
  outer: for (let k = 1; k < length; k++) {
    // Bounded max-heap retains only the B best children; never allocate the
    // potentially much larger entire expansion layer.
    const next: Node[] = [];
    function keep(candidate: Node) {
      if (next.length < r.beamWidth) {
        next.push(candidate);
        let i = next.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (costCmp(next[p]!, next[i]!) >= 0) break;
          [next[p], next[i]] = [next[i]!, next[p]!];
          i = p;
        }
      } else if (costCmp(candidate, next[0]!) < 0) {
        next[0] = candidate;
        let i = 0;
        while (2 * i + 1 < next.length) {
          let j = 2 * i + 1;
          if (j + 1 < next.length && costCmp(next[j + 1]!, next[j]!) > 0) j++;
          if (costCmp(next[i]!, next[j]!) >= 0) break;
          [next[i], next[j]] = [next[j]!, next[i]!];
          i = j;
        }
      }
    }
    for (const node of beam) {
      const edges = adj[node.path.at(-1)!]!;
      if (beamWork + edges.length > r.maxBeamWork) {
        beamExhausted = true;
        break outer;
      }
      beamWork += edges.length;
      for (const e of edges)
        if (!node.path.includes(e.to)) {
          const path = [...node.path, e.to],
            cost = c.extend(node.path, node.cost, e.to, e.cost),
            candidate = { path, cost, bound: 0n };
          if (path.length === length && (!beamBest || costCmp(candidate, beamBest) < 0))
            beamBest = candidate;
          keep(candidate);
        }
    }
    beam = next.sort(costCmp);
    if (beam.length === 0) break;
  }
  const beamReport = {
    beamWidth: r.beamWidth,
    budgetExhausted: beamExhausted,
    status: beamBest
      ? ('feasible' as const)
      : beamExhausted
        ? ('work-budget-exhausted' as const)
        : ('no-feasible-layout-retained' as const),
    work: beamWork,
    layout: beamBest ? c.replay(beamBest.path.map((i) => q[i]!.id)) : null,
  };
  let best = beamBest,
    exactWork = 0,
    pruned = 0,
    budgetExhausted = false;
  const stack = initial.sort(boundCmp).reverse();
  while (stack.length) {
    const node = stack.pop()!;
    if (best && node.bound >= best.cost) {
      pruned++;
      continue;
    }
    if (node.path.length === length) {
      if (!best || node.cost < best.cost) best = node;
      continue;
    }
    const edges = adj[node.path.at(-1)!]!;
    if (exactWork + 1 + edges.length > r.maxExactWork) {
      stack.push(node);
      budgetExhausted = true;
      break;
    }
    exactWork += 1 + edges.length;
    const children: Node[] = [];
    for (const e of edges)
      if (!node.path.includes(e.to)) {
        const path = [...node.path, e.to],
          cost = c.extend(node.path, node.cost, e.to, e.cost);
        const bound = c.bound(path, cost);
        if (best && bound >= best.cost) {
          pruned++;
          continue;
        }
        if (path.length === length) {
          if (!best || cost < best.cost) best = { path, cost, bound };
        } else children.push({ path, cost, bound });
      }
    stack.push(...children.sort(boundCmp).reverse());
  }
  let lower: bigint | null = best ? best.cost : null;
  for (const s of stack) if (lower === null || s.bound < lower) lower = s.bound;
  const optimal = lower === best?.cost;
  return {
    modelDigest: c.digest,
    beam: beamReport,
    exact: {
      budgetExhausted,
      status: optimal
        ? ('optimal-certified' as const)
        : !budgetExhausted
          ? ('infeasible-certified' as const)
          : best
            ? ('feasible-budget-exhausted' as const)
            : ('unresolved-budget-exhausted' as const),
      work: exactWork,
      pruned,
      openPrefixes: stack.length,
      layout: best ? c.replay(best.path.map((i) => q[i]!.id)) : null,
      lowerBound:
        lower === null ? null : { numerator: lower.toString(), denominator: den.toString() },
      absoluteGap:
        best && lower !== null
          ? { numerator: (best.cost - lower).toString(), denominator: den.toString() }
          : null,
    },
    scope: 'declared-calibration-proxy-not-hardware-gain' as const,
  };
}

export interface RepetitionCompiledCzTrace {
  readonly sourceLayoutDigest: string;
  readonly physicalQubitIds: readonly string[];
  readonly czGates: ReadonlyArray<{ readonly a: string; readonly b: string }>;
}
/** Structural workload audit on the supplied compiled gate trace. A
 * compiler may simplify a known input to zero CZ gates while preserving
 * its output; that is not a matched physical-workload comparison.
 * This proves only declared CZ multiplicities, not unitary equivalence
 * or authenticity of an external compiled artifact.
 */
export function verifyRepetitionCompiledCzWorkload(
  model: RepetitionLayoutModel,
  path: readonly string[],
  trace: RepetitionCompiledCzTrace,
) {
  const layout = verifyRepetitionLayout(model, path);
  if (
    !isArray(trace.physicalQubitIds) ||
    trace.physicalQubitIds.length > 256 ||
    !isArray(trace.czGates) ||
    trace.czGates.length > 100_000 ||
    !text(trace.sourceLayoutDigest)
  )
    throw new RangeError('Invalid compiled CZ trace');
  const physical = new Set(trace.physicalQubitIds),
    expected = new Map<string, number>();
  const edge = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]);
  for (let i = 1; i < path.length; i++) expected.set(edge(path[i - 1]!, path[i]!), model.rounds);
  const actual = new Map<string, number>(),
    reasons: string[] = [];
  if (trace.sourceLayoutDigest !== layout.layoutDigest) reasons.push('layout-digest-mismatch');
  if (
    physical.size !== path.length ||
    physical.size !== trace.physicalQubitIds.length ||
    path.some((id) => !physical.has(id))
  )
    reasons.push('physical-qubit-set-mismatch');
  for (const g of trace.czGates) {
    if (!text(g.a) || !text(g.b) || g.a === g.b) throw new RangeError('Invalid compiled CZ edge');
    const key = edge(g.a, g.b);
    actual.set(key, (actual.get(key) ?? 0) + 1);
  }
  for (const [key, count] of expected)
    if (actual.get(key) !== count) reasons.push('edge-multiplicity-mismatch:' + key);
  for (const key of actual.keys())
    if (!expected.has(key)) reasons.push('unexpected-cz-edge:' + key);
  if (trace.czGates.length !== layout.expectedCzGates) reasons.push('cz-count-mismatch');
  const compiledTraceDigest = createHash('sha256')
    .update(
      JSON.stringify({
        sourceLayoutDigest: trace.sourceLayoutDigest,
        physicalQubitIds: [...trace.physicalQubitIds].sort(cmp),
        czGates: trace.czGates.map((g) => edge(g.a, g.b)),
      }),
    )
    .digest('hex');
  return {
    layoutDigest: layout.layoutDigest,
    compiledTraceDigest,
    accepted: reasons.length === 0,
    reasons,
    expectedCzGates: layout.expectedCzGates,
    actualCzGates: trace.czGates.length,
    scope: 'declared-compiled-cz-multiplicity-not-unitary-equivalence' as const,
  };
}
