import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { certifyShorDecodeFirstCoherentFaultAudit } from './shor-decode-first-coherent-fault-audit.js';
import { verifyShorDecodeFirstCoherentFaultAudit } from './shor-decode-first-coherent-fault-audit-replay.js';
import { certifyShorConventionalCoherentFaultAudit } from './shor-conventional-coherent-fault-audit.js';
import { verifyShorConventionalCoherentFaultAudit } from './shor-conventional-coherent-fault-audit-replay.js';
export interface ShorCoherentRecoveryOrderComparisonRequest {
  readonly maxConventionalFaultPatterns: number;
  readonly maxDecodeFirstFaultPatterns: number;
  readonly maxIntegerBits: number;
  readonly cancelAdjacentOuterHadamards: boolean;
}
/** Matched external correctness and uniform-per-operation Pauli fault
 * model comparison. Source-level allocated qubits, CCX counts, and first
 * order coefficients are comparable. Raw pattern failure fractions are not
 * physical error rates; no hardware architecture or repeated-round claim. */
export function certifyShorCoherentRecoveryOrderComparison(
  input: ShorCoherentRecoveryOrderComparisonRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'matched-Shor-coherent-source-order-first-order-comparison' as const;
  const conventionalRequest = {
      cancelAdjacentOuterHadamards: r.cancelAdjacentOuterHadamards,
      maxFaultPatterns: r.maxConventionalFaultPatterns,
      maxIntegerBits: r.maxIntegerBits,
    },
    decodeFirstRequest = {
      maxFaultPatterns: r.maxDecodeFirstFaultPatterns,
      maxIntegerBits: r.maxIntegerBits,
    },
    conventional = certifyShorConventionalCoherentFaultAudit(conventionalRequest),
    decodeFirst = certifyShorDecodeFirstCoherentFaultAudit(decodeFirstRequest),
    cv = verifyShorConventionalCoherentFaultAudit(conventionalRequest, conventional),
    dv = verifyShorDecodeFirstCoherentFaultAudit(decodeFirstRequest, decodeFirst);
  if (!cv.certificate || !dv.certificate)
    return { status: 'Shor-recovery-order-evidence-withheld' as const, scope, certificate: null };
  const f = (x: { numerator: string; denominator: string }) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const c = f(cv.certificate.firstOrderUniformLocationFaultCoefficient),
      d = f(dv.certificate.firstOrderUniformLocationFaultCoefficient),
      delta = A.sub(c, d);
    if (c.n <= 0n)
      return {
        status: 'Shor-recovery-order-relative-coefficient-withheld' as const,
        scope,
        certificate: null,
      };
    const relative = A.scale(delta, c.d, c.n);
    return {
      status: 'certified-matched-Shor-coherent-recovery-order-comparison' as const,
      scope,
      certificate: {
        conventionalProof: conventional,
        decodeFirstProof: decodeFirst,
        independentConventionalReplay: cv,
        independentDecodeFirstReplay: dv,
        matchedExternalErrorPopulation: 28,
        allocatedCircuitQubits: { conventional: 17, decodeFirst: 9 },
        sourceRecoveryCcX: { conventional: 12, decodeFirst: 4 },
        conventionalUniformFaultCoefficient: serializeSignedRational(c),
        decodeFirstUniformFaultCoefficient: serializeSignedRational(d),
        firstOrderCoefficientDecrease: serializeSignedRational(delta),
        relativeFirstOrderCoefficientDecrease: serializeSignedRational(relative),
        decodeFirstHasLowerFirstOrderCoefficient: delta.n > 0n,
        publishedFaultPopulationReproduced: false as const,
        hardwareArchitectureSuperiorityEstablished: false as const,
        repeatedCycleFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-recovery-order-comparison-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
