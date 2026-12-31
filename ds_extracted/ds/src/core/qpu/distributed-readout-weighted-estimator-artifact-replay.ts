import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
import type {
  DistributedReadoutWeightedEstimatorArtifactRequest,
  compileDistributedReadoutWeightedEstimatorArtifact,
} from './distributed-readout-weighted-estimator-artifact.js';
export type DistributedReadoutWeightedEstimatorArtifactReport = ReturnType<
  typeof compileDistributedReadoutWeightedEstimatorArtifact
>;
/** Reconstruct exact normalized weights and aggregate supplied readings in
 * reverse order to audit the artifact, without asserting their origin. */
export function verifyDistributedReadoutWeightedEstimatorArtifact(
  input: DistributedReadoutWeightedEstimatorArtifactRequest,
  claimed: DistributedReadoutWeightedEstimatorArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyDistributedReadoutExactMultibudget(r.optimization, c.optimizationProof),
    base = c.optimizationProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(base, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentOptimizationReplay)
  )
    return mismatch('weighted exact optimization proof differs');
  const A = boundedComplexRational(r.optimization.maxRationalBits),
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const weights = base.batches.map((b, i) => ({
      batchIndex: i,
      pairs: b.pairs,
      queries: b.queries,
      weight: b.estimatorWeight,
    }));
    let sum = zero,
      aggregate = zero;
    if (r.readings && r.readings.length !== weights.length)
      throw new RangeError('Incomplete bounded batch replay readings');
    for (let i = weights.length - 1; i >= 0; i--) {
      const w = f(weights[i]!.weight);
      sum = A.add(sum, w);
      if (r.readings) {
        const x = f(r.readings[i]!);
        if (x.n < -x.d || x.n > x.d)
          throw new RangeError('Replay reading outside contraction range');
        aggregate = A.add(aggregate, A.mul(w, x));
      }
    }
    if (sum.n !== sum.d) return mismatch('weights are not normalized');
    const plan = {
        weighting: base.estimatorWeighting,
        weights,
        suppliedReadingAggregate: r.readings ? serializeSignedRational(aggregate) : null,
        worstCaseVarianceUpper: base.worstCaseVarianceUpper,
        chebyshevFailureUpper: base.chebyshevFailureUpper,
        meetsDeclaredFailureTarget: base.meetsDeclaredFailureTarget,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, v.certificate, plan]))
        .digest('hex');
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.artifactDigest,
        c.plan,
        c.suppliedReadingsIndependenceAuthenticated,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'compiled-verified-distributed-readout-weighted-estimator',
        'verified-distributed-readout-exact-weighted-estimator-plan',
        digest,
        plan,
        false,
        false,
      ])
    )
      return mismatch('weighted estimator plan, aggregate or scope differs');
    return {
      status: 'verified-distributed-readout-weighted-estimator' as const,
      certificate: {
        artifactDigest: digest,
        suppliedReadingAggregate: plan.suppliedReadingAggregate,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'distributed-readout-weighted-core-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
