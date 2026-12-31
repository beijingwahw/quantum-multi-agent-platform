import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability as P,
} from '../../research/exact-probability.js';
/** Fixed latent-hypothesis classification with a shared beta-calibrated
 * Bernoulli probability per context. Not inference of shot-varying states. */
export interface CalibrationPosteriorRequest {
  readonly contextId: string;
  readonly observations: ReadonlyArray<{
    readonly calibrationId: string;
    readonly ones: number;
    readonly zeros: number;
  }>;
  readonly hypotheses: ReadonlyArray<{
    readonly id: string;
    readonly priorWeight: number;
    readonly calibration: ReadonlyArray<{
      readonly calibrationId: string;
      readonly alpha: number;
      readonly beta: number;
    }>;
  }>;
  readonly targetHypothesisId: string;
  readonly thresholdNumerator: number;
  readonly thresholdDenominator: number;
  readonly maxRationalBits: number;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const id = (x: string) => typeof x === 'string' && x.trim().length > 0;
const ONE: P = { p: 1n, q: 1n },
  ZERO: P = { p: 0n, q: 1n };
export function inferSharedCalibrationPosterior(r: CalibrationPosteriorRequest) {
  const {
    contextId,
    observations,
    hypotheses,
    targetHypothesisId,
    thresholdNumerator,
    thresholdDenominator,
    maxRationalBits: bits,
  } = r;
  if (
    !id(contextId) ||
    !id(targetHypothesisId) ||
    !isArray(observations) ||
    observations.length < 1 ||
    observations.length > 128 ||
    !isArray(hypotheses) ||
    hypotheses.length < 2 ||
    hypotheses.length > 64 ||
    !pos(bits) ||
    bits > 65536 ||
    !nonneg(thresholdNumerator) ||
    !pos(thresholdDenominator) ||
    thresholdNumerator > thresholdDenominator
  )
    throw new RangeError('Invalid bounded shared-calibration model');
  const frac = (a: bigint, b: bigint) => exactProbability(a, b, bits);
  const mul = (a: P, b: P) => frac(a.p * b.p, a.q * b.q);
  const add = (a: P, b: P) => addExactProbability(a, b, bits);
  const threshold = frac(BigInt(thresholdNumerator), BigInt(thresholdDenominator));
  const groups = new Map<string, { ones: number; zeros: number }>();
  let total = 0;
  for (const v of observations) {
    const raw: unknown = v;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !id(v.calibrationId) ||
      !nonneg(v.ones) ||
      !nonneg(v.zeros) ||
      v.ones + v.zeros === 0
    )
      throw new RangeError('Invalid positive calibration observation');
    total += v.ones + v.zeros;
    if (!Number.isSafeInteger(total) || total > 4096)
      throw new RangeError('Shared calibration shot budget exceeded');
    const g = groups.get(v.calibrationId) ?? { ones: 0, zeros: 0 };
    g.ones += v.ones;
    g.zeros += v.zeros;
    groups.set(v.calibrationId, g);
  }
  const ordered = [...groups].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const seen = new Set<string>();
  const model = Array.from(hypotheses, (h) => {
    const raw: unknown = h;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !id(h.id) ||
      seen.has(h.id) ||
      !pos(h.priorWeight) ||
      !isArray(h.calibration) ||
      h.calibration.length !== groups.size
    )
      throw new RangeError('Invalid hypothesis or calibration partition');
    seen.add(h.id);
    const map = new Map<string, { alpha: number; beta: number }>();
    for (const c of h.calibration) {
      const raw: unknown = c;
      if (
        raw === null ||
        typeof raw !== 'object' ||
        !groups.has(c.calibrationId) ||
        map.has(c.calibrationId) ||
        !pos(c.alpha) ||
        !pos(c.beta)
      )
        throw new RangeError('Invalid or duplicate beta calibration');
      map.set(c.calibrationId, { alpha: c.alpha, beta: c.beta });
    }
    return {
      id: h.id,
      priorWeight: h.priorWeight,
      calibration: ordered.map(([key]) => ({ calibrationId: key, ...map.get(key)! })),
    };
  });
  if (!seen.has(targetHypothesisId)) throw new RangeError('Unknown target hypothesis');
  const totalWeight = model.reduce((sum, h) => sum + BigInt(h.priorWeight), 0n);
  const rows = model.map((h) => {
    let integrated = ONE,
      plugIn = ONE;
    for (const [i, c] of h.calibration.entries()) {
      const g = ordered[i]![1],
        a = BigInt(c.alpha),
        b = BigInt(c.beta),
        n = g.ones + g.zeros;
      // Probability of the particular sequence, not aggregated count mass.
      // Integrate common latent probability once via rising factorial ratios.
      let l = ONE;
      for (let j = 0; j < n; j++) {
        const x = j < g.ones ? a + BigInt(j) : b + BigInt(j - g.ones);
        l = mul(l, frac(x, a + b + BigInt(j)));
      }
      integrated = mul(integrated, l);
      const plugin = frac(a, a + b);
      // Exact mean plug-in via repeated multiplication; no exponent underflow.
      for (let j = 0; j < g.ones; j++) plugIn = mul(plugIn, plugin);
      for (let j = 0; j < g.zeros; j++) plugIn = mul(plugIn, frac(b, a + b));
    }
    const prior = frac(BigInt(h.priorWeight), totalWeight);
    return {
      id: h.id,
      prior,
      integrated,
      plugIn,
      weightedIntegrated: mul(prior, integrated),
      weightedPlugIn: mul(prior, plugIn),
    };
  });
  const I = rows.reduce((s, a) => add(s, a.weightedIntegrated), ZERO),
    M = rows.reduce((s, a) => add(s, a.weightedPlugIn), ZERO);
  const s = serializeExactProbability;
  const report = rows.map((a) => {
    const ip = conditionalExactProbability(a.weightedIntegrated, I, bits)!,
      mp = conditionalExactProbability(a.weightedPlugIn, M, bits)!;
    return {
      id: a.id,
      prior: s(a.prior),
      integratedLikelihood: s(a.integrated),
      meanPlugInLikelihood: s(a.plugIn),
      integratedPosterior: s(ip),
      meanPlugInPosterior: s(mp),
      meetsIntegratedThreshold: ip.p * threshold.q >= threshold.p * ip.q,
      meetsPlugInThreshold: mp.p * threshold.q >= threshold.p * mp.q,
    };
  });
  const target = report.find((a) => a.id === targetHypothesisId)!;
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          observations: ordered,
          hypotheses: model,
          targetHypothesisId,
          threshold: s(threshold),
        }),
      )
      .digest('hex'),
    scope: 'fixed-latent-hypothesis-shared-beta-per-context' as const,
    totalReads: total,
    calibrationContexts: groups.size,
    hypotheses: report,
    targetIntegratedAdmitted: target.meetsIntegratedThreshold,
    targetPlugInAdmitted: target.meetsPlugInThreshold,
  };
}
