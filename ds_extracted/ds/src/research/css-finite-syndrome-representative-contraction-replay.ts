import { createHash } from 'node:crypto';
import type {
  certifyCssFiniteSyndromeRepresentativeContraction,
  CssFiniteSyndromeRepresentativeContractionRequest,
} from './css-finite-syndrome-representative-contraction.js';
import type { FiniteConnectedRegionGraphRequest } from './finite-connected-region-closeness.js';
export type CssFiniteSyndromeRepresentativeContractionReport = ReturnType<
  typeof certifyCssFiniteSyndromeRepresentativeContraction
>;
/** Independently reconstruct fixed same-syndrome representatives with a
 * dynamic program over data columns, not enumeration of physical errors.
 * Reconstruct finite graph regions from connected singleton growth. */
export function verifyCssFiniteSyndromeRepresentativeContraction(
  input: CssFiniteSyndromeRepresentativeContractionRequest,
  claimed: CssFiniteSyndromeRepresentativeContractionReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-finite-syndrome-column-dynamic-program-and-connected-growth-replay' as const,
    n = r.dataGraph.vertices,
    m = r.checkGraph.vertices,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, k: number) => typeof s === 'string' && s.length === k && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 18) ||
    !safe(m, 1, 14) ||
    r.checkRows.length !== m ||
    r.checkRows.some((x) => !valid(x, n)) ||
    r.decoder.length !== 2 ** m ||
    !safe(r.inputClosenessCap, 0, r.dataGraph.scale) ||
    !safe(r.measurementClosenessCap, 0, r.checkGraph.scale) ||
    !safe(r.residualClosenessCap, 0, r.dataGraph.scale) ||
    !safe(r.maxCensusWork, 1, 50_000_000) ||
    !safe(maxReplayWork, 1, 50_000_000)
  )
    throw new RangeError('Invalid syndrome contraction replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  let work = 0;
  const mask = (x: string) => [...x].reduce((v, b, i) => v + (b === '1' ? 2 ** i : 0), 0),
    string = (x: number, k: number) =>
      Array.from({ length: k }, (_, i) => String(Math.floor(x / 2 ** i) % 2)).join(''),
    ones = (x: number, k: number) => [...string(x, k)].filter((b) => b === '1').length;
  function graph(g: FiniteConnectedRegionGraphRequest) {
    const k = g.vertices;
    if (
      !safe(g.scale, 1, k) ||
      !safe(g.maxConnectedSubsets, 1, 262144) ||
      !safe(g.maxGraphWork, 1, 20_000_000) ||
      g.edges.length > (k * (k - 1)) / 2
    )
      throw new RangeError('Invalid graph');
    const seenEdges = new Set<string>(),
      adj = Array.from({ length: k }, () => new Set<number>());
    const edges = g.edges
      .map(({ u, v }) => {
        if (!safe(u, 0, k - 1) || !safe(v, 0, k - 1) || u === v)
          throw new RangeError('Invalid graph edge');
        const a = Math.min(u, v),
          b = Math.max(u, v),
          key = `${a},${b}`;
        if (seenEdges.has(key)) throw new RangeError('Duplicate edge');
        seenEdges.add(key);
        adj[u]!.add(v);
        adj[v]!.add(u);
        return { u: a, v: b };
      })
      .sort((a, b) => a.u - b.u || a.v - b.v);
    const regions = Array.from({ length: k }, (_, i) => new Set([i])),
      seen = new Set(regions.map((v) => [...v].join(',')));
    if (regions.length > g.maxConnectedSubsets) return null;
    for (const region of regions) {
      if (region.size === g.scale) continue;
      for (const a of region)
        for (const b of adj[a]!) {
          if (++work > maxReplayWork) return null;
          if (region.has(b)) continue;
          const seq = [...region, b].sort((x, y) => x - y),
            key = seq.join(',');
          if (!seen.has(key)) {
            if (regions.length >= g.maxConnectedSubsets) return null;
            seen.add(key);
            regions.push(new Set(seq));
          }
        }
    }
    return {
      regions,
      digest: createHash('sha256')
        .update(JSON.stringify([k, edges, g.scale]))
        .digest('hex'),
    };
  }
  const D = graph(r.dataGraph),
    S = graph(r.checkGraph);
  if (D === null || S === null)
    return { status: 'replay-budget-exhausted' as const, scope, certificate: null };
  const col = Array.from({ length: n }, (_, i) => mask(r.checkRows.map((row) => row[i]!).join(''))),
    syndrome = (x: string) => [...x].reduce((s, b, i) => (b === '1' ? s ^ col[i]! : s), 0),
    decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(mask(row.syndrome)))
      throw new RangeError('Invalid complete decoder table');
    decoder.set(mask(row.syndrome), syndrome(row.correction));
  }
  let reps = new Map([[0, { x: 0, w: 0 }]]);
  for (const [i, h] of col.entries()) {
    const next = new Map(reps);
    for (const [s, v] of reps) {
      if (++work > maxReplayWork)
        return { status: 'replay-budget-exhausted' as const, scope, certificate: null };
      const t = s ^ h,
        c = { x: v.x + 2 ** i, w: v.w + 1 },
        old = next.get(t);
      if (!old || c.w < old.w || (c.w === old.w && c.x < old.x)) next.set(t, c);
    }
    reps = next;
  }
  if (work + reps.size * D.regions.length + 2 ** m * S.regions.length > maxReplayWork)
    return { status: 'replay-budget-exhausted' as const, scope, certificate: null };
  work += reps.size * D.regions.length + 2 ** m * S.regions.length;
  const close = (x: number, k: number, regions: ReadonlyArray<Set<number>>) => {
    const seq = string(x, k);
    return regions.reduce(
      (max, R) => Math.max(max, [...R].filter((i) => seq[i] === '1').length),
      0,
    );
  };
  const dc = new Map([...reps].map(([s, e]) => [s, close(e.x, n, D.regions)])),
    sc = Array.from({ length: 2 ** m }, (_, u) => close(u, m, S.regions)),
    ideal = [...reps.keys()].filter((s) => dc.get(s)! <= r.inputClosenessCap).sort((a, b) => a - b),
    noise = sc.flatMap((c, u) => (c <= r.measurementClosenessCap ? [u] : []));
  const pairs = ideal.length * noise.length,
    producerWork = 2 ** n * m + reps.size * D.regions.length + 2 ** m * S.regions.length + pairs;
  if (work + pairs > maxReplayWork || producerWork > r.maxCensusWork)
    return { status: 'replay-budget-exhausted' as const, scope, certificate: null };
  work += pairs;
  let maximum = -1,
    violations = 0;
  type Witness = NonNullable<
    NonNullable<CssFiniteSyndromeRepresentativeContractionReport['certificate']>['worst']
  >;
  let worst: Witness | null = null,
    firstViolation: Witness | null = null;
  for (const s of ideal)
    for (const u of noise) {
      const y = s ^ u,
        t = s ^ decoder.get(y)!,
        res = dc.get(t)!;
      const z = {
        idealSyndrome: string(s, m),
        measuredSyndrome: string(y, m),
        inputRepresentative: string(reps.get(s)!.x, n),
        residualSyndrome: string(t, m),
        residualRepresentative: string(reps.get(t)!.x, n),
        inputCloseness: dc.get(s)!,
        measurementCloseness: sc[u]!,
        residualCloseness: res,
      };
      if (res > maximum) {
        maximum = res;
        worst = z;
      }
      if (res > r.residualClosenessCap) {
        violations++;
        firstViolation ??= z;
      }
    }
  const expected = {
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify([
          r.checkRows,
          D.digest,
          S.digest,
          [...r.decoder].sort((a, b) => a.syndrome.localeCompare(b.syndrome)),
          r.inputClosenessCap,
          r.measurementClosenessCap,
          r.residualClosenessCap,
        ]),
      )
      .digest('hex'),
    representativeRule: 'minimum-hamming-weight-then-smallest-numeric-mask',
    reachableSyndromes: reps.size,
    eligibleIdealSyndromes: ideal.length,
    eligibleMeasurementErrors: noise.length,
    eligiblePairs: pairs,
    violations,
    maxResidualCloseness: maximum,
    worst,
    firstViolation,
    work: producerWork,
    fullPauliChannelEstablished: false,
    familyThresholdClaimAllowed: false,
  };
  if (
    [...reps.values()].some((e) => ones(e.x, n) !== e.w) ||
    p.status !==
      (violations
        ? 'finite-syndrome-contraction-violated'
        : 'certified-finite-syndrome-contraction') ||
    JSON.stringify(expected) !== JSON.stringify(p.certificate)
  )
    return mismatch('independently reconstructed representative or contraction census differs');
  return {
    status: 'verified-finite-syndrome-contraction-census' as const,
    scope,
    certificate: { ...expected, replayWork: work },
  };
}
