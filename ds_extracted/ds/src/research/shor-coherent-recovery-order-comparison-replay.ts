import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyShorConventionalCoherentFaultAudit } from './shor-conventional-coherent-fault-audit-replay.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from './shor-decode-first-coherent-fault-audit-replay.js';
import type {
  ShorCoherentRecoveryOrderComparisonRequest,
  certifyShorCoherentRecoveryOrderComparison,
} from './shor-coherent-recovery-order-comparison.js';
export type ShorCoherentRecoveryOrderComparisonReport = ReturnType<
  typeof certifyShorCoherentRecoveryOrderComparison
>;
/** Independently replay each full source-specific fault population before
 * comparing exact first-order coefficients under the same declared
 * uniform location-fault model and matched external-error family. */
export function verifyShorCoherentRecoveryOrderComparison(
  input: ShorCoherentRecoveryOrderComparisonRequest,
  claimed: ShorCoherentRecoveryOrderComparisonReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    cv = verifyShorConventionalCoherentFaultAudit(
      {
        cancelAdjacentOuterHadamards: r.cancelAdjacentOuterHadamards,
        maxFaultPatterns: r.maxConventionalFaultPatterns,
        maxIntegerBits: r.maxIntegerBits,
      },
      c.conventionalProof,
    ),
    dv = verifyShorDecodeFirstCoherentFaultAudit(
      { maxFaultPatterns: r.maxDecodeFirstFaultPatterns, maxIntegerBits: r.maxIntegerBits },
      c.decodeFirstProof,
    );
  if (!cv.certificate || !dv.certificate) return mismatch('matched fault replay withheld');
  try {
    const f = (x: { numerator: string; denominator: string }) =>
        A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      a = f(cv.certificate.firstOrderUniformLocationFaultCoefficient),
      d = f(dv.certificate.firstOrderUniformLocationFaultCoefficient),
      decrease = A.sub(a, d);
    if (a.n <= 0n) return mismatch('nonpositive conventional coefficient');
    const relative = A.sub(A.f(1n), A.scale(d, a.d, a.n)),
      ser = serializeSignedRational;
    if (
      JSON.stringify([
        c.independentConventionalReplay,
        c.independentDecodeFirstReplay,
        c.matchedExternalErrorPopulation,
        c.allocatedCircuitQubits,
        c.sourceRecoveryCcX,
        c.conventionalUniformFaultCoefficient,
        c.decodeFirstUniformFaultCoefficient,
        c.firstOrderCoefficientDecrease,
        c.relativeFirstOrderCoefficientDecrease,
        c.decodeFirstHasLowerFirstOrderCoefficient,
        c.publishedFaultPopulationReproduced,
        c.hardwareArchitectureSuperiorityEstablished,
        c.repeatedCycleFaultToleranceEstablished,
      ]) !==
      JSON.stringify([
        cv,
        dv,
        28,
        { conventional: 17, decodeFirst: 9 },
        { conventional: 12, decodeFirst: 4 },
        ser(a),
        ser(d),
        ser(decrease),
        ser(relative),
        decrease.n > 0n,
        false,
        false,
        false,
      ])
    )
      return mismatch('source-level result or claim scope differs');
    return {
      status: 'verified-matched-Shor-coherent-recovery-order-comparison' as const,
      certificate: {
        conventionalUniformFaultCoefficient: ser(a),
        decodeFirstUniformFaultCoefficient: ser(d),
        relativeFirstOrderCoefficientDecrease: ser(relative),
        hardwareArchitectureSuperiorityEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-recovery-order-comparison-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
