import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  optimizeDistributedReadoutExactMultibudget,
  type DistributedReadoutExactMultibudgetRequest,
} from '../../research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
export interface DistributedReadoutWeightedEstimatorArtifactRequest {
  readonly optimization: DistributedReadoutExactMultibudgetRequest;
  readonly readings?: ReadonlyArray<{ readonly numerator: string; readonly denominator: string }>;
}
/** Bind a complete declared batch plan to exact normalized estimator weights;
 * optionally aggregate supplied bounded batch readings without claiming they
 * were physically obtained or independent. */
export function compileDistributedReadoutWeightedEstimatorArtifact(
  input: DistributedReadoutWeightedEstimatorArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-distributed-readout-exact-weighted-estimator-plan' as const,
    proof = optimizeDistributedReadoutExactMultibudget(r.optimization),
    replay = verifyDistributedReadoutExactMultibudget(r.optimization, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'distributed-readout-weighted-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    A = boundedComplexRational(r.optimization.maxRationalBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const weights = c.batches.map((b, i) => ({
        batchIndex: i,
        pairs: b.pairs,
        queries: b.queries,
        weight: b.estimatorWeight,
      })),
      sum = weights.map((x) => parse(x.weight)).reduce(A.add, zero);
    if (sum.n !== sum.d) throw new Error('Exact estimator normalization invariant');
    let suppliedReadingAggregate: null | ReturnType<typeof serializeSignedRational> = null;
    if (r.readings) {
      if (r.readings.length !== weights.length)
        throw new RangeError('Incomplete bounded batch readings');
      const readings = r.readings.map(parse);
      if (readings.some((x) => x.n < -x.d || x.n > x.d))
        throw new RangeError('Batch reading outside declared contraction range');
      suppliedReadingAggregate = serializeSignedRational(
        readings.reduce((s, x, i) => A.add(s, A.mul(x, parse(weights[i]!.weight))), zero),
      );
    }
    const plan = {
        weighting: c.estimatorWeighting,
        weights,
        suppliedReadingAggregate,
        worstCaseVarianceUpper: c.worstCaseVarianceUpper,
        chebyshevFailureUpper: c.chebyshevFailureUpper,
        meetsDeclaredFailureTarget: c.meetsDeclaredFailureTarget,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, replay.certificate, plan]))
        .digest('hex');
    return {
      status: 'compiled-verified-distributed-readout-weighted-estimator' as const,
      scope,
      certificate: {
        artifactDigest: digest,
        optimizationProof: proof,
        independentOptimizationReplay: replay,
        plan,
        suppliedReadingsIndependenceAuthenticated: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'distributed-readout-weighted-core-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
