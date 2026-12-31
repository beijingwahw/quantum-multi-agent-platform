import { createHash } from 'node:crypto';
import {
  exactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
/** Exact finite block-round / factory-event risk envelope for a declared
 * logical schedule. Marginal event probabilities alone allow arbitrary
 * dependence; an independent location product is an explicitly different
 * model, never inferred from reduced wall-clock rounds. These are bounds on
 * the union of declared location fault events, not on decoded logical
 * failure if the protocol can correct or cancel those faults. */
export interface FtRiskLocationGroup {
  readonly id: string;
  readonly blocks: number;
  readonly rounds: number;
  readonly failureNumerator: number;
  readonly failureDenominator: number;
}
export interface FtLocationRiskRequest {
  readonly contextId: string;
  readonly groups: readonly FtRiskLocationGroup[];
  readonly targetNumerator: number;
  readonly targetDenominator: number;
  readonly independentLocations: boolean;
  readonly maxRationalBits: number;
  readonly maxPowerBits: number;
}
const zero = { p: 0n, q: 1n },
  one = { p: 1n, q: 1n };
const compare = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
const decision = (lower: ExactProbability, upper: ExactProbability, target: ExactProbability) =>
  compare(upper, target) <= 0
    ? ('guaranteed-under-declared-model' as const)
    : compare(lower, target) > 0
      ? ('excluded-under-declared-model' as const)
      : ('undetermined' as const);
const isArray = (v: unknown): boolean => Array.isArray(v);
export function evaluateFtLocationRisk(r: FtLocationRiskRequest) {
  const {
    contextId,
    groups,
    targetNumerator,
    targetDenominator,
    independentLocations,
    maxRationalBits,
    maxPowerBits,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(groups) ||
    groups.length < 1 ||
    groups.length > 4096 ||
    !Number.isSafeInteger(targetNumerator) ||
    !Number.isSafeInteger(targetDenominator) ||
    typeof independentLocations !== 'boolean' ||
    !Number.isSafeInteger(maxRationalBits) ||
    maxRationalBits < 1 ||
    maxRationalBits > 16384 ||
    !Number.isSafeInteger(maxPowerBits) ||
    maxPowerBits < 1 ||
    maxPowerBits > 1_000_000
  )
    throw new RangeError('Invalid bounded FT risk envelope');
  const target = exactProbability(
    BigInt(targetNumerator),
    BigInt(targetDenominator),
    maxRationalBits,
  );
  const ids = new Set<string>();
  let upper: ExactProbability = zero,
    lower: ExactProbability = zero,
    count = 0n;
  let independentSurvival: ExactProbability | null = independentLocations ? one : null;
  let independentStatus: 'evaluated' | 'budget-exceeded' | 'not-assumed' = independentLocations
    ? 'evaluated'
    : 'not-assumed';
  const exposures = [];
  for (const g of groups) {
    if (
      typeof g.id !== 'string' ||
      !g.id.trim() ||
      ids.has(g.id) ||
      !Number.isSafeInteger(g.blocks) ||
      g.blocks < 0 ||
      !Number.isSafeInteger(g.rounds) ||
      g.rounds < 0 ||
      !Number.isSafeInteger(g.failureNumerator) ||
      !Number.isSafeInteger(g.failureDenominator)
    )
      throw new RangeError('Invalid or duplicate FT risk location group');
    ids.add(g.id);
    const n = BigInt(g.blocks) * BigInt(g.rounds),
      p = exactProbability(
        BigInt(g.failureNumerator),
        BigInt(g.failureDenominator),
        maxRationalBits,
      );
    count += n;
    exposures.push({
      id: g.id,
      blocks: g.blocks,
      rounds: g.rounds,
      locations: n.toString(),
      marginal: serializeExactProbability(p),
    });
    if (n === 0n || p.p === 0n) continue;
    if (compare(p, lower) > 0n) lower = p;
    const numer = upper.p * p.q + n * p.p * upper.q,
      denom = upper.q * p.q;
    upper = numer >= denom ? one : exactProbability(numer, denom, maxRationalBits);
    if (independentLocations && p.p === p.q) {
      independentSurvival = zero;
      independentStatus = 'evaluated';
      continue;
    }
    if (independentSurvival !== null && independentSurvival.p !== 0n) {
      const bits =
        n * BigInt(p.q.toString(2).length) + BigInt(independentSurvival.q.toString(2).length);
      if (bits > BigInt(maxPowerBits) || bits > BigInt(maxRationalBits)) {
        independentStatus = 'budget-exceeded';
        independentSurvival = null;
        continue;
      }
      independentSurvival = exactProbability(
        independentSurvival.p * (p.q - p.p) ** n,
        independentSurvival.q * p.q ** n,
        maxRationalBits,
      );
    }
  }
  const independentFailure =
    independentSurvival === null
      ? null
      : exactProbability(
          independentSurvival.q - independentSurvival.p,
          independentSurvival.q,
          maxRationalBits,
        );
  const contextDigest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        serializeExactProbability(target),
        independentLocations,
        [...exposures].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      ]),
    )
    .digest('hex');
  return {
    contextId,
    contextDigest,
    locationCount: count.toString(),
    exposures,
    target: serializeExactProbability(target),
    arbitraryDependence: {
      lower: serializeExactProbability(lower),
      upper: serializeExactProbability(upper),
      decision: decision(lower, upper, target),
    },
    independentLocations: {
      status: independentStatus,
      exactFailure:
        independentFailure === null ? null : serializeExactProbability(independentFailure),
      decision:
        independentFailure === null
          ? null
          : decision(independentFailure, independentFailure, target),
    },
    event: 'at-least-one-declared-location-fault' as const,
    decodedLogicalFailureInferred: false as const,
    scope: 'declared-exact-per-location-marginals' as const,
  };
}
