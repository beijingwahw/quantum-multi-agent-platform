import { createHash } from 'node:crypto';
export type ChainSpinInteger = number | string;
export interface ExactThreeBodyChainGroundRequest {
  readonly fields: readonly ChainSpinInteger[];
  readonly nearestCouplings: readonly ChainSpinInteger[];
  readonly nextNearestCouplings: readonly ChainSpinInteger[];
  readonly tripletCouplings: readonly ChainSpinInteger[];
  readonly maximumTransitions: number;
}
export function parseChainSpinInteger(x: ChainSpinInteger) {
  if (typeof x === 'number') {
    if (!Number.isSafeInteger(x)) throw new RangeError('Invalid chain integer coefficient');
    return BigInt(x);
  }
  if (typeof x !== 'string' || x.length > 65 || !/^(0|-?[1-9][0-9]*)$/.test(x))
    throw new RangeError('Invalid bounded chain integer coefficient');
  return BigInt(x);
}
/** Exact declared integer three-body open chain (treewidth <=2). Four
 * boundary states, count all minimizing configurations, select the
 * lexicographically first (-1 before +1) without storing full strings. */
export function solveExactThreeBodyChainGround(input: ExactThreeBodyChainGroundRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-integer-open-three-body-chain-ground-state-and-degeneracy' as const,
    n = r.fields.length;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 10000 ||
    r.nearestCouplings.length !== Math.max(0, n - 1) ||
    r.nextNearestCouplings.length !== Math.max(0, n - 2) ||
    r.tripletCouplings.length !== Math.max(0, n - 2) ||
    !Number.isSafeInteger(r.maximumTransitions) ||
    r.maximumTransitions < 1 ||
    r.maximumTransitions > 1000000
  )
    throw new RangeError('Invalid original bounded three-body chain population');
  const h = r.fields.map(parseChainSpinInteger),
    j = r.nearestCouplings.map(parseChainSpinInteger),
    l = r.nextNearestCouplings.map(parseChainSpinInteger),
    k = r.tripletCouplings.map(parseChainSpinInteger),
    spin = (b: number) => (b === 0 ? -1n : 1n),
    local = (i: number, prior: number, b: number) => {
      const v = spin(b),
        a = spin(prior & 1),
        z = spin((prior >> 1) & 1);
      return (
        h[i]! * v +
        (i > 0 ? j[i - 1]! * a * v : 0n) +
        (i > 1 ? l[i - 2]! * z * v + k[i - 2]! * z * a * v : 0n)
      );
    },
    transitions = 2 + (n > 1 ? 4 : 0) + Math.max(0, n - 2) * 8;
  if (transitions > r.maximumTransitions)
    return {
      status: 'exact-three-body-chain-transition-work-withheld' as const,
      scope,
      certificate: null,
    };
  type Entry = { cost: bigint; count: bigint; rank: number; previous: number };
  let dp = new Map<number, Entry>([[-1, { cost: 0n, count: 1n, rank: 0, previous: -1 }]]);
  const history: Array<Map<number, Entry>> = [];
  for (let i = 0; i < n; i++) {
    const next = new Map<number, Entry>();
    for (const [prior, e] of dp)
      for (const b of [0, 1]) {
        const state = i === 0 ? b : ((prior & 1) << 1) | b,
          cost = e.cost + local(i, prior, b),
          old = next.get(state);
        if (!old || cost < old.cost)
          next.set(state, { cost, count: e.count, rank: 0, previous: prior });
        else if (cost === old.cost) {
          old.count += e.count;
          if (e.rank < dp.get(old.previous)!.rank) old.previous = prior;
        }
      }
    const ranked = [...next.entries()].sort(
      (a, b) =>
        dp.get(a[1].previous)!.rank - dp.get(b[1].previous)!.rank || (a[0] & 1) - (b[0] & 1),
    );
    ranked.forEach(([, e], i) => (e.rank = i));
    history.push(next);
    dp = next;
  }
  const minima = [...dp.entries()].sort((a, b) =>
      a[1].cost < b[1].cost ? -1 : a[1].cost > b[1].cost ? 1 : a[1].rank - b[1].rank,
    ),
    best = minima[0]!,
    optimalEnergy = best[1].cost,
    degeneracy = minima
      .filter((x) => x[1].cost === optimalEnergy)
      .reduce((s, x) => s + x[1].count, 0n),
    spins: Array<-1 | 1> = Array<-1 | 1>(n);
  let state = best[0];
  for (let i = n - 1; i >= 0; i--) {
    spins[i] = (state & 1) === 0 ? -1 : 1;
    state = history[i]!.get(state)!.previous;
  }
  const certificate = {
    optimalEnergy: String(optimalEnergy),
    groundStateDegeneracy: String(degeneracy),
    lexicographicGroundSpins: spins,
    transitions,
    treewidthUpperBound: Math.min(2, n - 1),
    declaredIntegerModelOnly: true as const,
    quantumAdvantageEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-exact-three-body-chain-ground-state' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
