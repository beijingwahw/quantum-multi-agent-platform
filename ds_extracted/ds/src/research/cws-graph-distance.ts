import { createHash } from 'node:crypto';

export interface CwsGraphCode {
  readonly prime: number;
  readonly adjacency: ReadonlyArray<readonly number[]>;
  readonly classicalGenerators: ReadonlyArray<readonly number[]>;
}
export interface CwsLogicalWitness {
  readonly x: readonly number[];
  readonly z: readonly number[];
  readonly sector: 'graph' | 'classical';
  readonly weight: number;
}
export interface CwsSectorDistance {
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly exact: boolean;
  readonly witness: CwsLogicalWitness;
}
export interface CwsDistanceReport {
  readonly modelDigest: string;
  readonly numQudits: number;
  readonly logicalQudits: number;
  readonly cyclicBandwidth: number;
  readonly localityUpperBound: number;
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly status: 'proven-exact' | 'budget-exhausted';
  readonly graph: CwsSectorDistance;
  readonly classical: CwsSectorDistance;
  readonly supportsAttempted: number;
  readonly searchFieldOps: number;
}
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const isArray = (v: unknown): boolean => Array.isArray(v);
const mod = (x: number, q: number) => ((x % q) + q) % q;
const primeValid = (q: number) =>
  Number.isSafeInteger(q) &&
  q >= 2 &&
  q <= 31 &&
  !Array.from({ length: q - 2 }, (_, i) => i + 2).some((d) => q % d === 0);
const entry = (x: number, q: number) => Number.isSafeInteger(x) && x >= 0 && x < q;
const vector = (v: readonly number[], n: number, q: number) =>
  isArray(v) && v.length === n && Array.from(v).every((x) => entry(x, q));
const dot = (a: readonly number[], b: readonly number[], q: number) =>
  mod(
    a.reduce((sum, x, i) => sum + x * b[i]!, 0),
    q,
  );
const weight = (x: readonly number[], z: readonly number[]) =>
  x.reduce((w, a, i) => w + (a !== 0 || z[i] !== 0 ? 1 : 0), 0);
type Charge = (n: number) => void;
const noCharge: Charge = () => {};
function inverse(a: number, q: number): number {
  for (let i = 1; i < q; i++) if ((a * i) % q === 1) return i;
  throw new Error('Noninvertible field element');
}
function rref(rows: ReadonlyArray<readonly number[]>, vars: number, q: number, charge: Charge) {
  const m = rows.map((r) => [...r]),
    pivots: number[] = [];
  let row = 0;
  for (let col = 0; col < vars && row < m.length; col++) {
    let pivot = row;
    while (pivot < m.length && m[pivot]![col] === 0) pivot++;
    if (pivot === m.length) continue;
    [m[row], m[pivot]] = [m[pivot]!, m[row]!];
    const scale = inverse(m[row]![col]!, q);
    charge(vars - col);
    for (let j = col; j < vars; j++) m[row]![j] = mod(m[row]![j]! * scale, q);
    for (let i = 0; i < m.length; i++) {
      if (i === row) continue;
      const f = m[i]![col]!;
      if (f === 0) continue;
      charge(vars - col);
      for (let j = col; j < vars; j++) m[i]![j] = mod(m[i]![j]! - f * m[row]![j]!, q);
    }
    pivots.push(col);
    row++;
  }
  return { m, pivots };
}
function nullBasis(
  rows: ReadonlyArray<readonly number[]>,
  vars: number,
  q: number,
  charge: Charge,
) {
  const { m, pivots } = rref(rows, vars, q, charge),
    p = new Set(pivots),
    basis: number[][] = [];
  for (let i = 0; i < vars; i++) {
    if (p.has(i)) continue;
    const v = new Array<number>(vars).fill(0);
    v[i] = 1;
    charge(pivots.length);
    pivots.forEach((col, j) => {
      v[col] = mod(-m[j]![i]!, q);
    });
    basis.push(v);
  }
  return basis;
}
function validate(code: CwsGraphCode) {
  const { prime: q, adjacency: g, classicalGenerators: generators } = code;
  if (
    !primeValid(q) ||
    !isArray(g) ||
    g.length < 1 ||
    g.length > 64 ||
    !isArray(generators) ||
    generators.length < 1 ||
    generators.length > g.length
  )
    throw new RangeError('Invalid bounded prime-field CWS graph code');
  const n = g.length;
  for (let i = 0; i < n; i++) {
    const row = g[i]!;
    if (!vector(row, n, q) || row[i] !== 0) throw new RangeError('Invalid graph row or self-loop');
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (g[i]![j] !== g[j]![i]) throw new RangeError('Adjacency must be symmetric');
  for (const row of generators)
    if (!vector(row, n, q)) throw new RangeError('Invalid classical generator row');
  if (rref(generators, n, q, noCharge).pivots.length !== generators.length)
    throw new RangeError('Classical generator rows must be independent');
  const dual = nullBasis(generators, n, q, noCharge);
  const gh = dual.map((h) => g.map((row) => dot(row, h, q)));
  let bandwidth = 0;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < i; j++)
      if (g[i]![j] !== 0) bandwidth = Math.max(bandwidth, Math.min(i - j, n - i + j));
  return {
    q,
    g,
    generators,
    n,
    dual,
    gh,
    bandwidth,
    modelDigest: createHash('sha256')
      .update(JSON.stringify({ prime: q, adjacency: g, classicalGenerators: generators }))
      .digest('hex'),
  };
}
function classify(
  data: ReturnType<typeof validate>,
  x: readonly number[],
  z: readonly number[],
): CwsLogicalWitness | null {
  const { q, g, generators, n, dual } = data;
  if (!vector(x, n, q) || !vector(z, n, q)) throw new RangeError('Invalid Pauli witness vector');
  // Symmetric graph: (x Gamma)_j equals row j dot x.
  const c = z.map((v, j) => mod(v - dot(g[j]!, x, q), q));
  if (dual.some((h) => dot(h, c, q) !== 0)) return null;
  const nonzero = c.some((v) => v !== 0);
  if (!nonzero && generators.every((row) => dot(row, x, q) === 0)) return null;
  return { x: [...x], z: [...z], sector: nonzero ? 'classical' : 'graph', weight: weight(x, z) };
}
export function verifyCwsLogicalWitness(
  code: CwsGraphCode,
  x: readonly number[],
  z: readonly number[],
): CwsLogicalWitness | null {
  return classify(validate(code), x, z);
}
class SearchExhausted extends Error {}
function* subsets(n: number, k: number, start = 0, prefix: number[] = []): Generator<number[]> {
  if (k === 0) {
    yield prefix;
    return;
  }
  for (let i = start; i <= n - k; i++) yield* subsets(n, k - 1, i + 1, [...prefix, i]);
}
function witnessVector(
  base: ReadonlyArray<readonly number[]>,
  probe: ReadonlyArray<readonly number[]>,
  vars: number,
  q: number,
  charge: Charge,
): number[] | null {
  const basis = nullBasis(base, vars, q, charge);
  for (const v of basis)
    for (const row of probe) {
      charge(vars);
      if (dot(v, row, q) !== 0) return v;
    }
  return null;
}
/** arXiv:2612.40885v1 Sec. II.2 Eq. (3)–(4), Sec. IV. A CWS logical is
 * [x | x Gamma+c], c in C, with c!=0 or x outside C-perp. For each support
 * S, restrict x,z to S, solve linear equations for membership in the
 * normalizer, and test whether a nullspace basis violates a stabilizer
 * equation. This avoids enumerating all q^(2|S|) Pauli labels. Scan supports
 * in increasing weight, retain explicit graph/classical witnesses, and
 * advance lower bounds only after complete smaller support searches.
 * Finite size and prime field only; bounded search is not an asymptotic proof. */
