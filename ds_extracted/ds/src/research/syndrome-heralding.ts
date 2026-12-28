/**
 * Fixed-cutoff HEG planning for sequential independent trial layers.
 * Implements the G/H/I primitives and convolution for the odd-weight and
 * even-weight sequential-v1 models in Luthra et al., arXiv:2612.35472,
 * Appendix C. It does not implement their main sequential-v2 or adaptive
 * policies, model memory decoherence, or estimate logical decoding errors.
 */
import { validateSyndromePartition } from './syndrome-partition.js';
import type { SyndromeCheck, SyndromeGroup } from './syndrome-partition.js';

const MAX_SLOTS = 100_000;

function count(name: string, value: number, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be a safe integer >= ${min}`);
  }
}

function slots(name: string, value: number): void {
  count(name, value);
  if (value > MAX_SLOTS) throw new RangeError(`${name} exceeds bounded model cap ${MAX_SLOTS}`);
}

function probability(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${name} must be in [0, 1]`);
  }
}

function targetProbability(value: number): void {
  probability('targetSuccess', value);
  if (value === 0) throw new RangeError('targetSuccess must be positive');
}

function boundedProbability(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function allBy(m: number, t: number, logFailure: number): number {
  if (m === 0) return 1;
  if (t === 0) return 0;
  return Math.pow(-Math.expm1(t * logFailure), m);
}

function allButOneBy(m: number, t: number, logFailure: number): number {
  if (m <= 1) return 1;
  if (t === 0) return 0;
  const failure = Math.exp(t * logFailure);
  return boundedProbability(allBy(m, t, logFailure) + m * failure * allBy(m - 1, t, logFailure));
}

/** Probability of preparing the entangled resource by the given trial slots.
 * Each layer assumes simultaneous independent trials on disjoint links,
 * retaining successes; the even-weight v1 model uses ring connectivity.
 * The local fusion/measurement buffer is not included here.
 */
export function sequentialHeraldingCdf(
  weight: number,
  trialSuccessProbability: number,
  trialSlots: number,
): number {
  count('weight', weight, 1);
  probability('trialSuccessProbability', trialSuccessProbability);
  slots('trialSlots', trialSlots);
  if (weight === 1) return 1;
  if (trialSlots === 0 || trialSuccessProbability === 0) return 0;
  if (trialSuccessProbability === 1) return trialSlots >= (weight === 2 ? 1 : 2) ? 1 : 0;

  const logFailure = Math.log1p(-trialSuccessProbability);
  const stochasticCeiling = 1 - Number.EPSILON / 2;
  if (weight === 2) return Math.min(stochasticCeiling, allBy(1, trialSlots, logFailure));
  const m = Math.floor(weight / 2);
  let sum = 0;
  let compensation = 0;
  let previous = 0;
  // Eq. 11: PMF of completing layer 1 at t times layer-2 CDF by k-t.
  for (let t = 1; t < trialSlots; t++) {
    const current = allBy(m, t, logFailure);
    const layerOnePmf = Math.max(0, current - previous);
    previous = current;
    const remaining = trialSlots - t;
    const second =
      weight % 2 === 0 ? allButOneBy(m, remaining, logFailure) : allBy(m, remaining, logFailure);
    // Compensated accumulation avoids unnecessary summation loss.
    const corrected = layerOnePmf * second - compensation;
    const updated = sum + corrected;
    compensation = updated - sum - corrected;
    sum = updated;
  }
  return Math.min(stochasticCeiling, boundedProbability(sum));
}

export interface SequentialHeraldingRequest {
  readonly weight: number;
  readonly trialSuccessProbability: number;
  readonly bufferSlots: number;
  readonly maxTotalSlots: number;
  readonly targetSuccess: number;
}

export interface SequentialHeraldingDecision {
  readonly eligible: boolean;
  readonly trialSlots: number | null;
  readonly totalSlots: number | null;
  readonly modeledSuccessAtCutoff: number;
  readonly reason: 'target-met' | 'buffer-budget' | 'target-unreachable';
}

/** Find the minimum modeled integer cutoff with room for one measurement
 * buffer. Finite stochastic trials cannot certify probability exactly one. */
export function planSequentialHeralding(
  request: SequentialHeraldingRequest,
): SequentialHeraldingDecision {
  count('weight', request.weight, 1);
  probability('trialSuccessProbability', request.trialSuccessProbability);
  count('bufferSlots', request.bufferSlots);
  slots('maxTotalSlots', request.maxTotalSlots);
  targetProbability(request.targetSuccess);
  if (request.bufferSlots > request.maxTotalSlots) {
    return {
      eligible: false,
      trialSlots: null,
      totalSlots: null,
      modeledSuccessAtCutoff: 0,
      reason: 'buffer-budget',
    };
  }
  const available = request.maxTotalSlots - request.bufferSlots;
  const cdf = (k: number) =>
    sequentialHeraldingCdf(request.weight, request.trialSuccessProbability, k);
  const atMax = cdf(available);
  const targetCertainImpossible =
    request.targetSuccess === 1 && request.weight > 1 && request.trialSuccessProbability < 1;
  if (targetCertainImpossible || atMax < request.targetSuccess) {
    return {
      eligible: false,
      trialSlots: null,
      totalSlots: null,
      modeledSuccessAtCutoff: atMax,
      reason: 'target-unreachable',
    };
  }
  let low = 0;
  let high = available;
  while (low < high) {
    const mid = low + Math.floor((high - low) / 2);
    if (cdf(mid) >= request.targetSuccess) high = mid;
    else low = mid + 1;
  }
  return {
    eligible: true,
    trialSlots: low,
    totalSlots: low + request.bufferSlots,
    modeledSuccessAtCutoff: cdf(low),
    reason: 'target-met',
  };
}

export interface SyndromeHeraldingProfile {
  readonly checkId: string;
  readonly trialSuccessProbability: number;
  readonly bufferSlots: number;
}

export interface SyndromeHeraldingRound {
  readonly eligible: boolean;
  readonly reasons: readonly string[];
  readonly totalSlots: number | null;
  readonly groups: ReadonlyArray<{
    readonly phase: SyndromeGroup['phase'];
    readonly totalSlots: number;
    readonly checks: ReadonlyArray<{ readonly checkId: string; readonly modeledSuccess: number }>;
  }>;
  /** Floating-point model union bound on all check acquisitions only, under
   * declared marginal trial assumptions. Not a certified numerical interval
   * or the probability of successful logical QEC. */
  readonly modeledAllChecksLowerBound: number | null;
}

/** Use a verified static partition to bound a one-measurement-per-check
 * sequential round. Disjoint checks in one group run together; X/Z groups
 * run serially. Even weights assume a ring per check; no hardware discovery. */
export function planSyndromeHeraldingRound(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  groups: readonly SyndromeGroup[],
  profiles: readonly SyndromeHeraldingProfile[],
  targetPerCheckSuccess: number,
  maxRoundSlots: number,
): SyndromeHeraldingRound {
  targetProbability(targetPerCheckSuccess);
  slots('maxRoundSlots', maxRoundSlots);
  const certificate = validateSyndromePartition(moduleCount, checks, groups);
  if (!certificate.valid)
    throw new Error(`invalid syndrome partition: ${certificate.reasons.join(', ')}`);
  const byId = new Map(checks.map((c) => [c.id, c]));
  const profileById = new Map<string, SyndromeHeraldingProfile>();
  for (const profile of profiles) {
    if (!byId.has(profile.checkId) || profileById.has(profile.checkId)) {
      throw new Error('unknown or duplicate heralding profile');
    }
    probability('trialSuccessProbability', profile.trialSuccessProbability);
    count('bufferSlots', profile.bufferSlots);
    profileById.set(profile.checkId, profile);
  }
  if (profileById.size !== byId.size) throw new Error('missing heralding profile');
  const reasons: string[] = [];
  const planned: Array<SyndromeHeraldingRound['groups'][number]> = [];
  let totalSlots = 0;
  let failureSum = 0;
  for (const group of groups) {
    let groupSlots = 0;
    let hasFailed = false;
    for (const id of group.checkIds) {
      const c = byId.get(id)!;
      const profile = profileById.get(id)!;
      const decision = planSequentialHeralding({
        weight: c.modules.length,
        trialSuccessProbability: profile.trialSuccessProbability,
        bufferSlots: profile.bufferSlots,
        maxTotalSlots: maxRoundSlots,
        targetSuccess: targetPerCheckSuccess,
      });
      if (decision.totalSlots === null) {
        reasons.push(`${id}:${decision.reason}`);
        hasFailed = true;
      } else {
        groupSlots = Math.max(groupSlots, decision.totalSlots);
      }
    }
    if (hasFailed) continue;
    const modeled = group.checkIds.map((id) => {
      const c = byId.get(id)!;
      const profile = profileById.get(id)!;
      const modeledSuccess = sequentialHeraldingCdf(
        c.modules.length,
        profile.trialSuccessProbability,
        groupSlots - profile.bufferSlots,
      );
      failureSum += 1 - modeledSuccess;
      return { checkId: id, modeledSuccess };
    });
    planned.push({ phase: group.phase, totalSlots: groupSlots, checks: modeled });
    totalSlots += groupSlots;
    count('totalRoundSlots', totalSlots);
  }
  if (reasons.length > 0) {
    return {
      eligible: false,
      reasons,
      totalSlots: null,
      groups: planned,
      modeledAllChecksLowerBound: null,
    };
  }
  if (totalSlots > maxRoundSlots) reasons.push('round-slot-budget');
  return {
    eligible: reasons.length === 0,
    reasons,
    totalSlots,
    groups: planned,
    modeledAllChecksLowerBound: boundedProbability(1 - failureSum),
  };
}
