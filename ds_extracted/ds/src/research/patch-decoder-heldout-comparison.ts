import { createHash } from 'node:crypto';
import {
  evaluatePatchNoiseDecoderTransfer,
  type PatchNoiseDecoderTransferRequest,
} from './patch-noise-decoder-transfer.js';
export interface PatchDecoderHeldOutRequest {
  readonly decoder: PatchNoiseDecoderTransferRequest;
  readonly transferDigest: string;
  readonly executionId: string;
  readonly seriesId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  /** Complete joint labels in the declared detector and logical order, null logical indicates invalid readout. */
  readonly outcomes: ReadonlyArray<{
    readonly syndromeWord: string;
    readonly logicalWord: string | null;
    readonly count: number;
  }>;
  readonly confidence: number;
  readonly maxExactDiscordant: number;
}
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const frac = (a: bigint, b: bigint) => {
  const g = gcd(a, b);
  return { numerator: (a / g).toString(), denominator: (b / g).toString() };
};
function decode(word: string, n: number) {
  if (typeof word !== 'string' || word.length !== n || !/^[01]+$/.test(word))
    throw new RangeError('Invalid joint held-out word');
  let x = 0;
  for (let i = 0; i < n; i++) if (word[i] === '1') x |= 1 << i;
  return x;
}
/** Same raw held-out joint outcomes, deterministic fixed decoder predictions.
 * Abstentions and invalid logical readouts count as failures in both arms;
 * exact McNemar evidence conditions on discordant independent paired shots. */
export function comparePatchDecoderHeldOut(input: PatchDecoderHeldOutRequest) {
  const r = structuredClone(input),
    model = evaluatePatchNoiseDecoderTransfer(r.decoder),
    base = model.baselineDecoder;
  if (
    base === null ||
    r.transferDigest !== model.contextDigest ||
    typeof r.executionId !== 'string' ||
    !r.executionId.trim() ||
    typeof r.seriesId !== 'string' ||
    !r.seriesId.trim() ||
    r.seriesId === r.decoder.fit.training.seriesId ||
    r.seriesId === r.decoder.fit.heldOut?.seriesId ||
    r.evidenceOrigin !== r.decoder.fit.evidenceOrigin ||
    !isArray(r.outcomes) ||
    r.outcomes.length < 1 ||
    r.outcomes.length > 100000 ||
    !Number.isFinite(r.confidence) ||
    r.confidence <= 0 ||
    r.confidence >= 1 ||
    !pos(r.maxExactDiscordant) ||
    r.maxExactDiscordant > 100000
  )
    throw new RangeError('Invalid matched held-out decoder evidence');
  const fitted = new Map(model.fittedDecoder.decisions.map((x) => [x.syndrome, x.logical])),
    baseline = new Map(base.decisions.map((x) => [x.syndrome, x.logical]));
  const seen = new Set<string>();
  let total = 0,
    invalid = 0,
    both = 0,
    neither = 0,
    fittedOnly = 0,
    baselineOnly = 0,
    fittedAbstentions = 0,
    baselineAbstentions = 0;
  for (const row of r.outcomes) {
    if (!pos(row.count) || !Number.isSafeInteger(total + row.count))
      throw new RangeError('Invalid paired held-out count');
    const s = decode(row.syndromeWord, model.detectorOrder.length),
      truth = row.logicalWord === null ? null : decode(row.logicalWord, model.logicalOrder.length),
      key = JSON.stringify([s, truth]);
    if (seen.has(key)) throw new RangeError('Duplicate paired held-out outcome');
    seen.add(key);
    total += row.count;
    const a = fitted.get(s) ?? null,
      b = baseline.get(s) ?? null;
    if (a === null) fittedAbstentions += row.count;
    if (b === null) baselineAbstentions += row.count;
    if (truth === null) invalid += row.count;
    const okA = truth !== null && a === truth,
      okB = truth !== null && b === truth;
    if (okA && okB) both += row.count;
    else if (okA) fittedOnly += row.count;
    else if (okB) baselineOnly += row.count;
    else neither += row.count;
  }
  if (both + neither + fittedOnly + baselineOnly !== total)
    throw new Error('Paired held-out population conservation failed');
  const discordant = fittedOnly + baselineOnly,
    net = (fittedOnly - baselineOnly) / total;
  let exactP: { numerator: string; denominator: string } | null = null;
  if (discordant <= r.maxExactDiscordant) {
    const den = 1n << BigInt(discordant),
      k = Math.min(fittedOnly, baselineOnly);
    let choose = 1n,
      sum = 1n;
    for (let i = 1; i <= k; i++) {
      choose = (choose * BigInt(discordant - i + 1)) / BigInt(i);
      sum += choose;
    }
    const p = 2n * sum;
    exactP = frac(p > den ? den : p, den);
  }
  const alpha = 1 - r.confidence,
    radius = Math.sqrt((2 * Math.log(2 / alpha)) / total),
    pad = 8 * Number.EPSILON;
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          transfer: model.contextDigest,
          executionId: r.executionId,
          seriesId: r.seriesId,
          outcomes: r.outcomes,
          confidence: r.confidence,
        }),
      )
      .digest('hex'),
    totalShots: total,
    invalidLogicalReadouts: invalid,
    fittedAbstentions,
    baselineAbstentions,
    bothCorrect: both,
    neitherCorrect: neither,
    fittedOnlyCorrect: fittedOnly,
    baselineOnlyCorrect: baselineOnly,
    fittedSuccess: (both + fittedOnly) / total,
    baselineSuccess: (both + baselineOnly) / total,
    pairedSuccessDifference: net,
    simultaneousDeclaredIidDifferenceInterval: {
      lower: Math.max(-1, net - radius - pad),
      upper: Math.min(1, net + radius + pad),
      confidence: r.confidence,
    },
    exactMcNemarP: exactP,
    mcnemarStatus:
      exactP === null
        ? ('discordant-budget-exceeded' as const)
        : ('exact-conditional-binomial' as const),
    scope: 'declared-matched-held-out-paired-logical-predictions' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