export function certifyCwsGraphDistance(
  code: CwsGraphCode,
  limits: { maxSupports: number; maxSearchFieldOps: number; stopAfterGlobalExact?: boolean },
): CwsDistanceReport {
  if (
    !Number.isSafeInteger(limits.maxSupports) ||
    limits.maxSupports < 0 ||
    limits.maxSupports > 100000 ||
    !Number.isSafeInteger(limits.maxSearchFieldOps) ||
    limits.maxSearchFieldOps < 0 ||
    limits.maxSearchFieldOps > 50_000_000 ||
    (limits.stopAfterGlobalExact !== undefined && typeof limits.stopAfterGlobalExact !== 'boolean')
  )
    throw new RangeError('Invalid bounded support search limits');
  const data = validate(code),
    { q, g, generators, n, dual, gh, bandwidth, modelDigest } = data;
  const zero = () => new Array<number>(n).fill(0);
  let graph: CwsLogicalWitness | null = null,
    classic: CwsLogicalWitness | null = null;
  for (let i = 0; i < n; i++)
    if (generators.some((row) => row[i] !== 0)) {
      const x = zero();
      x[i] = 1;
      const candidate = classify(data, x, g[i]!)!;
      if (!graph || candidate.weight < graph.weight) graph = candidate;
    }
  // Additional cheap constructive graph witness from adjacent pairs, without claiming optimality.
  for (let i = 0; i < n && n > 1; i++) {
    const j = (i + 1) % n,
      x = zero();
    x[i] = 1;
    x[j] = 1;
    const z = g[i]!.map((v, k) => mod(v + g[j]![k]!, q));
    const candidate = classify(data, x, z);
    if (candidate && (!graph || candidate.weight < graph.weight)) graph = candidate;
  }
  for (const row of generators) {
    const candidate = classify(data, zero(), row)!;
    if (!classic || candidate.weight < classic.weight) classic = candidate;
  }
  if (!graph || !classic) throw new Error('Missing constructive logical witness');
  let graphBest: CwsLogicalWitness = graph,
    classBest: CwsLogicalWitness = classic;
  let graphLower = 1,
    classLower = generators.length === 1 ? Math.ceil(classic.weight / (2 * bandwidth + 1)) : 1,
    supportsAttempted = 0,
    searchFieldOps = 0;
  const globallyExact = () =>
    Math.min(graphLower, classLower) === Math.min(graphBest.weight, classBest.weight);
  const charge: Charge = (count) => {
    if (searchFieldOps + count > limits.maxSearchFieldOps) throw new SearchExhausted();
    searchFieldOps += count;
  };
  function materialize(s: number[], v: number[], sector: CwsLogicalWitness['sector']) {
    const x = zero(),
      z = zero();
    s.forEach((site, i) => {
      x[site] = v[i]!;
      z[site] = v[s.length + i]!;
    });
    const result = classify(data, x, z);
    if (result?.sector !== sector)
      throw new Error('Modular logical witness failed independent classification');
    return result;
  }
  try {
    for (let w = 1; w < Math.max(graphBest.weight, classBest.weight); w++) {
      if (
        (graphLower === graphBest.weight && classLower === classBest.weight) ||
        (limits.stopAfterGlobalExact && globallyExact())
      )
        break;
      for (const s of subsets(n, w)) {
        const needGraph = graphLower < graphBest.weight && w < graphBest.weight;
        const needClass = classLower <= w && classLower < classBest.weight && w < classBest.weight;
        if (!needGraph && !needClass) break;
        if (supportsAttempted === limits.maxSupports) throw new SearchExhausted();
        supportsAttempted++;
        const vars = 2 * w;
        // The graph sector has c=0; the probe is x dot each generator.
        const zeroC = Array.from({ length: n }, (_, j) => [
          ...s.map((i) => mod(-g[i]![j]!, q)),
          ...s.map((i) => (i === j ? 1 : 0)),
        ]);
        if (needGraph) {
          const probe = generators.map((row) => [...s.map((i) => row[i]!), ...s.map(() => 0)]);
          const v = witnessVector(zeroC, probe, vars, q, charge);
          if (v) {
            graphBest = materialize(s, v, 'graph');
            if (graphBest.weight !== w) throw new Error('Support search invariant violated');
            graphLower = w;
          }
        }
        if (needClass) {
          // c in C iff c dot h = 0 for every dual row; probe c != 0.
          const normalizer = dual.map((h, k) => [
            ...s.map((i) => mod(-gh[k]![i]!, q)),
            ...s.map((i) => h[i]!),
          ]);
          const v = witnessVector(normalizer, zeroC, vars, q, charge);
          if (v) {
            classBest = materialize(s, v, 'classical');
            if (classBest.weight !== w) throw new Error('Support search invariant violated');
            classLower = w;
          }
        }
      }
      graphLower = Math.max(graphLower, Math.min(w + 1, graphBest.weight));
      classLower = Math.max(classLower, Math.min(w + 1, classBest.weight));
    }
  } catch (e) {
    if (!(e instanceof SearchExhausted)) throw e;
  }
  const lowerBound = Math.min(graphLower, classLower),
    upperBound = Math.min(graphBest.weight, classBest.weight);
  return {
    modelDigest,
    numQudits: n,
    logicalQudits: generators.length,
    cyclicBandwidth: bandwidth,
    localityUpperBound: Math.min(n, 2 * bandwidth + 1),
    lowerBound,
    upperBound,
    status: lowerBound === upperBound ? 'proven-exact' : 'budget-exhausted',
    graph: {
      lowerBound: graphLower,
      upperBound: graphBest.weight,
      exact: graphLower === graphBest.weight,
      witness: graphBest,
    },
    classical: {
      lowerBound: classLower,
      upperBound: classBest.weight,
      exact: classLower === classBest.weight,
      witness: classBest,
    },
    supportsAttempted,
    searchFieldOps,
  };
}
export interface DiagonalStitchGate {
  readonly first: number;
  readonly second: number;
  readonly weight: number;
}
/** Gates add modulo the prime; track the actual declared gate range even
 * when repeated gates cancel and final graph bandwidth is smaller. */
