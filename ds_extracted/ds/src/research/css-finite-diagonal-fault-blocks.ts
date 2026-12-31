import { createHash } from 'node:crypto';
import {
  compileCssFiniteJointFaultDistribution,
  type CssFiniteJointFaultDistributionRequest,
} from './css-finite-joint-fault-distribution.js';
import {
  enumerateFiniteConnectedRegions,
  finiteBitMask,
  finiteBitString,
  finiteBitWeight,
  type FiniteConnectedRegionGraphRequest,
} from './finite-connected-region-closeness.js';
import type { FiniteFaultClusterDensityRequest } from './finite-fault-cluster-density.js';
export interface CssFiniteDiagonalFaultBlocksRequest {
  readonly law: CssFiniteJointFaultDistributionRequest;
  readonly checkRows: readonly string[];
  readonly dataGraph: FiniteConnectedRegionGraphRequest;
  readonly decoder: ReadonlyArray<{ readonly syndrome: string; readonly correction: string }>;
  readonly propagatedLocationEnvelopes: ReadonlyArray<{
    readonly id: string;
    readonly propagatedSupport: string;
  }>;
  readonly retainedRepresentativeClosenessCap: number;
  readonly minimumLargeComponentSize: number;
  readonly requiredDensity: FiniteFaultClusterDensityRequest['requiredDensity'];
  readonly maxFamilyWork: number;
  readonly maxBlockTrials: number;
  readonly maxBlocks: number;
  readonly maxRepresentativeWork: number;
}
/** Generate every retained classical diagonal path of one explicitly
 * independent categorical binary Pauli cycle. Retain fault-location identity
 * before XOR cancellation; do not mistake aggregate atoms for fault sets.
 * The supplied propagation envelopes are data-vertex footprints, not a
 * verified extraction-circuit propagation proof. */
