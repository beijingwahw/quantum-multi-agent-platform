import { createHash } from 'node:crypto';
import {
  enumerateFiniteConnectedRegions,
  finiteBitMask,
  finiteBitString,
  finiteBitWeight,
  type FiniteConnectedRegionGraphRequest,
} from './finite-connected-region-closeness.js';
export interface CssFiniteSyndromeRepresentativeContractionRequest {
  readonly checkRows: readonly string[];
  readonly dataGraph: FiniteConnectedRegionGraphRequest;
  readonly checkGraph: FiniteConnectedRegionGraphRequest;
  readonly decoder: ReadonlyArray<{ readonly syndrome: string; readonly correction: string }>;
  readonly inputClosenessCap: number;
  readonly measurementClosenessCap: number;
  readonly residualClosenessCap: number;
  readonly maxCensusWork: number;
}
/** Finite binary-sector analogue of Proposition 5, Condition 1, Eq. (60),
 * arXiv:2612.22323. Select the minimum-Hamming same-SYNDROME representative
 * (numeric mask tie break); this is NOT reduction modulo stabilizers. */
export function certifyCssFiniteSyndromeRepresentativeContraction(
  input: CssFiniteSyndromeRepresentativeContractionRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-binary-sector-fixed-minimum-syndrome-representative-closeness-contraction' as const,
    n = r.dataGraph.vertices,
    m = r.checkGraph.vertices,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, k: number) => typeof s === 'string' && s.length === k && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 18) ||
    !safe(m, 1, 14) ||
    r.checkRows.length !== m ||
    r.checkRows.some((s) => !valid(s, n)) ||
    r.decoder.length !== 2 ** m ||
    !safe(r.inputClosenessCap, 0, r.dataGraph.scale) ||
    !safe(r.measurementClosenessCap, 0, r.checkGraph.scale) ||
    !safe(r.residualClosenessCap, 0, r.dataGraph.scale) ||
    !safe(r.maxCensusWork, 1, 50_000_000)
  )
    throw new RangeError('Invalid finite syndrome-representative contraction');
  const data = enumerateFiniteConnectedRegions(r.dataGraph),
    checks = enumerateFiniteConnectedRegions(r.checkGraph);
  if (data.certificate === null || checks.certificate === null)
    return { status: 'graph-reference-withheld' as const, scope, certificate: null };
  const H = r.checkRows.map(finiteBitMask),
    syndrome = (x: number) => H.reduce((s, h, i) => s | ((finiteBitWeight(h & x) % 2) << i), 0),
    decode = new Map<number, number>();
  for (const d of r.decoder) {
    if (!valid(d.syndrome, m) || !valid(d.correction, n) || decode.has(finiteBitMask(d.syndrome)))
      throw new RangeError('Invalid complete decoder table');
    decode.set(finiteBitMask(d.syndrome), syndrome(finiteBitMask(d.correction)));
  }
  let work = 2 ** n * m;
  if (work > r.maxCensusWork)
    return { status: 'census-budget-exhausted' as const, scope, certificate: null };
  const reps = new Map<number, number>();
  for (let x = 0; x < 2 ** n; x++) {
    const s = syndrome(x),
      old = reps.get(s);
    if (old === undefined || finiteBitWeight(x) < finiteBitWeight(old)) reps.set(s, x);
  }
  const D = data.certificate.connectedMasks,
    S = checks.certificate.connectedMasks;
  work += reps.size * D.length + 2 ** m * S.length;
  if (work > r.maxCensusWork)
    return { status: 'census-budget-exhausted' as const, scope, certificate: null };
  const close = (x: number, regions: readonly number[]) =>
    regions.reduce((v, k) => Math.max(v, finiteBitWeight(x & k)), 0);
  const dc = new Map([...reps].map(([s, x]) => [s, close(x, D)])),
    sc = Array.from({ length: 2 ** m }, (_, u) => close(u, S)),
    ideal = [...reps.keys()].filter((s) => dc.get(s)! <= r.inputClosenessCap).sort((a, b) => a - b),
    noise = sc.flatMap((c, u) => (c <= r.measurementClosenessCap ? [u] : []));
  work += ideal.length * noise.length;
  if (work > r.maxCensusWork)
    return { status: 'census-budget-exhausted' as const, scope, certificate: null };
  let maxResidual = -1,
    violations = 0;
  type Witness = {
    idealSyndrome: string;
    measuredSyndrome: string;
    inputRepresentative: string;
    residualSyndrome: string;
    residualRepresentative: string;
    inputCloseness: number;
    measurementCloseness: number;
    residualCloseness: number;
  };
  let worst: Witness | null = null,
    firstViolation: Witness | null = null;
  for (const s of ideal)
    for (const u of noise) {
      const y = s ^ u,
        t = s ^ decode.get(y)!,
        c = dc.get(t)!;
      const w = {
        idealSyndrome: finiteBitString(s, m),
        measuredSyndrome: finiteBitString(y, m),
        inputRepresentative: finiteBitString(reps.get(s)!, n),
        residualSyndrome: finiteBitString(t, m),
        residualRepresentative: finiteBitString(reps.get(t)!, n),
        inputCloseness: dc.get(s)!,
        measurementCloseness: sc[u]!,
        residualCloseness: c,
      };
      if (c > maxResidual) {
        maxResidual = c;
        worst = w;
      }
      if (c > r.residualClosenessCap) {
        violations++;
        firstViolation ??= w;
      }
    }
  return {
    status: violations
      ? ('finite-syndrome-contraction-violated' as const)
      : ('certified-finite-syndrome-contraction' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            r.checkRows,
            data.certificate.graphDigest,
            checks.certificate.graphDigest,
            [...r.decoder].sort((a, b) => a.syndrome.localeCompare(b.syndrome)),
            r.inputClosenessCap,
            r.measurementClosenessCap,
            r.residualClosenessCap,
          ]),
        )
        .digest('hex'),
      representativeRule: 'minimum-hamming-weight-then-smallest-numeric-mask' as const,
      reachableSyndromes: reps.size,
      eligibleIdealSyndromes: ideal.length,
      eligibleMeasurementErrors: noise.length,
      eligiblePairs: ideal.length * noise.length,
      violations,
      maxResidualCloseness: maxResidual,
      worst,
      firstViolation,
      work,
      fullPauliChannelEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
