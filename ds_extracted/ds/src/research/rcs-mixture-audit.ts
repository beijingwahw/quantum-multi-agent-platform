/** Exact finite categorical fidelity-mixture e-test inspired by
 * arXiv:2612.45841v1 Eq. (2). This is not a randomness extractor or
 * a hardness, hardware-origin, timing or adversarial security proof. */
import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface RcsMixtureProbability {
  readonly numerator: number;
  readonly denominator: number;
}
const math = boundedComplexRational(4096);
const validId = (s: string) =>
  typeof s === 'string' && s.length > 0 && s.length <= 128 && s.trim() === s;
const read = (x: RcsMixtureProbability) => {
  if (
    !Number.isSafeInteger(x.numerator) ||
    !Number.isSafeInteger(x.denominator) ||
    x.numerator < 0 ||
    x.denominator < 1 ||
    x.denominator > 1_000_000 ||
    x.numerator > x.denominator
  )
    throw new RangeError('Invalid bounded RCS probability');
  return math.f(BigInt(x.numerator), BigInt(x.denominator));
};
const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
export interface RcsMixturePlan {
  readonly freezeTick: number;
  readonly modelId: string;
  readonly nullMaximumFidelity: RcsMixtureProbability;
  readonly alternativeFidelity: RcsMixtureProbability;
  readonly alpha: RcsMixtureProbability;
  readonly circuits: ReadonlyArray<{
    readonly id: string;
    /** Complete ideal computational-basis weights, exact nonnegative integers. */
    readonly idealWeights: readonly number[];
    readonly shots: number;
  }>;
}
function compile(r: RcsMixturePlan) {
  if (
    !validId(r.modelId) ||
    !Number.isSafeInteger(r.freezeTick) ||
    r.freezeTick < 0 ||
    r.circuits.length < 1 ||
    r.circuits.length > 128
  )
    throw new RangeError('Invalid RCS frozen model');
  const p0 = read(r.nullMaximumFidelity),
    p1 = read(r.alternativeFidelity),
    alpha = read(r.alpha);
  if (p0.n === p0.d || cmp(p1, p0) <= 0n || alpha.n === 0n || alpha.n === alpha.d)
    throw new RangeError(
      'RCS alternative must exceed a nonperfect null and alpha must be interior',
    );
  let totalShots = 0,
    totalBins = 0;
  const ids = new Set<string>();
  const circuits = r.circuits.map((c) => {
    const d = c.idealWeights.length;
    if (
      !validId(c.id) ||
      ids.has(c.id) ||
      d < 2 ||
      d > 4096 ||
      (d & (d - 1)) !== 0 ||
      !Number.isSafeInteger(c.shots) ||
      c.shots < 1 ||
      c.shots > 4096 ||
      Array.from(c.idealWeights).some((x) => !Number.isSafeInteger(x) || x < 0 || x > 1_000_000)
    )
      throw new RangeError('Invalid complete RCS circuit distribution');
    ids.add(c.id);
    totalBins += d;
    totalShots += c.shots;
    if (totalBins > 32768 || totalShots > 4096)
      throw new RangeError('RCS model work budget exceeded');
    const weights = Array.from(c.idealWeights, BigInt);
    const total = weights.reduce((sum, x) => sum + x, 0n);
    if (total === 0n) throw new RangeError('RCS ideal probabilities have zero mass');
    const dimension = BigInt(d);
    // The q_alt/q_null likelihood ratio is increasing in ideal output
    // mass; under any fixed mixture phi<=phi0 its expectation <=1.
    const factors = weights.map((w) => {
      const z = math.f(dimension * w, total);
      const q0 = math.add(math.f(p0.d - p0.n, p0.d), math.mul(p0, z));
      const q1 = math.add(math.f(p1.d - p1.n, p1.d), math.mul(p1, z));
      return math.f(q1.n * q0.d, q1.d * q0.n);
    });
    return { id: c.id, shots: c.shots, weights, total, dimension, factors };
  });
  const digest = createHash('sha256')
    .update(
      JSON.stringify({
        freezeTick: r.freezeTick,
        modelId: r.modelId,
        nullMaximumFidelity: serializeSignedRational(p0),
        alternativeFidelity: serializeSignedRational(p1),
        alpha: serializeSignedRational(alpha),
        circuits: circuits.map((c) => ({
          id: c.id,
          shots: c.shots,
          ideal: c.weights.map((w) => serializeSignedRational(math.f(w, c.total))),
        })),
      }),
    )
    .digest('hex');
  return { digest, alpha, circuits, totalShots, totalBins };
}
export function freezeRcsMixtureAudit(r: RcsMixturePlan) {
  const c = compile(r);
  return {
    digest: c.digest,
    totalShots: c.totalShots,
    totalBins: c.totalBins,
    scope: 'frozen-exact-finite-categorical-mixture-not-randomness-certification' as const,
  };
}
export interface RcsMixtureValidation {
  readonly planDigest: string;
  readonly cohortId: string;
  readonly acquisitionStartTick: number;
  readonly circuits: ReadonlyArray<{ readonly id: string; readonly counts: readonly number[] }>;
}
export function evaluateRcsMixtureAudit(r: RcsMixturePlan, v: RcsMixtureValidation) {
  const c = compile(r);
  if (
    v.planDigest !== c.digest ||
    !validId(v.cohortId) ||
    v.cohortId === r.modelId ||
    !Number.isSafeInteger(v.acquisitionStartTick) ||
    v.acquisitionStartTick <= r.freezeTick ||
    v.circuits.length !== c.circuits.length
  )
    throw new RangeError('RCS validation must be a distinct complete frozen cohort');
  const rows = new Map<string, readonly number[]>();
  for (const x of v.circuits) {
    if (rows.has(x.id)) throw new RangeError('Duplicate circuit validation');
    rows.set(x.id, x.counts);
  }
  let num = 1n,
    den = 1n;
  let xebSum = 0,
    expectedIdealSum = 0;
  for (const m of c.circuits) {
    const counts = rows.get(m.id);
    if (
      counts?.length !== m.weights.length ||
      Array.from(counts).some((k) => !Number.isSafeInteger(k) || k < 0 || k > m.shots) ||
      counts.reduce((s, k) => s + k, 0) !== m.shots
    )
      throw new RangeError('Missing or malformed complete RCS validation counts');
    for (const [i, k] of counts.entries()) {
      const f = m.factors[i]!;
      num *= f.n ** BigInt(k);
      den *= f.d ** BigInt(k);
      xebSum += k * (Number(m.dimension * m.weights[i]!) / Number(m.total) - 1);
    }
    expectedIdealSum +=
      m.shots *
      (Number(m.dimension * m.weights.reduce((s, w) => s + w * w, 0n)) / Number(m.total * m.total) -
        1);
  }
  const accepted = num * c.alpha.n >= den * c.alpha.d;
  return {
    planDigest: c.digest,
    cohortId: v.cohortId,
    verifiedSamples: c.totalShots,
    rejectedMixtureNull: accepted,
    alpha: serializeSignedRational(c.alpha),
    linearXeb: xebSum / c.totalShots,
    // On a uniformly distributed ideal circuit this denominator is zero,
    // so fidelity is unidentifiable. Otherwise report without clipping.
    finiteModelLinearFidelity: expectedIdealSum > 0 ? xebSum / expectedIdealSum : null,
    scope: 'fixed-sample-model-test-not-device-origin-or-min-entropy' as const,
  };
}
