import { createHash } from 'node:crypto';
import { compileCssFiniteJointFaultDistribution } from './css-finite-joint-fault-distribution.js';
import { verifyCssFiniteJointFaultDistribution } from './css-finite-joint-fault-distribution-replay.js';
import { certifyFiniteConnectedRegionCloseness } from './finite-connected-region-closeness.js';
import { verifyFiniteConnectedRegionCloseness } from './finite-connected-region-closeness-replay.js';
import type {
  enumerateCssFiniteDiagonalFaultBlocks,
  CssFiniteDiagonalFaultBlocksRequest,
} from './css-finite-diagonal-fault-blocks.js';
export type CssFiniteDiagonalFaultBlocksReport = ReturnType<
  typeof enumerateCssFiniteDiagonalFaultBlocks
>;
export interface CssFiniteDiagonalBlockReplayBudget {
  readonly maxLawReplayWork: number;
  readonly maxClosenessReplayWork: number;
  readonly maxRepresentativeTransitions: number;
  readonly maxBlockTrials: number;
}
/** Replay the declared diagonal population by a column syndrome dynamic
 * program, independently checked connected-region values, and recursive
 * categorical branching with unmerged fault identities. */
export function verifyCssFiniteDiagonalFaultBlocks(
  input: CssFiniteDiagonalFaultBlocksRequest,
  claimed: CssFiniteDiagonalFaultBlocksReport,
  budget: CssFiniteDiagonalBlockReplayBudget,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-complete-declared-classical-diagonal-block-population-replay' as const,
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
    !safe(r.maxFamilyWork, 1, 2_000_000) ||
    !safe(budget.maxLawReplayWork, 1, 20_000_000) ||
    !safe(budget.maxClosenessReplayWork, 1, 20_000_000) ||
    !safe(budget.maxRepresentativeTransitions, 1, 20_000_000) ||
    !safe(budget.maxBlockTrials, 1, 2_000_000)
  )
    throw new RangeError('Invalid diagonal population replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const law = compileCssFiniteJointFaultDistribution(r.law);
  if (
    law.certificate === null ||
    verifyCssFiniteJointFaultDistribution(r.law, law, budget.maxLawReplayWork).certificate === null
  )
    return { status: 'law-replay-withheld' as const, scope, certificate: null };
  const encode = (s: string) => [...s].reduce((z, b, i) => z + (b === '1' ? 2 ** i : 0), 0),
    render = (x: number, k: number) =>
      Array.from({ length: k }, (_, i) => String(Math.floor(x / 2 ** i) % 2)).join(''),
    column = Array.from({ length: n }, (_, i) =>
      encode(r.checkRows.map((row) => row[i]!).join('')),
    ),
    syndrome = (x: number) =>
      [...render(x, n)].reduce((u, b, i) => (b === '1' ? u ^ column[i]! : u), 0);
  let reps = new Map([[0, { mask: 0, weight: 0 }]]),
    representativeTransitions = 0;
  for (const [i, h] of column.entries()) {
    const next = new Map(reps);
    for (const [s, e] of reps) {
      if (++representativeTransitions > budget.maxRepresentativeTransitions)
        return {
          status: 'representative-replay-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      const t = s ^ h,
        z = { mask: e.mask + 2 ** i, weight: e.weight + 1 },
        old = next.get(t);
      if (!old || z.weight < old.weight || (z.weight === old.weight && z.mask < old.mask))
        next.set(t, z);
    }
    reps = next;
  }
  const entries = [...reps].sort((a, b) => a[1].mask - b[1].mask),
    rq = {
      ...r.dataGraph,
      supports: entries.map(([, e]) => render(e.mask, n)),
      maxClosenessWork: r.maxRepresentativeWork,
    };
  const close = certifyFiniteConnectedRegionCloseness(rq);
  if (
    close.certificate === null ||
    verifyFiniteConnectedRegionCloseness(rq, close, budget.maxClosenessReplayWork).certificate ===
      null ||
    2 ** n * m + close.certificate.closenessWork > r.maxRepresentativeWork
  )
    return { status: 'closeness-replay-withheld' as const, scope, certificate: null };
  const retained = new Map(
    entries.flatMap(([s, e], i) =>
      close.certificate.supports[i]!.closeness <= r.retainedRepresentativeClosenessCap
        ? [[s, e.mask] as const]
        : [],
    ),
  );
  // Producer inserts syndrome classes at the first physical mask reaching them;
  // that order can differ from minimum-weight representatives. Reconstruct it
  // independently by a column DP that minimizes mask alone, for stable block IDs.
  let first = new Map([[0, 0]]);
  for (const [i, h] of column.entries()) {
    const next = new Map(first);
    for (const [s, x] of first) {
      if (++representativeTransitions > budget.maxRepresentativeTransitions)
        return {
          status: 'representative-replay-budget-exhausted' as const,
          scope,
          certificate: null,
        };
      const t = s ^ h,
        z = x + 2 ** i,
        old = next.get(t);
      if (old === undefined || z < old) next.set(t, z);
    }
    first = next;
  }
  const ideal = [...retained].sort((a, b) => first.get(a[0])! - first.get(b[0])!);
  const decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (!valid(row.syndrome, m) || !valid(row.correction, n) || decoder.has(encode(row.syndrome)))
      throw new RangeError('Invalid decoder table');
    decoder.set(encode(row.syndrome), encode(row.correction));
  }
  const envelopes = new Map(r.propagatedLocationEnvelopes.map((l) => [l.id, l.propagatedSupport]));
  if (
    envelopes.size !== r.law.locations.length ||
    r.propagatedLocationEnvelopes.length !== envelopes.size ||
    [...envelopes.values()].some((x) => !valid(x, n) || !x.includes('1'))
  )
    throw new RangeError('Invalid envelopes');
  const choices = r.law.locations.map((l) => {
    const env = envelopes.get(l.id);
    if (env === undefined) throw new RangeError('Unbound envelope');
    const unique = new Set<string>();
    return {
      id: l.id,
      atoms: l.outcomes.flatMap((o) => {
        if (BigInt(o.numerator) === 0n) return [];
        if ([...o.data].some((b, i) => b === '1' && env[i] !== '1'))
          throw new RangeError('Envelope omits fault');
        const key = o.data + o.syndrome;
        if (unique.has(key)) return [];
        unique.add(key);
        return [{ data: encode(o.data), noise: encode(o.syndrome) }];
      }),
    };
  });
  let combinations = 1;
  for (const l of choices) {
    if (combinations > Math.min(r.maxBlockTrials, budget.maxBlockTrials) / l.atoms.length)
      return { status: 'block-replay-budget-exhausted' as const, scope, certificate: null };
    combinations *= l.atoms.length;
  }
  if (combinations * ideal.length > Math.min(r.maxBlockTrials, budget.maxBlockTrials))
    return { status: 'block-replay-budget-exhausted' as const, scope, certificate: null };
  let combination = 0,
    trials = 0,
    discarded = 0,
    position = 0;
  const state = { incorrect: false };
  function branch(i: number, data: number, noise: number, faults: readonly string[]) {
    if (state.incorrect) return;
    if (i < choices.length) {
      const l = choices[i]!;
      for (const o of l.atoms)
        branch(
          i + 1,
          data ^ o.data,
          noise ^ o.noise,
          o.data !== 0 || o.noise !== 0 ? [...faults, l.id] : faults,
        );
      return;
    }
    for (const [s, e] of ideal) {
      trials++;
      const y = syndrome(e ^ data) ^ noise,
        d = decoder.get(y)!,
        t = syndrome(e ^ data ^ d),
        out = retained.get(t);
      if (out === undefined) {
        discarded++;
        continue;
      }
      const id = `${combination}:${s}`,
        block = {
          id,
          faultLocationIds: faults,
          residualSupports: [render(e, n), render(out, n)],
          correctionSupport: render(d, n),
        },
        record = { blockId: id, measuredSyndrome: render(y, m) };
      if (
        position >= r.maxBlocks ||
        JSON.stringify(c.densityRequest.blocks[position]) !== JSON.stringify(block) ||
        JSON.stringify(c.blockMeasurementRecords[position]) !== JSON.stringify(record)
      ) {
        state.incorrect = true;
        return;
      }
      position++;
    }
    combination++;
  }
  branch(0, 0, 0, []);
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        law.certificate.modelDigest,
        close.certificate.graphDigest,
        r.checkRows,
        r.decoder,
        r.propagatedLocationEnvelopes,
        r.retainedRepresentativeClosenessCap,
      ]),
    )
    .digest('hex');
  if (
    state.incorrect ||
    position === 0 ||
    combination !== combinations ||
    c.blocks !== position ||
    c.densityRequest.blocks.length !== position ||
    c.blockMeasurementRecords.length !== position ||
    c.retainedIdealSyndromes !== ideal.length ||
    c.locationChoiceCombinations !== combinations ||
    c.trials !== trials ||
    c.discardedOutsideRetainedSet !== discarded ||
    c.modelDigest !== digest ||
    c.lawModelDigest !== law.certificate.modelDigest ||
    c.densityRequest.vertices !== n ||
    JSON.stringify(c.densityRequest.edges) !== JSON.stringify(r.dataGraph.edges) ||
    JSON.stringify(c.densityRequest.locations) !== JSON.stringify(r.propagatedLocationEnvelopes) ||
    c.densityRequest.minimumLargeComponentSize !== r.minimumLargeComponentSize ||
    JSON.stringify(c.densityRequest.requiredDensity) !== JSON.stringify(r.requiredDensity) ||
    c.densityRequest.maxFamilyWork !== r.maxFamilyWork ||
    JSON.stringify([
      c.completeWithinDeclaredDiagonalModel,
      c.hiddenIdentityFaultsModeled,
      c.coherentOffDiagonalBlocksEstablished,
      c.familyThresholdClaimAllowed,
    ]) !== JSON.stringify([true, false, false, false])
  )
    return mismatch('original complete diagonal population, density context or scope differs');
  return {
    status: 'verified-complete-declared-diagonal-population' as const,
    scope,
    certificate: {
      modelDigest: digest,
      blocks: position,
      locationChoiceCombinations: combinations,
      trials,
      representativeTransitions,
      fullCoherentCircuitBlockCoverageEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
