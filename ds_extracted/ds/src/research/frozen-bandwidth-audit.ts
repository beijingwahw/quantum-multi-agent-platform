/** A source-only selection and retrospective target-regret evidence contract. */
import { createHash } from 'node:crypto';
export interface BandwidthSplit {
  readonly digest: string;
  /** Declared group IDs, e.g. equivalent circuit/instance families. */
  readonly groupIds: readonly string[];
}
export interface BandwidthScore {
  readonly modelDigest: string;
  readonly splitDigest: string;
  readonly observedAtMs: number;
  /** A predeclared higher-is-better normalized metric. */
  readonly score: number;
}
export interface FrozenBandwidthModel {
  readonly bandwidth: number;
  readonly modelDigest: string;
  readonly featureTransformDigest: string;
  readonly trainSplitDigest: string;
  readonly modelFrozenAtMs: number;
  readonly sourceValidation: BandwidthScore;
  readonly sourceHoldout: BandwidthScore;
  readonly shiftedTarget: BandwidthScore;
}
export interface FrozenBandwidthAuditRequest {
  readonly contextId: string;
  readonly metricId: string;
  readonly featureTransformDigest: string;
  readonly featureFitScope: 'source-training-only';
  readonly selectionFrozenAtMs: number;
  readonly declaredBandwidthGrid: readonly number[];
  readonly sourceTraining: BandwidthSplit;
  readonly sourceValidation: BandwidthSplit;
  readonly sourceHoldout: BandwidthSplit;
  readonly shiftedTarget: BandwidthSplit;
  /** Prespecified absolute source score tolerance, not a target-tuned threshold. */
  readonly sourceShortlistTolerance: number;
  readonly models: readonly FrozenBandwidthModel[];
}
export interface FrozenBandwidthAuditReport {
  readonly auditDigest: string;
  readonly sourceSelectedBandwidth: number;
  readonly sourceSelectedModelDigest: string;
  readonly sourceValidationBest: number;
  readonly sourceOnlyShortlist: readonly number[];
  readonly sourceHoldoutBestBandwidths: readonly number[];
  readonly targetRetrospectiveBestBandwidths: readonly number[];
  readonly targetScoreRegret: number;
  readonly targetDirection: 'overshoot' | 'undershoot' | 'includes-selected-or-ambiguous';
  readonly targetOptimumIsRetrospective: true;
  readonly deploymentBandwidthSelectedFromTarget: false;
  readonly advantageClaimAllowed: false;
}
function text(v: unknown): void {
  if (typeof v !== 'string' || !v.trim())
    throw new RangeError('Nonempty bandwidth study identity required');
}
function time(v: number): void {
  if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('Invalid bandwidth study timestamp');
}
function score(v: number): void {
  if (!Number.isFinite(v) || v < 0 || v > 1)
    throw new RangeError('Invalid normalized bandwidth score');
}
/** arXiv:2612.41253v1 §3.1 and §5.2: all model/scale choices are made from the
 * source, and performance on target labels is evaluated retrospectively.
 * This contract verifies declared split identities, model/feature pairing,
 * grid completeness and causal freeze order. It does not verify source
 * artifacts physically, fit a classifier or estimate measurement uncertainty. */