export function enumerateCssFiniteDiagonalFaultBlocks(input: CssFiniteDiagonalFaultBlocksRequest) {
  const r = structuredClone(input),
    scope =
      'exhaustive-within-declared-finite-classical-diagonal-location-model-not-coherent-circuit-blocks' as const,
    n = r.law.qubits,
    m = r.law.checks,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    valid = (s: string, k: number) => typeof s === 'string' && s.length === k && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 12) ||
    !safe(m, 1, 12) ||
    r.dataGraph.vertices !== n ||
    r.checkRows.length !== m ||
    r.checkRows.some((x) => !valid(x, n)) ||
    r.decoder.length !== 2 ** m ||
    !safe(r.retainedRepresentativeClosenessCap, 0, r.dataGraph.scale) ||
    !safe(r.maxBlockTrials, 1, 2_000_000) ||
    !safe(r.maxBlocks, 1, 1024) ||
    !safe(r.maxRepresentativeWork, 1, 20_000_000) ||
    !safe(r.minimumLargeComponentSize, 1, n) ||
    !safe(r.requiredDensity.numerator, 0, 1_000_000) ||
    !safe(r.requiredDensity.denominator, 1, 1_000_000) ||
    !safe(r.maxFamilyWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid finite diagonal block enumeration');
  const law = compileCssFiniteJointFaultDistribution(r.law);
  if (law.certificate === null)
    return { status: 'law-reference-withheld' as const, scope, certificate: null };
  const g = enumerateFiniteConnectedRegions(r.dataGraph);
  if (g.certificate === null)
    return { status: 'graph-reference-withheld' as const, scope, certificate: null };
  if (
    r.propagatedLocationEnvelopes.length !== r.law.locations.length ||
    new Set(r.propagatedLocationEnvelopes.map((x) => x.id)).size !==
      r.propagatedLocationEnvelopes.length ||
    r.propagatedLocationEnvelopes.some(
      (x) => !valid(x.propagatedSupport, n) || !x.propagatedSupport.includes('1'),
    )
  )
    throw new RangeError('Invalid location propagation envelope manifest');
  const env = new Map(
      r.propagatedLocationEnvelopes.map((x) => [x.id, finiteBitMask(x.propagatedSupport)]),
    ),
    H = r.checkRows.map(finiteBitMask),
    syndrome = (e: number) => H.reduce((s, h, i) => s | ((finiteBitWeight(h & e) % 2) << i), 0),
    decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (
      !valid(row.syndrome, m) ||
      !valid(row.correction, n) ||
      decoder.has(finiteBitMask(row.syndrome))
    )
      throw new RangeError('Invalid complete decoder table');
    decoder.set(finiteBitMask(row.syndrome), finiteBitMask(row.correction));
  }
  const alternatives = r.law.locations.map((l) => {
    const envelope = env.get(l.id);
    if (envelope === undefined) throw new RangeError('Unbound location envelope');
    const seen = new Map<number, { data: number; noise: number }>();
    for (const x of l.outcomes) {
      if (BigInt(x.numerator) === 0n) continue;
      const data = finiteBitMask(x.data),
        noise = finiteBitMask(x.syndrome);
      if ((data & ~envelope) !== 0)
        throw new RangeError('Location envelope omits a declared data fault');
      seen.set(data | (noise << n), { data, noise });
    }
    return { id: l.id, atoms: [...seen.values()] };
  });
  let work = 2 ** n * m;
  if (work > r.maxRepresentativeWork)
    return { status: 'representative-work-exhausted' as const, scope, certificate: null };
  const reps = new Map<number, number>();
  for (let x = 0; x < 2 ** n; x++) {
    const s = syndrome(x),
      old = reps.get(s);
    if (old === undefined || finiteBitWeight(x) < finiteBitWeight(old)) reps.set(s, x);
  }
  work += reps.size * g.certificate.connectedMasks.length;
  if (work > r.maxRepresentativeWork)
    return { status: 'representative-work-exhausted' as const, scope, certificate: null };
  const close = (x: number) =>
      g.certificate.connectedMasks.reduce((v, k) => Math.max(v, finiteBitWeight(x & k)), 0),
    retained = new Map(
      [...reps].filter(([, x]) => close(x) <= r.retainedRepresentativeClosenessCap),
    );
  let combinations = 1;
  for (const l of alternatives) {
    if (combinations > r.maxBlockTrials / l.atoms.length)
      return { status: 'block-trial-budget-exhausted' as const, scope, certificate: null };
    combinations *= l.atoms.length;
  }
  if (combinations * retained.size > r.maxBlockTrials)
    return { status: 'block-trial-budget-exhausted' as const, scope, certificate: null };
  type Block = FiniteFaultClusterDensityRequest['blocks'][number];
  const blocks: Block[] = [],
    records: Array<{ blockId: string; measuredSyndrome: string }> = [];
  let trials = 0,
    discarded = 0;
  const selected = Array<number>(alternatives.length).fill(0);
  for (let combination = 0; combination < combinations; combination++) {
    let data = 0,
      noise = 0;
    const faults: string[] = [];
    for (const [i, l] of alternatives.entries()) {
      const a = l.atoms[selected[i]!]!;
      data ^= a.data;
      noise ^= a.noise;
      if (a.data !== 0 || a.noise !== 0) faults.push(l.id);
    }
    for (const [s, representative] of retained) {
      trials++;
      const y = syndrome(representative ^ data) ^ noise,
        correction = decoder.get(y)!,
        t = s ^ syndrome(data) ^ syndrome(correction),
        output = retained.get(t);
      if (output === undefined) {
        discarded++;
        continue;
      }
      if (blocks.length === r.maxBlocks)
        return { status: 'block-population-budget-exhausted' as const, scope, certificate: null };
      const id = `${combination}:${s}`;
      blocks.push({
        id,
        faultLocationIds: faults,
        residualSupports: [finiteBitString(representative, n), finiteBitString(output, n)],
        correctionSupport: finiteBitString(correction, n),
      });
      records.push({ blockId: id, measuredSyndrome: finiteBitString(y, m) });
    }
    for (let i = selected.length - 1; i >= 0; i--) {
      selected[i] = selected[i]! + 1;
      if (selected[i]! < alternatives[i]!.atoms.length) break;
      selected[i] = 0;
    }
  }
  if (blocks.length === 0)
    return { status: 'no-retained-diagonal-blocks' as const, scope, certificate: null };
  const densityRequest: FiniteFaultClusterDensityRequest = {
    vertices: n,
    edges: r.dataGraph.edges,
    locations: r.propagatedLocationEnvelopes,
    blocks,
    minimumLargeComponentSize: r.minimumLargeComponentSize,
    requiredDensity: r.requiredDensity,
    maxFamilyWork: r.maxFamilyWork,
  };
  return {
    status: 'complete-declared-diagonal-block-enumeration' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            law.certificate.modelDigest,
            g.certificate.graphDigest,
            r.checkRows,
            r.decoder,
            r.propagatedLocationEnvelopes,
            r.retainedRepresentativeClosenessCap,
          ]),
        )
        .digest('hex'),
      lawModelDigest: law.certificate.modelDigest,
      retainedIdealSyndromes: retained.size,
      locationChoiceCombinations: combinations,
      trials,
      discardedOutsideRetainedSet: discarded,
      blocks: blocks.length,
      densityRequest,
      blockMeasurementRecords: records,
      completeWithinDeclaredDiagonalModel: true as const,
      hiddenIdentityFaultsModeled: false as const,
      coherentOffDiagonalBlocksEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
