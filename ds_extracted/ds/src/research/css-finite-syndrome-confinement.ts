import { createHash } from 'node:crypto';
export interface CssFiniteSyndromeConfinementRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly scale: number;
  readonly maxSyndromeStates: number;
  readonly maxTransitions: number;
}
const count = (x: bigint) => {
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
};
/** Finite form of arXiv:2612.22323 Eq. (3)-(4): reduced weight means the
 * minimum Pauli weight over all equal-syndrome errors, NOT stabilization
 * cosets. Breadth-first search on the syndrome Cayley graph is exact:
 * any Pauli support is a path, and repeated single-site steps can combine
 * into one Pauli or identity, so shortest path length equals reduced weight. */
export function certifyCssFiniteSyndromeConfinement(input: CssFiniteSyndromeConfinementRequest) {
  const r = structuredClone(input),
    scope =
      'finite-exact-same-syndrome-Pauli-minimum-weight-confinement-not-family-threshold' as const;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  const n = r.qubits,
    m = r.xChecks.length + r.zChecks.length;
  if (
    !safe(n, 1, 128) ||
    !safe(m, 1, 128) ||
    !safe(r.scale, 0, n) ||
    !safe(r.maxSyndromeStates, 1, 200000) ||
    !safe(r.maxTransitions, 1, 2_000_000) ||
    [...r.xChecks, ...r.zChecks].some(
      (x) => typeof x !== 'string' || x.length !== n || !/^[01]+$/.test(x) || !x.includes('1'),
    )
  )
    throw new RangeError('Invalid bounded CSS syndrome confinement request');
  const masks = (rows: readonly string[]) =>
      rows.map((s) =>
        Array.from(s).reduce((a, b, i) => a | (b === '1' ? 1n << BigInt(i) : 0n), 0n),
      ),
    hx = masks(r.xChecks),
    hz = masks(r.zChecks);
  if (hx.some((x) => hz.some((z) => count(x & z) % 2 !== 0)))
    throw new RangeError('Noncommuting CSS check rows');
  const generators: Array<{ syndrome: bigint; site: number; pauli: number }> = [];
  const syndromes: Array<{ x: bigint; z: bigint }> = [];
  for (let i = 0; i < n; i++) {
    const bit = 1n << BigInt(i),
      z = hx.reduce((s, x, j) => s | ((x & bit) !== 0n ? 1n << BigInt(j) : 0n), 0n),
      x = hz.reduce((s, a, j) => s | ((a & bit) !== 0n ? 1n << BigInt(hx.length + j) : 0n), 0n);
    syndromes.push({ x, z });
    for (const [pauli, syndrome] of [
      [1, x],
      [2, z],
      [3, x ^ z],
    ] as const)
      if (syndrome !== 0n) generators.push({ syndrome, site: i, pauli });
  }
  const distinct = new Map<bigint, { syndrome: bigint; site: number; pauli: number }>();
  for (const a of generators) if (!distinct.has(a.syndrome)) distinct.set(a.syndrome, a);
  const steps = [...distinct.values()];
  type Node = { syndrome: bigint; distance: number; parent: number; site: number; pauli: number };
  const nodes: Node[] = [{ syndrome: 0n, distance: 0, parent: -1, site: -1, pauli: 0 }],
    seen = new Set<bigint>([0n]);
  let transitions = 0,
    bestN = 0,
    bestD = 1,
    witness = 0;
  for (let k = 0; k < nodes.length; k++) {
    const a = nodes[k]!;
    if (a.distance > 0) {
      const weight = count(a.syndrome);
      if (weight === 0) throw new Error('Nonzero minimum distance for zero syndrome');
      if (a.distance * bestD > bestN * weight) {
        bestN = a.distance;
        bestD = weight;
        witness = k;
      }
    }
    if (a.distance === r.scale) continue;
    for (const step of steps) {
      if (transitions === r.maxTransitions)
        return { status: 'search-budget-exhausted' as const, scope, certificate: null };
      transitions++;
      const next = a.syndrome ^ step.syndrome;
      if (seen.has(next)) continue;
      if (nodes.length === r.maxSyndromeStates)
        return { status: 'search-budget-exhausted' as const, scope, certificate: null };
      seen.add(next);
      nodes.push({
        syndrome: next,
        distance: a.distance + 1,
        parent: k,
        site: step.site,
        pauli: step.pauli,
      });
    }
  }
  const error = Array<number>(n).fill(0);
  for (let at = witness; at > 0; at = nodes[at]!.parent) {
    const node = nodes[at]!;
    error[node.site] = error[node.site]! ^ node.pauli;
  }
  let syndrome = 0n,
    weight = 0;
  for (const [i, e] of error.entries())
    if (e !== 0) {
      weight++;
      const row = syndromes[i]!;
      if ((e & 1) !== 0) syndrome ^= row.x;
      if ((e & 2) !== 0) syndrome ^= row.z;
    }
  if (syndrome !== nodes[witness]!.syndrome || weight !== nodes[witness]!.distance)
    throw new Error('Finite confinement minimum-weight witness mismatch');
  const gcd = (a: number, b: number) => {
      while (b !== 0) {
        const t = a % b;
        a = b;
        b = t;
      }
      return a;
    },
    d = gcd(bestN, bestD);
  return {
    status: 'certified-finite' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([n, r.xChecks, r.zChecks]))
        .digest('hex'),
      scale: r.scale,
      qubits: n,
      checks: m,
      syndromeStates: nodes.length,
      transitions,
      maxCheckWeight: Math.max(...[...hx, ...hz].map(count)),
      maxSiteCheckDegree: Math.max(...syndromes.map((v) => count(v.x) + count(v.z))),
      kappaNumerator: String(bestN / d),
      kappaDenominator: String(bestD / d),
      witnessSyndrome: syndrome.toString(16),
      witnessPauli: error.map((e) => ['I', 'X', 'Z', 'Y'][e]!).join(''),
      witnessReducedWeight: weight,
      witnessSyndromeWeight: count(syndrome),
      population: nodes.map((a) => ({
        syndrome: a.syndrome.toString(16),
        reducedWeight: a.distance,
      })),
      familyThresholdClaimAllowed: false as const,
    },
  };
}
