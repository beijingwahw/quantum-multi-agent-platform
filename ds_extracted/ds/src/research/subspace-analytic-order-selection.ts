import {
  certifySubspaceSmallAngleObjectiveMass,
  type SubspaceSmallAngleObjectiveMassRequest,
} from './subspace-small-angle-objective-mass.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface SubspaceAnalyticOrderSelectionRequest extends Omit<
  SubspaceSmallAngleObjectiveMassRequest,
  'layerGroups' | 'groupAngleMultipliers'
> {
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly layerGroups: ReadonlyArray<readonly number[]>;
    readonly groupAngleMultipliers?: ReadonlyArray<readonly number[]>;
  }>;
}
/** Select the largest rigorous common-small-angle objective probability
 * lower bound among finite matched group/multiplier populations. Each
 * candidate has its own certified angle; no realized performance claim. */
export function selectSubspaceAnalyticOrder(input: SubspaceAnalyticOrderSelectionRequest) {
  const r = structuredClone(input),
    scope =
      'finite-matched-fiber-order-analytic-objective-probability-lower-bound-selection' as const;
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    r.candidates.reduce((n, c) => n + c.layerGroups.reduce((a, g) => a + g.length, 0), 0) > 8192
  )
    throw new RangeError('Invalid bounded analytic fiber order population');
  const ids = new Set<string>();
  const population = (c: SubspaceAnalyticOrderSelectionRequest['candidates'][number]) => {
    const scales = c.groupAngleMultipliers ?? c.layerGroups.map((g) => g.map(() => 1));
    if (
      scales.length !== c.layerGroups.length ||
      scales.some((row, i) => row.length !== c.layerGroups[i]!.length)
    )
      throw new RangeError('Invalid analytic order multiplier population');
    return JSON.stringify(
      c.layerGroups.map((row, i) =>
        row.map((g, j) => [g, scales[i]![j]!] as const).sort(([a, b], [c, d]) => a - c || b - d),
      ),
    );
  };
  const reference = population(r.candidates[0]!),
    rows = [];
  type Report = NonNullable<
    ReturnType<typeof certifySubspaceSmallAngleObjectiveMass>['certificate']
  >;
  let best: { id: string; report: Report } | undefined, modelDigest: string | undefined;
  for (const c of r.candidates) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      c.id.length > 256 ||
      ids.has(c.id) ||
      population(c) !== reference
    )
      throw new RangeError('Unmatched or duplicate analytic fiber order population');
    ids.add(c.id);
    const e = certifySubspaceSmallAngleObjectiveMass({
      ...r,
      layerGroups: c.layerGroups,
      ...(c.groupAngleMultipliers === undefined
        ? {}
        : { groupAngleMultipliers: c.groupAngleMultipliers }),
    });
    if (e.certificate === null)
      return { status: 'analytic-order-proof-withheld' as const, scope, certificate: null };
    const report = e.certificate;
    if (modelDigest === undefined) modelDigest = report.modelDigest;
    else if (modelDigest !== report.modelDigest)
      throw new Error('Matched analytic order model mismatch');
    rows.push({
      id: c.id,
      commonAngle: report.commonAngle,
      objectiveEventProbabilityLower: report.objectiveEventProbabilityLower,
    });
    const parse = (v: { numerator: string; denominator: string }) =>
      parseExactProbabilityFraction(v.numerator, v.denominator, r.maxProbabilityCertificateBits);
    const current = parse(report.objectiveEventProbabilityLower),
      prior = best === undefined ? null : parse(best.report.objectiveEventProbabilityLower);
    if (prior === null || current.p * prior.q > prior.p * current.q) best = { id: c.id, report };
  }
  if (best === undefined) throw new Error('Completed analytic order population empty');
  return {
    status: 'certified-finite-analytic-order-selection' as const,
    scope,
    certificate: {
      modelDigest,
      rows,
      selected: best,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