export function buildDiagonalStitchGraph(
  numQudits: number,
  prime: number,
  gates: readonly DiagonalStitchGate[],
) {
  if (
    !Number.isSafeInteger(numQudits) ||
    numQudits < 1 ||
    numQudits > 64 ||
    !primeValid(prime) ||
    !isArray(gates) ||
    gates.length > 100000
  )
    throw new RangeError('Invalid bounded diagonal stitching circuit');
  const adjacency = Array.from({ length: numQudits }, () => new Array<number>(numQudits).fill(0));
  let gateRange = 0;
  for (const gate of gates) {
    if (
      !hasObject(gate) ||
      !entry(gate.first, numQudits) ||
      !entry(gate.second, numQudits) ||
      gate.first === gate.second ||
      !entry(gate.weight, prime) ||
      gate.weight === 0
    )
      throw new RangeError('Invalid controlled-phase gate');
    const { first: a, second: b, weight: w } = gate;
    adjacency[a]![b] = mod(adjacency[a]![b]! + w, prime);
    adjacency[b]![a] = adjacency[a]![b]!;
    const d = Math.abs(a - b);
    gateRange = Math.max(gateRange, Math.min(d, numQudits - d));
  }
  return { adjacency, gateRange, gateRangeUpperBound: Math.min(numQudits, 2 * gateRange + 1) };
}
