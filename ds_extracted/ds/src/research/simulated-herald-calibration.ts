import { createHash } from 'node:crypto';
import { createBoundedDecoderDraws, DecoderDrawBudget } from './frozen-categorical-draws.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import {
  certifyHeraldRateConfidence,
  type HeraldRateConfidenceRequest,
} from './independent-herald-rate-confidence.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface SimulatedHeraldCalibrationRequest extends Omit<
  HeraldRateConfidenceRequest,
  'evidenceOrigin' | 'samplingModel' | 'profiles'
> {
  readonly profiles: ReadonlyArray<{
    readonly checkId: string;
    readonly populationId: string;
    readonly trials: number;
    readonly alpha: Fraction;
    readonly modelProbability: Fraction;
    readonly seed: number;
  }>;
  readonly maxModelRationalBits: number;
  readonly maxRandomWords: number;
}
/** Actual bounded deterministic Bernoulli simulation with integer rejection
 * draws, fixed profile trial counts and separately seeded streams.
 * Declared ideal IID confidence does not authenticate physical randomness. */
export function simulateHeraldCalibration(input: SimulatedHeraldCalibrationRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const label = (v: unknown): v is string =>
    typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
  if (
    !label(r.contextId) ||
    !safe(r.profiles.length, 1, 64) ||
    !safe(r.maxModelRationalBits, 1, 4096) ||
    !safe(r.maxRandomWords, 1, 10000000) ||
    r.profiles.reduce((n, p) => n + p.trials, 0) > 100000
  )
    throw new RangeError('Invalid bounded simulated herald calibration');
  const seeds = new Set<number>(),
    ids = new Set<string>(),
    populations = new Set<string>();
  const prepared = r.profiles.map((p) => {
    if (
      !label(p.checkId) ||
      !label(p.populationId) ||
      ids.has(p.checkId) ||
      populations.has(p.populationId) ||
      !safe(p.trials, 1, 2048) ||
      !safe(p.seed, 0, 0xffffffff) ||
      seeds.has(p.seed)
    )
      throw new RangeError('Invalid or duplicate simulated herald profile');
    ids.add(p.checkId);
    populations.add(p.populationId);
    seeds.add(p.seed);
    return {
      p,
      probability: parseExactProbabilityFraction(
        p.modelProbability.numerator,
        p.modelProbability.denominator,
        r.maxModelRationalBits,
      ),
    };
  });
  let words = 0,
    rejections = 0;
  const scope =
    'deterministic-fixed-bernoulli-herald-profile-simulation-conditional-confidence-not-device-calibration' as const;
  const rows: Array<HeraldRateConfidenceRequest['profiles'][number]> = [];
  const digest = createHash('sha256');
  try {
    for (const { p, probability } of prepared) {
      if (words === r.maxRandomWords) throw new DecoderDrawBudget();
      const generator = createBoundedDecoderDraws(
        p.seed,
        (p.seed ^ 0x9e3779b9) >>> 0,
        r.maxRandomWords - words,
      );
      let successes = 0;
      for (let i = 0; i < p.trials; i++) {
        const pass = generator.drawFault(probability.q) < probability.p;
        if (pass) successes++;
        digest.update(JSON.stringify([p.checkId, p.populationId, i, pass]));
        digest.update('\n');
      }
      words += generator.words;
      rejections += generator.rejections;
      rows.push({
        checkId: p.checkId,
        populationId: p.populationId,
        trials: p.trials,
        successes,
        alpha: p.alpha,
      });
    }
  } catch (e) {
    if (e instanceof DecoderDrawBudget)
      return { status: 'sampling-budget-exhausted' as const, scope, evidence: null };
    throw e;
  }
  const confidenceRequest: HeraldRateConfidenceRequest = {
    contextId: r.contextId,
    evidenceOrigin: 'simulated',
    samplingModel: 'fixed-n-iid-bernoulli-per-declared-profile',
    profiles: rows,
    maximumFamilyAlpha: r.maximumFamilyAlpha,
    gridBits: r.gridBits,
    maxIntegerBits: r.maxIntegerBits,
    maxWork: r.maxWork,
  };
  const confidence = certifyHeraldRateConfidence(confidenceRequest);
  return {
    status:
      confidence.certificate === null
        ? ('simulated-counts-confidence-withheld' as const)
        : ('simulated-confidence-complete' as const),
    scope,
    evidence: {
      requestDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      recordDigest: digest.digest('hex'),
      confidenceRequest,
      confidence,
      randomWords: words,
      rejections,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
