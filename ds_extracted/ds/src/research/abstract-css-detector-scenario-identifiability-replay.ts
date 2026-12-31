import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRobustScenarioDecoder } from './abstract-css-robust-scenario-decoder-replay.js';
import type {
  AbstractCssDetectorScenarioIdentifiabilityRequest,
  certifyAbstractCssDetectorScenarioIdentifiability,
} from './abstract-css-detector-scenario-identifiability.js';
export type AbstractCssDetectorScenarioIdentifiabilityReport = ReturnType<
  typeof certifyAbstractCssDetectorScenarioIdentifiability
>;
/** Independent exact L1 total joint-mass variation computation; Bayes error
 * equals half of total joint mass minus its L1 variation. */
export function verifyAbstractCssDetectorScenarioIdentifiability(
  input: AbstractCssDetectorScenarioIdentifiabilityRequest,
  claimed: AbstractCssDetectorScenarioIdentifiabilityReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    if (r.robust.scenarios.length !== 2) return mismatch('Original scenario population differs');
    const a = boundedComplexRational(r.robust.common.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (v: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
      prior = f(r.firstScenarioPrior),
      other = a.sub(one, prior);
    if (prior.n < 0n || prior.n > prior.d) return mismatch('Original declared prior invalid');
    const robust = verifyAbstractCssRobustScenarioDecoder(r.robust, c.robust);
    if (
      !robust.certificate ||
      Object.is(c.robust.certificate, null) ||
      JSON.stringify(robust) !== JSON.stringify(c.robustReplay)
    )
      return mismatch('Original robust replay differs');
    const q = c.robust.certificate,
      tables = q.proofs.map((x) => x.decoder.certificate!.rows),
      priors = [prior, other],
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
      abs = (x: SignedRational) => (x.n < 0n ? a.neg(x) : x);
    let l1 = zero,
      total = zero;
    const rows = q.records.map(({ detector }) => {
      const [x, y] = tables.map((t, i) => {
        const row = t.find((v) => v.detector === detector);
        return row ? a.mul(priors[i]!, f(row.totalMass)) : zero;
      }) as [SignedRational, SignedRational];
      const delta = a.sub(x, y);
      l1 = a.add(l1, abs(delta));
      total = a.add(total, a.add(x, y));
      const shared = a.scale(a.sub(a.add(x, y), abs(delta)), 1n, 2n);
      return {
        detector,
        firstKnownJointMass: serializeSignedRational(x),
        secondKnownJointMass: serializeSignedRational(y),
        knownOverlap: serializeSignedRational(shared),
        truncatedBayesScenarioId: r.robust.scenarios[delta.n >= 0n ? 0 : 1]!.id,
      };
    });
    const tail = q.unexaminedTailByScenario.reduce(
      (sum, x, i) => a.add(sum, a.mul(priors[i]!, f(x))),
      zero,
    );
    if (cmp(a.add(total, tail), one) !== 0n)
      return mismatch('Original joint detector scenario mass not normalized');
    const lower = a.scale(a.sub(total, l1), 1n, 2n),
      constant = cmp(prior, other) <= 0n ? prior : other,
      upper0 = a.add(lower, tail),
      upper = cmp(constant, upper0) <= 0n ? constant : upper0;
    const expected = {
        robust: c.robust,
        robustReplay: robust,
        rows,
        firstScenarioPrior: serializeSignedRational(prior),
        weightedUnexaminedTail: serializeSignedRational(tail),
        optimalDetectorScenarioGuessErrorLower: serializeSignedRational(lower),
        optimalDetectorScenarioGuessErrorUpper: serializeSignedRational(upper),
        constantGuessError: serializeSignedRational(constant),
        declaredPriorOnly: true as const,
        actualPhysicalNoiseScenarioIdentifiabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-CSS-detector-scenario-identifiability-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-repeated-CSS-two-scenario-detector-identifiability-envelope',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact joint detector variation or declared prior scope differs');
    return {
      status: 'verified-declared-CSS-detector-scenario-identifiability-envelope' as const,
      certificate: {
        artifactDigest: digest,
        optimalDetectorScenarioGuessErrorLower: expected.optimalDetectorScenarioGuessErrorLower,
        optimalDetectorScenarioGuessErrorUpper: expected.optimalDetectorScenarioGuessErrorUpper,
        actualPhysicalNoiseScenarioIdentifiabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
