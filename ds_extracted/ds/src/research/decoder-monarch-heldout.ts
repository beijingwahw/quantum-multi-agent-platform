import { createHash } from 'node:crypto';
import {
  evaluateDecoderMonarchInteger,
  type DecoderMonarchIntegerRequest,
} from './decoder-monarch-integer.js';
import { evaluatePairedDecoderBinaryInference } from './paired-decoder-binary-inference.js';
type Model = Omit<DecoderMonarchIntegerRequest, 'contextId' | 'input' | 'maxWork'>;
interface FrozenModel {
  readonly id: string;
  readonly trainingSeriesIds: readonly string[];
  readonly trainingEndEpochMs: number;
  readonly frozenEpochMs: number;
  readonly model: Model;
  readonly logicalZeroChannel: number;
  readonly logicalOneChannel: number;
}
export interface DecoderMonarchHeldoutRequest {
  readonly contextId: string;
  readonly seriesId: string;
  readonly heldoutStartEpochMs: number;
  readonly evidenceOrigin: 'synthetic' | 'simulated' | 'measured';
  readonly assumption: 'declared-iid-matched-heldout';
  readonly candidate: FrozenModel;
  readonly baseline: FrozenModel;
  readonly outcomes: ReadonlyArray<{
    readonly features: readonly number[];
    readonly truth: 0 | 1 | null;
    readonly count: number;
  }>;
  readonly confidence: number;
  readonly maxExactDiscordant: number;
  readonly maxWork: number;
}
const id = (x: string) => typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const arr = (v: unknown): boolean => Array.isArray(v);
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
/** Replay two frozen integer Monarch models on the same complete heldout
 * syndrome feature population. Logit ties abstain; invalid raw labels and
 * abstentions remain failures. No model training or hardware inference. */
export function compareDecoderMonarchHeldout(input: DecoderMonarchHeldoutRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption;
  if (
    !id(r.contextId) ||
    !id(r.seriesId) ||
    !nonneg(r.heldoutStartEpochMs) ||
    !['synthetic', 'simulated', 'measured'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-matched-heldout' ||
    !arr(r.outcomes) ||
    r.outcomes.length < 1 ||
    r.outcomes.length > 100000 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    r.candidate.id === r.baseline.id
  )
    throw new RangeError('Invalid matched Monarch heldout evidence');
  for (const arm of [r.candidate, r.baseline]) {
    if (
      !id(arm.id) ||
      !arr(arm.trainingSeriesIds) ||
      arm.trainingSeriesIds.length < 1 ||
      !arm.trainingSeriesIds.every(id) ||
      new Set(arm.trainingSeriesIds).size !== arm.trainingSeriesIds.length ||
      arm.trainingSeriesIds.includes(r.seriesId) ||
      !nonneg(arm.trainingEndEpochMs) ||
      !nonneg(arm.frozenEpochMs) ||
      arm.trainingEndEpochMs > arm.frozenEpochMs ||
      arm.frozenEpochMs >= r.heldoutStartEpochMs ||
      !nonneg(arm.logicalZeroChannel) ||
      !nonneg(arm.logicalOneChannel) ||
      arm.logicalZeroChannel === arm.logicalOneChannel
    )
      throw new RangeError('Invalid frozen Monarch model chronology or output labels');
  }
  type Bit = 0 | 1 | null;
  type Pair = { candidate: Bit; baseline: Bit };
  const memo = new Map<string, Pair>(),
    seen = new Set<string>();
  let work = 0,
    total = 0,
    both = 0,
    neither = 0,
    candidateOnly = 0,
    baselineOnly = 0,
    invalid = 0,
    candidateAbstain = 0,
    baselineAbstain = 0;
  const replay = [];
  function predict(arm: FrozenModel, features: readonly number[]): Bit {
    if (work >= r.maxWork) throw new RangeError('Matched Monarch inference work exhausted');
    const a = evaluateDecoderMonarchInteger({
      ...arm.model,
      contextId: r.contextId + ':' + arm.id,
      input: features,
      maxWork: r.maxWork - work,
    });
    work += a.work;
    const z = a.output[arm.logicalZeroChannel],
      o = a.output[arm.logicalOneChannel];
    if (z === undefined || o === undefined)
      throw new RangeError('Monarch logical output channel is out of range');
    return z === o ? null : z > o ? 0 : 1;
  }
  for (const row of r.outcomes) {
    const truth: unknown = row.truth;
    if (
      !arr(row.features) ||
      row.features.length < 2 ||
      row.features.length > 256 ||
      !row.features.every((x) => Number.isSafeInteger(x) && x >= -128 && x <= 127) ||
      (truth !== 0 && truth !== 1 && truth !== null) ||
      !pos(row.count) ||
      !Number.isSafeInteger(total + row.count)
    )
      throw new RangeError('Invalid heldout Monarch outcome');
    const feature = JSON.stringify(row.features),
      key = JSON.stringify([row.features, row.truth]);
    if (seen.has(key)) throw new RangeError('Duplicate heldout Monarch outcome');
    seen.add(key);
    total += row.count;
    let p = memo.get(feature);
    if (p === undefined) {
      p = {
        candidate: predict(r.candidate, row.features),
        baseline: predict(r.baseline, row.features),
      };
      memo.set(feature, p);
    }
    if (row.truth === null) invalid += row.count;
    if (p.candidate === null) candidateAbstain += row.count;
    if (p.baseline === null) baselineAbstain += row.count;
    const c = row.truth !== null && row.truth === p.candidate,
      b = row.truth !== null && row.truth === p.baseline;
    if (c && b) both += row.count;
    else if (c) candidateOnly += row.count;
    else if (b) baselineOnly += row.count;
    else neither += row.count;
    replay.push({ featuresDigest: hash(row.features), truth: row.truth, count: row.count, ...p });
  }
  if (both + neither + candidateOnly + baselineOnly !== total)
    throw new Error('Monarch matched population conservation failed');
  const statistics = evaluatePairedDecoderBinaryInference({
    bothCorrect: both,
    neitherCorrect: neither,
    candidateOnlyCorrect: candidateOnly,
    baselineOnlyCorrect: baselineOnly,
    confidence: r.confidence,
    maxExactDiscordant: r.maxExactDiscordant,
  });
  return {
    contextDigest: hash(r),
    candidateModelDigest: hash(r.candidate),
    baselineModelDigest: hash(r.baseline),
    seriesId: r.seriesId,
    bothCorrect: both,
    neitherCorrect: neither,
    candidateOnlyCorrect: candidateOnly,
    baselineOnlyCorrect: baselineOnly,
    invalidLogicalReadouts: invalid,
    candidateAbstentions: candidateAbstain,
    baselineAbstentions: baselineAbstain,
    statistics,
    replay,
    uniqueFeatureVectors: memo.size,
    work,
    scope: 'matched-complete-frozen-integer-monarch-logical-predictions' as const,
    hardwareLatencyOrAdvantageProved: false as const,
  };
}
