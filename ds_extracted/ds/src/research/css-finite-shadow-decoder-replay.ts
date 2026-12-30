import { createHash } from 'node:crypto';
import {
  enumerateFiniteConnectedRegions,
  finiteBitMask,
  finiteBitString,
  finiteBitWeight,
} from './finite-connected-region-closeness.js';
import type {
  decodeCssFiniteShadow,
  CssFiniteShadowDecoderRequest,
} from './css-finite-shadow-decoder.js';
export type CssFiniteShadowDecoderReport = ReturnType<typeof decodeCssFiniteShadow>;
/** Independent combined lexicographic census over every eligible data
 * error, rather than the producer's syndrome-grouped two-stage reduction.
 * The tuple prioritizes syndrome adjustment, then error closeness exactly. */
export function verifyCssFiniteShadowDecoder(
  input: CssFiniteShadowDecoderRequest,
  claimed: CssFiniteShadowDecoderReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-finite-shadow-decoder-combined-lexicographic-census' as const;
  const n = r.qubits,
    m = r.checkRows.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (x: string, len: number) =>
      typeof x === 'string' && x.length === len && /^[01]+$/.test(x);
  if (
    !safe(maxReplayWork, 1, 20_000_000) ||
    !safe(n, 1, 14) ||
    !safe(m, 1, 14) ||
    !safe(r.dataScale, 1, n) ||
    !safe(r.syndromeScale, 1, m) ||
    !safe(r.maximumDataCloseness, 0, r.dataScale) ||
    r.checkRows.some((s) => !valid(s, n) || !s.includes('1')) ||
    r.measuredSyndromes.length < 1 ||
    r.measuredSyndromes.length > 16384 ||
    new Set(r.measuredSyndromes).size !== r.measuredSyndromes.length ||
    r.measuredSyndromes.some((s) => !valid(s, m))
  )
    throw new RangeError('Invalid finite shadow replay bounds');
  if (p.certificate === null)
    return { status: 'claimed-decoding-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const digest = createHash('sha256')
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
    .digest('hex');
  if (c.modelDigest !== digest || c.rows.length !== r.measuredSyndromes.length)
    return mismatch('original finite shadow model identity');
  const dataEdges = new Map<string, { u: number; v: number }>(),
    checkEdges = new Map<string, { u: number; v: number }>();
  for (const row of r.checkRows) {
    const sites = Array.from(row, (_, i) => i).filter((i) => row[i] === '1');
    for (const [i, u] of sites.entries())
      for (const v of sites.slice(i + 1)) dataEdges.set(String(u) + ',' + String(v), { u, v });
  }
  for (let site = 0; site < n; site++) {
    const checks = r.checkRows.map((_, j) => j).filter((j) => r.checkRows[j]![site] === '1');
    for (const [i, u] of checks.entries())
      for (const v of checks.slice(i + 1)) checkEdges.set(String(u) + ',' + String(v), { u, v });
  }
  const data = enumerateFiniteConnectedRegions({
      vertices: n,
      edges: [...dataEdges.values()],
      scale: r.dataScale,
      maxConnectedSubsets: r.maxConnectedSubsets,
      maxGraphWork: r.maxGraphWork,
    }),
    syndrome = enumerateFiniteConnectedRegions({
      vertices: m,
      edges: [...checkEdges.values()],
      scale: r.syndromeScale,
      maxConnectedSubsets: r.maxConnectedSubsets,
      maxGraphWork: r.maxGraphWork,
    });
  if (data.certificate === null || syndrome.certificate === null)
    return { status: 'graph-replay-withheld' as const, scope, certificate: null };
  const a = data.certificate,
    b = syndrome.certificate;
  if (a.graphDigest !== c.dataGraphDigest || b.graphDigest !== c.syndromeGraphDigest)
    return mismatch('original graph digest');
  class Exhausted extends Error {}
  let work = 0;
  const close = (x: number, regions: readonly number[]) => {
    let best = 0;
    for (const mask of regions) {
      if (work === maxReplayWork) throw new Exhausted();
      work++;
      best = Math.max(best, finiteBitWeight(mask & x));
    }
    return best;
  };
  try {
    const errors: Array<{ e: number; s: number; dataClose: number; dataWeight: number }> = [],
      seen = new Set<number>();
    for (let e = 0; e < 2 ** n; e++) {
      const dataClose = close(e, a.connectedMasks);
      if (dataClose > r.maximumDataCloseness) continue;
      const s = r.checkRows.reduce(
        (z, row, j) => z | (finiteBitWeight(finiteBitMask(row) & e) % 2 !== 0 ? 1 << j : 0),
        0,
      );
      errors.push({ e, s, dataClose, dataWeight: finiteBitWeight(e) });
      seen.add(s);
    }
    const declared =
      2 ** n * (a.connectedMasks.length + n * m + 1) +
      r.measuredSyndromes.length * seen.size * (b.connectedMasks.length + 1);
    if (c.syndromeCandidates !== seen.size || c.work !== declared || declared > r.maxShadowWork)
      return mismatch('finite shadow population or work summary');
    const less = (a: readonly number[], b: readonly number[]) => {
      for (const [i, v] of a.entries()) {
        if (v < b[i]!) return true;
        if (v > b[i]!) return false;
      }
      return false;
    };
    for (const [i, measured] of r.measuredSyndromes.entries()) {
      const y = finiteBitMask(measured);
      let best: number[] | null = null;
      for (const e of errors) {
        const u = y ^ e.s,
          candidate = [
            close(u, b.connectedMasks),
            finiteBitWeight(u),
            e.s,
            e.dataClose,
            e.dataWeight,
            e.e,
          ];
        if (best === null || less(candidate, best)) best = candidate;
      }
      if (best === null) throw new Error('Missing finite shadow replay candidate');
      const row = c.rows[i];
      if (
        row?.measured !== measured ||
        row.adjustedSyndrome !== finiteBitString(best[2]!, m) ||
        row.syndromeCorrection !== finiteBitString(y ^ best[2]!, m) ||
        row.syndromeCorrectionCloseness !== best[0] ||
        row.dataCorrection !== finiteBitString(best[5]!, n) ||
        row.dataCorrectionCloseness !== best[3]
      )
        return mismatch('transmitted correction fails complete lexicographic census');
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'shadow-replay-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
  return {
    status: 'verified-exact-finite' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      syndromeCandidates: c.syndromeCandidates,
      rows: c.rows.length,
      replayWork: work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