export function auditFrozenBandwidthSweep(
  request: FrozenBandwidthAuditRequest,
): FrozenBandwidthAuditReport {
  const {
    contextId,
    metricId,
    featureTransformDigest,
    featureFitScope,
    selectionFrozenAtMs,
    declaredBandwidthGrid,
    sourceTraining,
    sourceValidation,
    sourceHoldout,
    shiftedTarget,
    sourceShortlistTolerance,
    models,
  } = request;
  text(contextId);
  text(metricId);
  text(featureTransformDigest);
  time(selectionFrozenAtMs);
  score(sourceShortlistTolerance);
  const fit: unknown = featureFitScope;
  if (fit !== 'source-training-only')
    throw new RangeError('Frozen features must be source-training-only');
  if (
    declaredBandwidthGrid.length < 2 ||
    declaredBandwidthGrid.length > 128 ||
    models.length !== declaredBandwidthGrid.length
  )
    throw new RangeError('Bandwidth sweep must cover the complete declared grid');
  const grid = new Set<number>();
  for (const c of declaredBandwidthGrid) {
    if (!Number.isFinite(c) || c <= 0 || grid.has(c))
      throw new RangeError('Invalid or duplicate declared bandwidth');
    grid.add(c);
  }
  const splitDigests = new Set<string>(),
    groupIds = new Set<string>();
  for (const split of [sourceTraining, sourceValidation, sourceHoldout, shiftedTarget]) {
    text(split.digest);
    if (
      splitDigests.has(split.digest) ||
      split.groupIds.length < 1 ||
      split.groupIds.length > 100000
    )
      throw new RangeError('Invalid or duplicate bandwidth split');
    splitDigests.add(split.digest);
    for (const id of split.groupIds) {
      text(id);
      if (groupIds.has(id))
        throw new RangeError('Declared group appears in multiple splits or is duplicated');
      groupIds.add(id);
    }
  }
  const modelDigests = new Set<string>(),
    modelGrid = new Set<number>();
  function checkScore(
    s: BandwidthScore,
    m: FrozenBandwidthModel,
    split: BandwidthSplit,
    beforeFreeze: boolean,
  ) {
    text(s.modelDigest);
    text(s.splitDigest);
    time(s.observedAtMs);
    score(s.score);
    if (s.modelDigest !== m.modelDigest || s.splitDigest !== split.digest)
      throw new RangeError('Frozen model or split provenance mismatch');
    if (
      s.observedAtMs < m.modelFrozenAtMs ||
      (beforeFreeze ? s.observedAtMs > selectionFrozenAtMs : s.observedAtMs <= selectionFrozenAtMs)
    )
      throw new RangeError('Bandwidth score violates model/selection freeze order');
  }
  for (const m of models) {
    text(m.modelDigest);
    text(m.featureTransformDigest);
    text(m.trainSplitDigest);
    time(m.modelFrozenAtMs);
    if (!grid.has(m.bandwidth) || modelGrid.has(m.bandwidth) || modelDigests.has(m.modelDigest))
      throw new RangeError('Duplicate or undeclared frozen bandwidth model');
    modelGrid.add(m.bandwidth);
    modelDigests.add(m.modelDigest);
    if (
      m.featureTransformDigest !== featureTransformDigest ||
      m.trainSplitDigest !== sourceTraining.digest ||
      m.modelFrozenAtMs > selectionFrozenAtMs
    )
      throw new RangeError('Frozen model feature/fit provenance mismatch');
    checkScore(m.sourceValidation, m, sourceValidation, true);
    checkScore(m.sourceHoldout, m, sourceHoldout, false);
    checkScore(m.shiftedTarget, m, shiftedTarget, false);
  }
  const ordered = [...models].sort((a, b) => a.bandwidth - b.bandwidth);
  const bestSource = Math.max(...ordered.map((m) => m.sourceValidation.score));
  // This is the only model-selection expression; no target properties take part.
  const selected = ordered.find((m) => m.sourceValidation.score === bestSource)!;
  const bestHoldout = Math.max(...ordered.map((m) => m.sourceHoldout.score));
  const bestTarget = Math.max(...ordered.map((m) => m.shiftedTarget.score));
  const sourceOnlyShortlist = ordered
    .filter(
      (m) => bestSource - m.sourceValidation.score <= sourceShortlistTolerance + 8 * Number.EPSILON,
    )
    .map((m) => m.bandwidth);
  const sourceHoldoutBestBandwidths = ordered
    .filter((m) => m.sourceHoldout.score === bestHoldout)
    .map((m) => m.bandwidth);
  const targetRetrospectiveBestBandwidths = ordered
    .filter((m) => m.shiftedTarget.score === bestTarget)
    .map((m) => m.bandwidth);
  const targetDirection =
    selected.bandwidth > targetRetrospectiveBestBandwidths.at(-1)!
      ? 'overshoot'
      : selected.bandwidth < targetRetrospectiveBestBandwidths[0]!
        ? 'undershoot'
        : 'includes-selected-or-ambiguous';
  const auditDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        metricId,
        featureTransformDigest,
        featureFitScope,
        selectionFrozenAtMs,
        declaredBandwidthGrid,
        sourceTraining,
        sourceValidation,
        sourceHoldout,
        shiftedTarget,
        sourceShortlistTolerance,
        models: ordered,
      }),
    )
    .digest('hex');
  return {
    auditDigest,
    sourceSelectedBandwidth: selected.bandwidth,
    sourceSelectedModelDigest: selected.modelDigest,
    sourceValidationBest: bestSource,
    sourceOnlyShortlist,
    sourceHoldoutBestBandwidths,
    targetRetrospectiveBestBandwidths,
    targetScoreRegret: bestTarget - selected.shiftedTarget.score,
    targetDirection,
    targetOptimumIsRetrospective: true,
    deploymentBandwidthSelectedFromTarget: false,
    advantageClaimAllowed: false,
  };
}
