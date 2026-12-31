/** Matched commit/defer branch evaluation (CoD, arXiv:2612.34430v1, Appendix D.3). */
import { createHash } from 'node:crypto';
import {
  composeDetectorModel,
  type ComposedDetectorModelRequest,
} from './composed-detector-model.js';
import { syndromeVerifiedPredecode } from './syndrome-verified-predecode.js';
import { evaluatePairedDecoderBinaryInference } from './paired-decoder-binary-inference.js';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';

interface FrozenPredecodeBank {
  readonly model: ComposedDetectorModelRequest;
  readonly modelDigest: string;
  readonly policyId: string;
  readonly trainingSeriesIds: readonly string[];
  readonly trainingEndEpochMs: number;
  readonly frozenEpochMs: number;
  readonly maxRepairFlips: number;
  readonly maxRepairCandidates: number;
  readonly allowSyndromeOnlyCommit: boolean;
  readonly rows: ReadonlyArray<{
    readonly syndromeWord: string;
    readonly posteriors: readonly number[];
    readonly eligibleRepairIndices: readonly number[];
  }>;
}
export interface PredecodeHeldoutBranchRequest {
  readonly policy: FrozenPredecodeBank;
  readonly expectedPolicyDigest: string;
  readonly baselineId: string;
  readonly guidedBackendId: string;
  readonly heldoutSeriesId: string;
  readonly heldoutStartEpochMs: number;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly assumption: 'declared-iid-matched-frozen-routing';
  readonly expectedShots: number;
  readonly outcomes: ReadonlyArray<{
    readonly syndromeWord: string;
    readonly trueLogicalWord: string | null;
    readonly pureBackendWord: string | null;
    /** Null for a skipped guided call or an attempted call which abstained. */
    readonly guidedBackendWord: string | null;
    readonly count: number;
  }>;
  readonly confidence: number;
  readonly maxExactDiscordant: number;
}
interface PredecodeBranchCounts {
  bothCorrect: number;
  neitherCorrect: number;
  candidateOnlyCorrect: number;
  baselineOnlyCorrect: number;
  invalid: number;
  shots: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const integer = (x: number, lo: number, hi = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(x) && x >= lo && x <= hi;
const word = (s: string, n: number) => typeof s === 'string' && s.length === n && !/[^01]/.test(s);
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');

/** Content identity and deterministic replay of a declared finite frozen
 * posterior bank. Timestamps are supplied evidence, not signed timestamps. */
export function freezePredecodeBranchPolicy(input: FrozenPredecodeBank) {
  const p = structuredClone(input),
    model = composeDetectorModel(p.model);
  if (
    p.modelDigest !== model.modelDigest ||
    !id(p.policyId) ||
    !integer(p.trainingEndEpochMs, 0) ||
    !integer(p.frozenEpochMs, p.trainingEndEpochMs) ||
    p.trainingSeriesIds.length < 1 ||
    p.trainingSeriesIds.length > 1024 ||
    p.trainingSeriesIds.some((s) => !id(s)) ||
    new Set(p.trainingSeriesIds).size !== p.trainingSeriesIds.length ||
    p.rows.length < 1 ||
    p.rows.length > 256 ||
    typeof p.allowSyndromeOnlyCommit !== 'boolean' ||
    !integer(p.maxRepairFlips, 0, 8) ||
    !integer(p.maxRepairCandidates, 1, 100000) ||
    p.rows.length * p.maxRepairCandidates > 1_000_000 ||
    p.rows.length * model.fragmentCount > 1_000_000 ||
    p.rows.length *
      model.mechanisms.length *
      (model.declaredDetectors.length + model.declaredLogicalObservables.length) >
      10_000_000
  )
    throw new RangeError('Invalid bounded frozen predecode policy');
  const dOrder = model.declaredDetectors,
    lOrder = model.declaredLogicalObservables;
  const seen = new Set<string>();
  const rows = [...p.rows]
    .sort((a, b) =>
      a.syndromeWord < b.syndromeWord ? -1 : a.syndromeWord > b.syndromeWord ? 1 : 0,
    )
    .map((r) => {
      if (!word(r.syndromeWord, dOrder.length) || seen.has(r.syndromeWord))
        throw new RangeError('Invalid or duplicate frozen syndrome policy row');
      seen.add(r.syndromeWord);
      const result = syndromeVerifiedPredecode({
        model: p.model,
        expectedModelDigest: model.modelDigest,
        executionId: p.policyId + ':' + r.syndromeWord,
        observedDetectors: dOrder.filter((_, i) => r.syndromeWord[i] === '1'),
        posteriors: r.posteriors,
        eligibleRepairIndices: r.eligibleRepairIndices,
        maxRepairFlips: p.maxRepairFlips,
        maxRepairCandidates: p.maxRepairCandidates,
        allowSyndromeOnlyCommit: p.allowSyndromeOnlyCommit,
      });
      const committed =
        result.status === 'commit-logical-unique-under-model' ||
        result.status === 'commit-syndrome-only-provisional';
      const selected =
        committed && result.candidateLogicalPrediction !== null
          ? new Set(result.candidateLogicalPrediction)
          : null;
      return {
        syndromeWord: r.syndromeWord,
        status: result.status,
        committed,
        committedLogicalWord:
          selected === null ? null : lOrder.map((x) => (selected.has(x) ? '1' : '0')).join(''),
        posteriors: r.posteriors,
        eligibleRepairIndices: [...r.eligibleRepairIndices].sort((a, b) => a - b),
      };
    });
  const policyDigest = digest({
    modelDigest: model.modelDigest,
    policyId: p.policyId,
    trainingSeriesIds: [...p.trainingSeriesIds].sort(),
    trainingEndEpochMs: p.trainingEndEpochMs,
    frozenEpochMs: p.frozenEpochMs,
    maxRepairFlips: p.maxRepairFlips,
    maxRepairCandidates: p.maxRepairCandidates,
    allowSyndromeOnlyCommit: p.allowSyndromeOnlyCommit,
    rows,
  });
  return {
    policyDigest,
    modelDigest: model.modelDigest,
    detectorOrder: dOrder,
    logicalOrder: lOrder,
    rows,
    absentSyndromesDefer: true as const,
  };
}

/** Overall and two conditionally matched branch comparisons on exactly the
 * same raw population. Route is fixed before truth; unavailable predictions
 * and invalid labels remain failures. Bonferroni covers all three intervals.
 * Backend call savings are counts, not measured latency/FLOP savings. */
export function evaluatePredecodeHeldoutBranches(input: PredecodeHeldoutBranchRequest) {
  const r = structuredClone(input),
    policy = freezePredecodeBranchPolicy(r.policy);
  const assumption: unknown = r.assumption;
  if (
    r.expectedPolicyDigest !== policy.policyDigest ||
    !id(r.baselineId) ||
    !id(r.guidedBackendId) ||
    !id(r.heldoutSeriesId) ||
    r.policy.trainingSeriesIds.includes(r.heldoutSeriesId) ||
    !integer(r.heldoutStartEpochMs, 0) ||
    r.heldoutStartEpochMs <= r.policy.frozenEpochMs ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-matched-frozen-routing' ||
    !integer(r.expectedShots, 1) ||
    r.outcomes.length < 1 ||
    r.outcomes.length > 100000 ||
    !Number.isFinite(r.confidence) ||
    r.confidence <= 0 ||
    r.confidence >= 1 ||
    !integer(r.maxExactDiscordant, 1, 100000)
  )
    throw new RangeError('Invalid matched predecode heldout context');
  // Each interval uses confidence >= 1-(1-confidence)/3. Upward
  // binary64 rounding is essential when forming the joint confidence.
  const scale = 1n << 1074n,
    wanted = 2n * scale + exactBinary64Units(r.confidence);
  let marginal = roundExactBinary64Units(wanted, 3n)!;
  if (exactBinary64Units(marginal) * 3n < wanted) {
    const v = new DataView(new ArrayBuffer(8));
    v.setFloat64(0, marginal);
    v.setBigUint64(0, v.getBigUint64(0) + 1n);
    marginal = v.getFloat64(0);
  }
  if (marginal >= 1) throw new RangeError('Joint branch confidence not representable');
  const routes = new Map(policy.rows.map((x) => [x.syndromeWord, x]));
  const blank = (): PredecodeBranchCounts => ({
    bothCorrect: 0,
    neitherCorrect: 0,
    candidateOnlyCorrect: 0,
    baselineOnlyCorrect: 0,
    invalid: 0,
    shots: 0,
  });
  const committed = blank(),
    deferred = blank(),
    overall = blank();
  const seen = new Set<string>();
  const optionalWord = (s: string | null) => s === null || word(s, policy.logicalOrder.length);
  const accumulate = (
    a: PredecodeBranchCounts,
    n: number,
    truth: string | null,
    candidate: string | null,
    baseline: string | null,
  ) => {
    a.shots += n;
    if (truth === null) a.invalid += n;
    const c = truth !== null && candidate === truth,
      b = truth !== null && baseline === truth;
    if (c && b) a.bothCorrect += n;
    else if (c) a.candidateOnlyCorrect += n;
    else if (b) a.baselineOnlyCorrect += n;
    else a.neitherCorrect += n;
  };
  for (const x of r.outcomes) {
    if (
      !word(x.syndromeWord, policy.detectorOrder.length) ||
      !optionalWord(x.trueLogicalWord) ||
      !optionalWord(x.pureBackendWord) ||
      !optionalWord(x.guidedBackendWord) ||
      !integer(x.count, 1) ||
      !Number.isSafeInteger(overall.shots + x.count)
    )
      throw new RangeError('Invalid paired predecoder observation');
    const key = JSON.stringify([
      x.syndromeWord,
      x.trueLogicalWord,
      x.pureBackendWord,
      x.guidedBackendWord,
    ]);
    if (seen.has(key)) throw new RangeError('Duplicate paired predecoder outcome');
    seen.add(key);
    const route = routes.get(x.syndromeWord),
      commit = route?.committed === true;
    if (commit && x.guidedBackendWord !== null)
      throw new RangeError('Committed shot must not contain guided backend output');
    const candidate = commit ? route.committedLogicalWord : x.guidedBackendWord;
    accumulate(overall, x.count, x.trueLogicalWord, candidate, x.pureBackendWord);
    accumulate(
      commit ? committed : deferred,
      x.count,
      x.trueLogicalWord,
      candidate,
      x.pureBackendWord,
    );
  }
  if (overall.shots !== r.expectedShots || committed.shots + deferred.shots !== overall.shots)
    throw new RangeError('Incomplete matched predecode population');
  const stats = (a: PredecodeBranchCounts) => ({
    counts: a,
    statistics:
      a.shots === 0
        ? null
        : evaluatePairedDecoderBinaryInference({
            bothCorrect: a.bothCorrect,
            neitherCorrect: a.neitherCorrect,
            candidateOnlyCorrect: a.candidateOnlyCorrect,
            baselineOnlyCorrect: a.baselineOnlyCorrect,
            confidence: marginal,
            maxExactDiscordant: r.maxExactDiscordant,
          }),
  });
  return {
    policyDigest: policy.policyDigest,
    modelDigest: policy.modelDigest,
    cohortDigest: digest({
      policy: policy.policyDigest,
      baselineId: r.baselineId,
      guidedBackendId: r.guidedBackendId,
      heldoutSeriesId: r.heldoutSeriesId,
      heldoutStartEpochMs: r.heldoutStartEpochMs,
      evidenceOrigin: r.evidenceOrigin,
      assumption: r.assumption,
      expectedShots: r.expectedShots,
      outcomes: r.outcomes,
      confidence: r.confidence,
    }),
    totalShots: overall.shots,
    pureBackendCalls: overall.shots,
    guidedBackendCalls: deferred.shots,
    backendCallsAvoided: committed.shots,
    overall: stats(overall),
    committed: stats(committed),
    deferred: stats(deferred),
    jointDeclaredIidConfidence: r.confidence,
    perIntervalConfidence: marginal,
    simultaneousIntervalCount: 3,
    rawMcNemarPValuesNotMultiplicityAdjusted: true as const,
    measuredLatencyImprovementCertified: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
