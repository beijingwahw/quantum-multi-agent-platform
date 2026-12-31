import { createHash } from 'node:crypto';
export interface ExactQecMeasurementMagicResourceRequest {
  readonly physicalQubits: number;
  readonly logicalQubits: number;
  readonly distance: number;
  readonly maximumMeasurements: number;
  readonly maximumNativeMagicGates: number;
  readonly measurementCost: number;
  readonly magicCost: number;
  readonly effectiveWeightCaps?: { readonly measurements: number; readonly magic: number };
  readonly maximumIntegerBits: number;
  readonly maximumMenuRows: number;
}
const safe = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
const ceilLog2 = (x: bigint) => (x <= 1n ? 0 : (x - 1n).toString(2).length);
/** arXiv:2612.48678v1 Theorem 1, Eq. (14),(15), Lemma 2,
 * Eq. (21),(22), Theorem 4. Finite necessary lower bounds on worst-case
 * native T/Tdagger and binary Pauli measurement counts for exact full
 * radius recovery. Passing the envelope is explicitly not sufficiency. */
export function evaluateExactQecMeasurementMagicResourceEnvelope(
  input: ExactQecMeasurementMagicResourceRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-stabilizer-full-radius-exact-recovery-measurement-magic-necessary-resource-envelope' as const;
  const n = r.physicalQubits,
    k = r.logicalQubits,
    d = r.distance;
  if (
    !safe(n, 1, 1000000) ||
    !safe(k, 1, n) ||
    !safe(d, 3, n) ||
    n - k < 2 * (d - 1) ||
    !safe(r.maximumMeasurements, 0, 1000000) ||
    !safe(r.maximumNativeMagicGates, 0, 1000000) ||
    !safe(r.measurementCost, 1, 1000000) ||
    !safe(r.magicCost, 1, 1000000) ||
    !safe(r.maximumIntegerBits, 1, 65536) ||
    !safe(r.maximumMenuRows, 1, 1000000) ||
    (r.effectiveWeightCaps !== undefined &&
      (!safe(r.effectiveWeightCaps.measurements, 1, n) || !safe(r.effectiveWeightCaps.magic, 1, n)))
  )
    throw new RangeError('Invalid declared stabilizer dimensions or resource caps');
  const t = Math.floor((d - 1) / 2),
    a = Math.floor(t / 2),
    Bt = 2 * t - t.toString(2).replaceAll('0', '').length;
  if (r.maximumMeasurements + 1 > r.maximumMenuRows || 2 * t > 10000)
    return { status: 'QEC-resource-envelope-work-withheld' as const, scope, certificate: null };
  const sum = (N: number, J: number, weight: bigint) => {
    let coefficient = 1n,
      total = 1n;
    for (let j = 1; j <= J; j++) {
      coefficient = (coefficient * BigInt(N - j + 1) * weight) / BigInt(j);
      total += coefficient;
      if (total.toString(2).length > r.maximumIntegerBits) return null;
    }
    return total;
  };
  const logicalCount = sum(2 * k, Math.min(a, 2 * k), 1n),
    pauliCount = sum(n, 2 * t, 3n);
  if (logicalCount === null || pauliCount === null)
    return {
      status: 'QEC-resource-envelope-integer-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const logicalPacking = ceilLog2(logicalCount),
    unrestrictedMeasurementOnlyExistenceUpper = Math.min(n - k, ceilLog2(pauliCount));
  const rowFor = (M: number) => {
    const small = M <= ceilLog2(BigInt(d)),
      hist = small ? 2 ** M : Infinity;
    const piecewiseTotal = 2 * t + (hist <= t ? k : hist < d ? Math.ceil(k / 2) : 0);
    const coveringTotal =
      2 * t +
      (hist <= t ? Math.max(0, 2 * k - hist + 1) : hist < d ? Math.max(0, k - hist / 2 + 1) : 0);
    const arithmeticMagic = M < Bt ? 2 * (Bt - M) + 1 : 0;
    const weightMagic =
      r.effectiveWeightCaps === undefined
        ? 0
        : Math.max(
            0,
            Math.ceil(
              (2 * (k + d + t - 1) - r.effectiveWeightCaps.measurements * M) /
                r.effectiveWeightCaps.magic,
            ),
          );
    const lowerMagic = Math.max(
      0,
      piecewiseTotal - M,
      coveringTotal - M,
      logicalPacking - M,
      arithmeticMagic,
      weightMagic,
    );
    const notExcluded = lowerMagic <= r.maximumNativeMagicGates;
    return {
      measurements: M,
      minimumMagicNecessary: lowerMagic,
      theoremOneTotalLower: piecewiseTotal,
      coveringTotalLower: coveringTotal,
      logicalPackingTotalLower: logicalPacking,
      arithmeticMagicLower: arithmeticMagic,
      effectiveWeightMagicLower: weightMagic,
      notExcludedByTheseNecessaryBounds: notExcluded,
      necessaryCostLower: M * r.measurementCost + lowerMagic * r.magicCost,
    };
  };
  const rows = Array.from({ length: r.maximumMeasurements + 1 }, (_, i) => rowFor(i));
  const feasible = rows
    .filter((x) => x.notExcludedByTheseNecessaryBounds)
    .sort((x, y) => x.necessaryCostLower - y.necessaryCostLower || x.measurements - y.measurements);
  const payload = {
    correctionRadius: t,
    singleSignArithmeticBound: Bt,
    logicalPackingCount: String(logicalCount),
    allPauliDifferenceCount: String(pauliCount),
    unrestrictedMeasurementOnlyExistenceUpper,
    rows,
    lowestCostNotExcluded: feasible[0] ?? null,
    declaredParametersDoNotEstablishCodeExistence: true as const,
    necessaryConditionsNotSufficient: true as const,
    physicalDecoderOrFaultToleranceEstablished: false as const,
  };
  return {
    status: feasible.length
      ? ('QEC-resource-menu-not-excluded-by-finite-necessary-bounds' as const)
      : ('QEC-resource-menu-excluded-by-finite-necessary-bounds' as const),
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
