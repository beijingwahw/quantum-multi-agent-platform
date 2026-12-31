import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyHigherOrderQbmSurrogateGap } from '../../research/higher-order-qbm-surrogate-gap-replay.js';
import { verifyHigherOrderQbmGibbsPlanningArtifact } from './higher-order-qbm-gibbs-planning-artifact-replay.js';
import type {
  HigherOrderQbmSurrogateAdmissionArtifactRequest,
  compileHigherOrderQbmSurrogateAdmissionArtifact,
} from './higher-order-qbm-surrogate-admission-artifact.js';
export type HigherOrderQbmSurrogateAdmissionArtifactReport = ReturnType<
  typeof compileHigherOrderQbmSurrogateAdmissionArtifact
>;
/** Independent interval endpoint and resource gate replay. Reject a
 * false surrogate admission even if physical-independent preparation
 * resource bounds pass. */
export function verifyHigherOrderQbmSurrogateAdmissionArtifact(
  input: HigherOrderQbmSurrogateAdmissionArtifactRequest,
  claimed: HigherOrderQbmSurrogateAdmissionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.preparation.denseRequest.model.maximumIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumAbsoluteLabelProbabilityGap),
    cmp = (a: { n: bigint; d: bigint }, b: { n: bigint; d: bigint }) => a.n * b.d - b.n * a.d;
  if (cap.n < 0n || cap.n > cap.d) throw new RangeError('Invalid surrogate probability gap cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    prep = verifyHigherOrderQbmGibbsPlanningArtifact(r.preparation, c.preparationProof),
    gap = verifyHigherOrderQbmSurrogateGap(
      {
        denseRequest: r.preparation.denseRequest,
        denseProof: r.preparation.denseProof,
        inverseTemperature: r.preparation.inverseTemperature,
        maximumTaylorOrder: r.maximumTaylorOrder,
        maximumMatrixProducts: r.maximumMatrixProducts,
      },
      c.gapProof,
    );
  if (!prep.certificate || !gap.certificate)
    return mismatch('underlying preparation or gap replay withheld');
  const direct = gap.certificate.trueLabelProbability,
    surrogate = gap.certificate.projectedSurrogateProbability,
    dl = f(direct.lower),
    du = f(direct.upper),
    sl = f(surrogate.lower),
    su = f(surrogate.upper),
    endpoints = [A.sub(dl, su), A.sub(du, sl)],
    abs = (x: { n: bigint; d: bigint }) => (x.n < 0n ? A.neg(x) : x);
  const max = endpoints.map(abs).reduce((a, b) => (cmp(a, b) >= 0n ? a : b)),
    min =
      endpoints[0]!.n > 0n ? endpoints[0]! : endpoints[1]!.n < 0n ? A.neg(endpoints[1]!) : A.f(0n),
    absoluteProbabilityGap = {
      lower: serializeSignedRational(min),
      upper: serializeSignedRational(cmp(max, A.f(1n)) > 0n ? A.f(1n) : max),
    };
  let decision = 'withhold-unresolved-surrogate-gap';
  if (!prep.certificate.admitted) decision = 'withhold-preparation-caps';
  else if (cmp(min, cap) > 0n) decision = 'reject-proven-surrogate-gap';
  else if (cmp(f(absoluteProbabilityGap.upper), cap) <= 0n)
    decision = 'admit-bounded-label-probability-surrogate';
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([r, prep.certificate, gap.certificate, absoluteProbabilityGap, decision]),
    )
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-higher-order-QBM-surrogate-admission') ||
    !Object.is(p.scope, 'verified-higher-order-QBM-surrogate-probability-admission') ||
    JSON.stringify([
      c.decision,
      c.absoluteProbabilityGap,
      c.independentPreparationReplay,
      c.independentGapReplay,
      c.artifactDigest,
      c.exactLossGradientEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([decision, absoluteProbabilityGap, prep, gap, artifactDigest, false, false])
  )
    return mismatch('surrogate interval admission or digest differs');
  return {
    status: 'verified-higher-order-QBM-surrogate-admission' as const,
    certificate: {
      decision,
      absoluteProbabilityGap,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
