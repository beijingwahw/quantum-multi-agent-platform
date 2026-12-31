/** Integer-cycle idle budget for a Clifford measurement basis change and its inverse. */
export interface MagicCanonicalizationRequest {
  readonly factoryPeriodCycles: number;
  readonly baselineMeasurementCycles: number;
  readonly candidateMeasurementCycles: number;
  readonly cliffordLayerCycles: number;
  /** Depth of the applied Clifford; its inverse consumes the same depth. */
  readonly cliffordDepth: number;
  /** At the final batch, an unused trailing factory interval is not baseline elapsed time. */
  readonly finalBatch: boolean;
}
export interface MagicCanonicalizationReport {
  readonly baselineSupplyPeriods: number;
  readonly baselineFactoryReservedCycles: number;
  readonly baselineElapsedBudgetCycles: number;
  readonly idleFactoryCycles: number;
  readonly idleElapsedCycles: number;
  readonly symmetricDepthBudget: number;
  readonly candidateBasisChangeCycles: number;
  readonly candidateTotalCycles: number;
  readonly factoryOverrunCycles: number;
  readonly elapsedOverrunCycles: number;
  readonly withinFactoryWindow: boolean;
  readonly noElapsedExtension: boolean;
  readonly quantumAdvantageClaimAllowed: false;
}
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
function positive(n: number, label: string, min = 1): bigint {
  if (!Number.isSafeInteger(n) || n < min)
    throw new RangeError('Invalid ' + label + ' cycle/depth count');
  return BigInt(n);
}
function numeric(n: bigint): number {
  if (n < 0n || n > MAX)
    throw new RangeError('Canonicalization cycle arithmetic exceeds safe integer range');
  return Number(n);
}
function nonnegative(n: bigint) {
  return n > 0n ? n : 0n;
}
/** arXiv:2612.14103v1 Step 6 Eq. 6 motivates using the slack
 * of the last occupied supply period for both C and C†. For an interior
 * batch the next supply boundary reserves the entire last period; for the
 * final batch, that padding is not elapsed runtime unless modeled elsewhere.
 * Candidate tier duration is kept explicit; no hardware speedup claim. */
export function evaluateMagicCanonicalizationBudget(
  q: MagicCanonicalizationRequest,
): MagicCanonicalizationReport {
  const p = positive(q.factoryPeriodCycles, 'factory period'),
    base = positive(q.baselineMeasurementCycles, 'baseline measurement'),
    candidate = positive(q.candidateMeasurementCycles, 'candidate measurement'),
    layer = positive(q.cliffordLayerCycles, 'Clifford layer'),
    depth = positive(q.cliffordDepth, 'Clifford depth', 0);
  if (typeof q.finalBatch !== 'boolean') throw new RangeError('Invalid final-batch declaration');
  const periods = (base + p - 1n) / p,
    reserved = periods * p,
    elapsed = q.finalBatch ? base : reserved,
    idleFactory = reserved - base,
    idleElapsed = elapsed - base,
    basis = 2n * depth * layer,
    total = candidate + basis;
  return {
    baselineSupplyPeriods: numeric(periods),
    baselineFactoryReservedCycles: numeric(reserved),
    baselineElapsedBudgetCycles: numeric(elapsed),
    idleFactoryCycles: numeric(idleFactory),
    idleElapsedCycles: numeric(idleElapsed),
    symmetricDepthBudget: numeric(nonnegative(elapsed - candidate) / (2n * layer)),
    candidateBasisChangeCycles: numeric(basis),
    candidateTotalCycles: numeric(total),
    factoryOverrunCycles: numeric(nonnegative(total - reserved)),
    elapsedOverrunCycles: numeric(nonnegative(total - elapsed)),
    withinFactoryWindow: total <= reserved,
    noElapsedExtension: total <= elapsed,
    quantumAdvantageClaimAllowed: false,
  };
}
