import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  optimizeAbstractCssRobustScenarioDecoder,
  type AbstractCssRobustScenarioDecoderRequest,
} from './abstract-css-robust-scenario-decoder.js';
import { verifyAbstractCssRobustScenarioDecoder } from './abstract-css-robust-scenario-decoder-replay.js';
export interface AbstractCssDetectorScenarioIdentifiabilityRequest {
  readonly robust: AbstractCssRobustScenarioDecoderRequest;
  readonly firstScenarioPrior: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Two-scenario diagnostic, not a decoder or a calibration estimator.
 * Weighted observed detector overlap bounds the Bayes error in guessing
 * hidden scenario identity, even with unexamined fault-pattern mass. */
export function certifyAbstractCssDetectorScenarioIdentifiability(
  input: AbstractCssDetectorScenarioIdentifiabilityRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-repeated-CSS-two-scenario-detector-identifiability-envelope' as const;
  if (r.robust.scenarios.length !== 2)
    throw new RangeError('Exactly two declared scenarios required');
  const a = boundedComplexRational(r.robust.common.maxRationalBits),
    one = a.f(1n),
    zero = a.f(0n),
    f = (v: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
    prior = f(r.firstScenarioPrior),
    other = a.sub(one, prior);
  if (prior.n < 0n || prior.n > prior.d) throw new RangeError('Invalid declared scenario prior');
  const robust = optimizeAbstractCssRobustScenarioDecoder(r.robust),
    robustReplay = verifyAbstractCssRobustScenarioDecoder(r.robust, robust);
  if (!robust.certificate || !robustReplay.certificate)
    return {
      status: 'scenario-identifiability-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const q = robust.certificate,
    tables = q.proofs.map(
      (p) => new Map(p.decoder.certificate!.rows.map((row) => [row.detector, f(row.totalMass)])),
    ),
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y);
  let overlap = zero,
    knownCorrect = zero;
  const rows = q.records.map(({ detector }) => {
    const x = a.mul(prior, tables[0]!.get(detector) ?? zero),
      y = a.mul(other, tables[1]!.get(detector) ?? zero),
      m = min(x, y),
      first = cmp(x, y) >= 0n;
    overlap = a.add(overlap, m);
    knownCorrect = a.add(knownCorrect, first ? x : y);
    return {
      detector,
      firstKnownJointMass: serializeSignedRational(x),
      secondKnownJointMass: serializeSignedRational(y),
      knownOverlap: serializeSignedRational(m),
      truncatedBayesScenarioId: r.robust.scenarios[first ? 0 : 1]!.id,
    };
  });
  const ta = a.mul(prior, f(q.unexaminedTailByScenario[0]!)),
    tb = a.mul(other, f(q.unexaminedTailByScenario[1]!)),
    tail = a.add(ta, tb),
    upper = min(min(prior, other), a.add(overlap, tail));
  if (cmp(a.add(a.add(overlap, knownCorrect), tail), one) !== 0n)
    throw new Error('Original joint scenario detector mass not normalized');
  const certificate = {
    robust,
    robustReplay,
    rows,
    firstScenarioPrior: serializeSignedRational(prior),
    weightedUnexaminedTail: serializeSignedRational(tail),
    optimalDetectorScenarioGuessErrorLower: serializeSignedRational(overlap),
    optimalDetectorScenarioGuessErrorUpper: serializeSignedRational(upper),
    constantGuessError: serializeSignedRational(min(prior, other)),
    declaredPriorOnly: true as const,
    actualPhysicalNoiseScenarioIdentifiabilityEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-CSS-detector-scenario-identifiability-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
