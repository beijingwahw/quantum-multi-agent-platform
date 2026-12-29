import { exactBinary64Units } from '../utils/exact-binary64.js';
const S = 1000000000n,
  T = 1n << 1074n;
const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const floorSigned = (a: bigint, b: bigint) => (a < 0n ? -ceil(-a, b) : a / b);
const ceilSigned = (a: bigint, b: bigint) => -floorSigned(-a, b);
function sqrtUp(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
function gcd(a: bigint, b: bigint) {
  if (a < 0n) a = -a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function ratio(a: bigint, b: bigint) {
  const g = gcd(a, b);
  return { numerator: (a / g).toString(), denominator: (b / g).toString() };
}
export interface PairedDecoderBinaryInferenceRequest {
  readonly bothCorrect: number;
  readonly neitherCorrect: number;
  readonly candidateOnlyCorrect: number;
  readonly baselineOnlyCorrect: number;
  readonly confidence: number;
  readonly maxExactDiscordant: number;
}
/** Shared exact conditional-binomial paired test and outward integer-grid
 * Hoeffding interval for X in [-1,1] on declared IID matched shots. */
export function evaluatePairedDecoderBinaryInference(r: PairedDecoderBinaryInferenceRequest) {
  if (
    ![r.bothCorrect, r.neitherCorrect, r.candidateOnlyCorrect, r.baselineOnlyCorrect].every(
      valid,
    ) ||
    !Number.isFinite(r.confidence) ||
    r.confidence <= 0 ||
    r.confidence >= 1 ||
    !valid(r.maxExactDiscordant) ||
    r.maxExactDiscordant < 1 ||
    r.maxExactDiscordant > 100000
  )
    throw new RangeError('Invalid paired binary decoder data');
  const both = BigInt(r.bothCorrect),
    neither = BigInt(r.neitherCorrect),
    a = BigInt(r.candidateOnlyCorrect),
    b = BigInt(r.baselineOnlyCorrect),
    total = both + neither + a + b;
  if (total === 0n || total > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Invalid paired population total');
  const alpha = T - exactBinary64Units(r.confidence);
  let k = 0n;
  while (2n * T > alpha * (1n << k)) k++;
  const eps = sqrtUp(ceil(7n * k * S * S, 5n * total)),
    center = (a - b) * S,
    lo = max(-S, floorSigned(center, total) - eps),
    hi = min(S, ceilSigned(center, total) + eps),
    discord = a + b;
  let exactP: ReturnType<typeof ratio> | null = null;
  if (discord <= BigInt(r.maxExactDiscordant)) {
    const den = 1n << discord,
      small = min(a, b);
    let choose = 1n,
      sum = 1n;
    for (let i = 1n; i <= small; i++) {
      choose = (choose * (discord - i + 1n)) / i;
      sum += choose;
    }
    exactP = ratio(min(den, 2n * sum), den);
  }
  return {
    totalShots: Number(total),
    candidateSuccess: Number(both + a) / Number(total),
    baselineSuccess: Number(both + b) / Number(total),
    pairedSuccessDifference: Number(a - b) / Number(total),
    exactPairedSuccessDifference: ratio(a - b, total),
    simultaneousDeclaredIidDifferenceInterval: {
      lower: Math.max(-1, Number(lo) / Number(S) - Number.EPSILON),
      upper: Math.min(1, Number(hi) / Number(S) + Number.EPSILON),
      confidence: r.confidence,
      exactLower: ratio(lo, S),
      exactUpper: ratio(hi, S),
      dyadicExponent: k.toString(),
    },
    exactMcNemarP: exactP,
    mcnemarStatus:
      exactP === null
        ? ('discordant-budget-exceeded' as const)
        : ('exact-conditional-binomial' as const),
  };
}
