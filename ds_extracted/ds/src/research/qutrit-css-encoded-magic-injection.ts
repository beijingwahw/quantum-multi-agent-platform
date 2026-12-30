import { createHash } from 'node:crypto';
import {
  certifyQutritPhaseMagicInjection,
  type QutritPhaseMagicInjectionRequest,
} from './qutrit-phase-magic-injection.js';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
import {
  certifyPrimeCssTransversalClifford,
  type CenteredPrimeClifford,
} from './prime-css-transversal-clifford.js';
import { certifyPrimeCssTransversalSum } from './prime-css-transversal-sum.js';
export interface QutritCssEncodedMagicInjectionRequest extends QutritPhaseMagicInjectionRequest {
  readonly dataCode: PrimeCssLogicalCode;
  readonly resourceCode: PrimeCssLogicalCode;
  /** Centered quadratic P powers on physical data sites implementing logical P. */
  readonly dataPhaseSitePowers: readonly number[];
}
/** Bind the ideal algebraic injection branch to actual verified encoded SUM
 * and every outcome's exact centered diagonal Clifford/Pauli recovery.
 * Resource state preparation and logical measurement are supplied ideals. */
export function certifyQutritCssEncodedMagicInjection(
  input: QutritCssEncodedMagicInjectionRequest,
) {
  const r = structuredClone(input),
    data = certifyPrimeCssLogicalBasis(r.dataCode),
    resource = certifyPrimeCssLogicalBasis(r.resourceCode);
  if (
    data.prime !== 3 ||
    resource.prime !== 3 ||
    data.logicalQudits !== 1 ||
    resource.logicalQudits !== 1 ||
    data.physicalQudits !== resource.physicalQudits ||
    r.dataPhaseSitePowers.length !== data.physicalQudits ||
    Array.from(r.dataPhaseSitePowers).some((x) => !Number.isInteger(x) || x < 0 || x >= 3)
  )
    throw new RangeError('Invalid single-logical-qutrit encoded magic injection resources');
  const scope =
    'ideal-qutrit-magic-branch-with-verified-css-encoded-sum-and-clifford-recovery-not-preparation-proof' as const;
  const injection = certifyQutritPhaseMagicInjection({
    resourcePhaseExponents: r.resourcePhaseExponents,
    targetPhaseExponents: r.targetPhaseExponents,
  });
  if (injection.certificate === null)
    return { status: 'phase-injection-withheld' as const, scope, certificate: null };
  const sum = certifyPrimeCssTransversalSum({
    control: r.dataCode,
    target: r.resourceCode,
    expectedLogicalImages: [
      [1, 1, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 2, 1],
    ],
  });
  if (sum.certificate === null)
    return { status: 'encoded-sum-withheld' as const, scope, certificate: null };
  const gate = (v: number): CenteredPrimeClifford => (v === 0 ? 'I' : v === 1 ? 'P' : 'Pinv');
  const branchLedgers = [];
  for (const branch of injection.certificate.branches) {
    const h = branch.centeredPhasePower,
      z = branch.logicalZPower;
    const programs = r.dataPhaseSitePowers.map((v) => [gate((v * h) % 3)]);
    const phase = certifyPrimeCssTransversalClifford({
      code: r.dataCode,
      sitePrograms: programs,
      expectedLogicalImages: [
        [1, h],
        [0, 1],
      ],
    });
    if (phase.certificate === null)
      return { status: 'encoded-phase-recovery-withheld' as const, scope, certificate: null };
    const logicalZ = r.dataCode.logicalZ[0]!.map((v) => (v * z) % 3),
      check = data.classify(Array<number>(data.physicalQudits).fill(0), logicalZ);
    if (
      [...check.xSyndrome, ...check.zSyndrome, ...check.logicalX].some((v) => v !== 0) ||
      check.logicalZ[0] !== z
    )
      throw new Error('Encoded logical Z recovery identity mismatch');
    const recoveryGates =
      programs.filter((program) => program[0] !== 'I').length +
      logicalZ.filter((v) => v !== 0).length;
    branchLedgers.push({
      outcome: branch.outcome,
      centeredPhasePower: h,
      logicalZPower: z,
      phaseProgramDigest: phase.certificate.programDigest,
      physicalZPowers: logicalZ,
      physicalRecoveryGateCount: recoveryGates,
      globalRecoveryPhaseExponent: branch.globalRecoveryPhaseExponent,
    });
  }
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      injectionDigest: createHash('sha256')
        .update(
          JSON.stringify([
            injection.certificate.injectionDigest,
            sum.certificate.transportDigest,
            branchLedgers,
          ]),
        )
        .digest('hex'),
      dataCodeDigest: data.digest,
      resourceCodeDigest: resource.digest,
      encodedSumDigest: sum.certificate.transportDigest,
      physicalSumPairs: sum.certificate.physicalPairs,
      uniqueLogicalOutcomes: branchLedgers.length,
      branchLedgers,
      worstBranchRecoveryGates: Math.max(...branchLedgers.map((b) => b.physicalRecoveryGateCount)),
      idealMagicStateRequired: true as const,
      idealLogicalMeasurementRequired: true as const,
      fullFaultToleranceClaimAllowed: false as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
