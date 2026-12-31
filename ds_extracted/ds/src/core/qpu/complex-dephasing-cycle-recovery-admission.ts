import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  refineComplexDephasingPartitionCycleBounds,
  type ComplexDephasingPartitionCycleRefinementRequest,
} from '../../research/complex-dephasing-partition-cycle-refinement.js';
import { verifyComplexDephasingPartitionCycleBounds } from '../../research/complex-dephasing-partition-cycle-refinement-replay.js';
export interface ComplexDephasingCycleRecoveryAdmissionRequest {
  readonly refinement: ComplexDephasingPartitionCycleRefinementRequest;
  readonly minimumFidelity: { readonly numerator: string; readonly denominator: string };
}
/** Admit an attainable recovery plan, rule out a target using the complete
 * upper envelope, or explicitly withhold when the verified bracket straddles it. */
export function compileComplexDephasingCycleRecoveryAdmission(
  input: ComplexDephasingCycleRecoveryAdmissionRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-cycle-refined-one-bit-recovery-fidelity-admission' as const,
    A = boundedComplexRational(r.refinement.partition.maxIntegerBits),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    target = parse(r.minimumFidelity),
    cmp = (x: ReturnType<typeof parse>, y: ReturnType<typeof parse>) => x.n * y.d - y.n * x.d;
  if (target.n < 0n || target.n > target.d)
    throw new RangeError('Invalid recovery fidelity target');
  const proof = refineComplexDephasingPartitionCycleBounds(r.refinement),
    replay = verifyComplexDephasingPartitionCycleBounds(r.refinement, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'cycle-recovery-admission-proof-withheld' as const, scope, certificate: null };
  const c = replay.certificate,
    decision =
      cmp(parse(c.bestFidelityLowerBound), target) >= 0n
        ? ('attainable-target-established' as const)
        : cmp(parse(c.refinedGlobalUpperBound), target) < 0n
          ? ('target-excluded-by-complete-upper-bound' as const)
          : ('target-unresolved-by-fidelity-bracket' as const),
    mask = c.selectedMask,
    selected = r.refinement.partition.candidates.find((x) => x.mask === mask)!,
    plan =
      decision === 'attainable-target-established'
        ? {
            selectedMask: mask,
            cells: selected.cells.map((cell, g) => ({
              labelIds: r.refinement.partition.labels
                .filter((_, i) => ((mask >> i) & 1) === g)
                .map((x) => x.id),
              primalCorrelation: cell.primalCorrelation,
            })),
          }
        : null,
    digest = createHash('sha256')
      .update(JSON.stringify([r, c, decision, plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-cycle-recovery-fidelity-admission' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      refinementProof: proof,
      independentRefinementReplay: replay,
      decision,
      plan,
      fidelityLowerBound: c.bestFidelityLowerBound,
      refinedFidelityUpperBound: c.refinedGlobalUpperBound,
      exactGlobalOptimum: c.exactGlobalOptimum,
      recoveryCircuitConstructed: false as const,
      hardwareExecuted: false as const,
    },
  };
}
