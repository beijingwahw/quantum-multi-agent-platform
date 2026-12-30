import { createHash } from 'node:crypto';
import {
  enumerateFiniteConnectedRegions,
  finiteBitMask,
  finiteBitString,
  finiteBitWeight,
} from './finite-connected-region-closeness.js';
export interface CssFiniteShadowDecoderRequest {
  readonly qubits: number;
  readonly checkRows: readonly string[];
  readonly dataScale: number;
  readonly syndromeScale: number;
  readonly maximumDataCloseness: number;
  readonly measuredSyndromes: readonly string[];
  readonly maxConnectedSubsets: number;
  readonly maxGraphWork: number;
  readonly maxShadowWork: number;
}
/** Build a declared binary CSS-sector data graph (qubits sharing a check)
 * and syndrome graph (checks sharing a qubit) without inferring geometry. */
export function finiteShadowGraphs(rows: readonly string[], n: number) {
  const data: Array<{ u: number; v: number }> = [],
    syndrome: Array<{ u: number; v: number }> = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      if (rows.some((row) => row[i] === '1' && row[j] === '1')) data.push({ u: i, v: j });
  const masks = rows.map(finiteBitMask);
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++)
      if ((masks[i]! & masks[j]!) !== 0) syndrome.push({ u: i, v: j });
  return { data, syndrome, masks };
}
const closeness = (mask: number, regions: readonly number[]) =>
  regions.reduce((max, r) => Math.max(max, finiteBitWeight(mask & r)), 0);
/** Finite binary-sector version of the two-stage closeness shadow selection
 * in arXiv:2612.22323 Eq. (18). Enumerate candidate data errors under an
 * explicit closeness cap, choose the closest candidate syndrome, then its
 * minimum data-closeness representative with deterministic tie breaks. */
export function decodeCssFiniteShadow(input: CssFiniteShadowDecoderRequest) {
  const r = structuredClone(input),
    scope =
      'finite-binary-CSS-shadow-closeness-decoder-no-asymptotic-or-circuit-threshold' as const;
  const safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi,
    n = r.qubits,
    m = r.checkRows.length,
    valid = (x: string, len: number) =>
      typeof x === 'string' && x.length === len && /^[01]+$/.test(x);
  if (
    !safe(n, 1, 14) ||
    !safe(m, 1, 14) ||
    !safe(r.dataScale, 1, n) ||
    !safe(r.syndromeScale, 1, m) ||
    !safe(r.maximumDataCloseness, 0, r.dataScale) ||
    !safe(r.maxShadowWork, 1, 20_000_000) ||
    r.checkRows.some((s) => !valid(s, n) || !s.includes('1')) ||
    r.measuredSyndromes.length < 1 ||
    r.measuredSyndromes.length > 16384 ||
    new Set(r.measuredSyndromes).size !== r.measuredSyndromes.length ||
    r.measuredSyndromes.some((s) => !valid(s, m))
  )
    throw new RangeError('Invalid finite shadow decoder request');
  const graphs = finiteShadowGraphs(r.checkRows, n),
    data = enumerateFiniteConnectedRegions({
      vertices: n,
      edges: graphs.data,
      scale: r.dataScale,
      maxConnectedSubsets: r.maxConnectedSubsets,
      maxGraphWork: r.maxGraphWork,
    }),
    syndrome = enumerateFiniteConnectedRegions({
      vertices: m,
      edges: graphs.syndrome,
      scale: r.syndromeScale,
      maxConnectedSubsets: r.maxConnectedSubsets,
      maxGraphWork: r.maxGraphWork,
    });
  if (data.certificate === null || syndrome.certificate === null)
    return { status: 'connected-region-reference-withheld' as const, scope, certificate: null };
  const a = data.certificate,
    b = syndrome.certificate,
    charge = 2 ** n * (a.connectedMasks.length + n * m + 1);
  if (charge > r.maxShadowWork)
    return { status: 'shadow-work-budget-exhausted' as const, scope, certificate: null };
  const candidates = new Map<number, { error: number; closeness: number; weight: number }>();
  for (let e = 0; e < 2 ** n; e++) {
    const close = closeness(e, a.connectedMasks);
    if (close > r.maximumDataCloseness) continue;
    const s = graphs.masks.reduce(
        (z, h, j) => z | (finiteBitWeight(h & e) % 2 !== 0 ? 1 << j : 0),
        0,
      ),
      weight = finiteBitWeight(e),
      old = candidates.get(s);
    if (
      !old ||
      close < old.closeness ||
      (close === old.closeness && (weight < old.weight || (weight === old.weight && e < old.error)))
    )
      candidates.set(s, { error: e, closeness: close, weight });
  }
  const work =
    charge + r.measuredSyndromes.length * candidates.size * (b.connectedMasks.length + 1);
  if (work > r.maxShadowWork)
    return { status: 'shadow-work-budget-exhausted' as const, scope, certificate: null };
  const rows = r.measuredSyndromes.map((measured) => {
    const y = finiteBitMask(measured);
    let best: {
      s: number;
      syndromeCloseness: number;
      syndromeWeight: number;
      error: number;
      dataCloseness: number;
    } | null = null;
    for (const [s, e] of candidates) {
      const u = y ^ s,
        syndromeCloseness = closeness(u, b.connectedMasks),
        syndromeWeight = finiteBitWeight(u);
      if (
        !best ||
        syndromeCloseness < best.syndromeCloseness ||
        (syndromeCloseness === best.syndromeCloseness &&
          (syndromeWeight < best.syndromeWeight ||
            (syndromeWeight === best.syndromeWeight && s < best.s)))
      )
        best = { s, syndromeCloseness, syndromeWeight, error: e.error, dataCloseness: e.closeness };
    }
    if (best === null) throw new Error('No finite shadow syndrome candidate');
    return {
      measured,
      adjustedSyndrome: finiteBitString(best.s, m),
      syndromeCorrection: finiteBitString(y ^ best.s, m),
      syndromeCorrectionCloseness: best.syndromeCloseness,
      dataCorrection: finiteBitString(best.error, n),
      dataCorrectionCloseness: best.dataCloseness,
    };
  });
  return {
    status: 'decoded-exact-finite' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            n,
            r.checkRows,
            r.dataScale,
            r.syndromeScale,
            r.maximumDataCloseness,
            r.measuredSyndromes,
          ]),
        )
        .digest('hex'),
      dataGraphDigest: a.graphDigest,
      syndromeGraphDigest: b.graphDigest,
      syndromeCandidates: candidates.size,
      work,
      rows,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
