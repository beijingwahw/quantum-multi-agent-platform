import { createHash } from 'node:crypto';
import type {
  ExactQecMeasurementMagicResourceRequest,
  evaluateExactQecMeasurementMagicResourceEnvelope,
} from './exact-qec-measurement-magic-resource-envelope.js';
type Result = ReturnType<typeof evaluateExactQecMeasurementMagicResourceEnvelope>;
/** Independently verifies each necessary inequality at the claimed
 * minimum T count and at T-1, rather than reusing the max formula.
 * A lower-envelope pass never proves a recovery circuit exists. */
export function verifyExactQecMeasurementMagicResourceEnvelope(
  input: ExactQecMeasurementMagicResourceRequest,
  p: Result,
) {
  const r = structuredClone(input),
    c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
      n = r.physicalQubits,
      k = r.logicalQubits,
      d = r.distance;
    if (
      !Object.is(
        p.scope,
        'finite-declared-stabilizer-full-radius-exact-recovery-measurement-magic-necessary-resource-envelope',
      ) ||
      !valid(n, 1, 1000000) ||
      !valid(k, 1, n) ||
      !valid(d, 3, n) ||
      n - k < 2 * (d - 1) ||
      !valid(r.maximumMeasurements, 0, 1000000) ||
      !valid(r.maximumNativeMagicGates, 0, 1000000) ||
      !valid(r.measurementCost, 1, 1000000) ||
      !valid(r.magicCost, 1, 1000000) ||
      !valid(r.maximumIntegerBits, 1, 65536) ||
      !valid(r.maximumMenuRows, 1, 1000000) ||
      (r.effectiveWeightCaps !== undefined &&
        (!valid(r.effectiveWeightCaps.measurements, 1, n) ||
          !valid(r.effectiveWeightCaps.magic, 1, n))) ||
      !Object.is(c.declaredParametersDoNotEstablishCodeExistence, true) ||
      !Object.is(c.necessaryConditionsNotSufficient, true) ||
      !Object.is(c.physicalDecoderOrFaultToleranceEstablished, false)
    )
      return fail('scope or input bounds');
    const t = Math.floor((d - 1) / 2),
      a = Math.floor(t / 2);
    if (
      2 * t > 10000 ||
      r.maximumMeasurements + 1 > r.maximumMenuRows ||
      c.rows.length !== r.maximumMeasurements + 1
    )
      return fail('finite work or row census');
    // Legendre factorial valuation independently obtains 2t-popcount(t).
    let factorialValuation = 0;
    for (let x = Math.floor(t / 2); x > 0; x = Math.floor(x / 2)) factorialValuation += x;
    const Bt = t + factorialValuation;
    const sum = (N: number, J: number, direction: number) => {
      let choose = 1n,
        total = 1n,
        power = 1n;
      for (let j = 1; j <= J; j++) {
        choose = (choose * BigInt(N - j + 1)) / BigInt(j);
        power *= BigInt(direction);
        total += choose * power;
        if (total.toString(2).length > r.maximumIntegerBits) throw new RangeError('Integer bound');
      }
      return total;
    };
    const lc = sum(2 * k, Math.min(a, 2 * k), 1),
      pc = sum(n, 2 * t, 3);
    const ceil = (x: bigint) => {
      const q = x.toString(2).length - 1;
      return 1n << BigInt(q) === x ? q : q + 1;
    };
    const logical = ceil(lc);
    if (
      c.correctionRadius !== t ||
      c.singleSignArithmeticBound !== Bt ||
      c.logicalPackingCount !== String(lc) ||
      c.allPauliDifferenceCount !== String(pc) ||
      c.unrestrictedMeasurementOnlyExistenceUpper !== Math.min(n - k, ceil(pc))
    )
      return fail('counting or arithmetic scalar mismatch');
    let chosen: typeof c.lowestCostNotExcluded = null;
    for (let M = 0; M < c.rows.length; M++) {
      const row = c.rows[M]!,
        hist = M <= ceil(BigInt(d)) ? 2 ** M : Infinity,
        T = row.minimumMagicNecessary;
      const one = 2 * t + (hist <= t ? k : hist < d ? Math.ceil(k / 2) : 0),
        cover =
          2 * t +
          (hist <= t
            ? Math.max(0, 2 * k - hist + 1)
            : hist < d
              ? Math.max(0, k - hist / 2 + 1)
              : 0);
      const arithmetic = M < Bt ? 2 * (Bt - M) + 1 : 0,
        weight = r.effectiveWeightCaps
          ? Math.max(
              0,
              Math.ceil(
                (2 * (k + d + t - 1) - r.effectiveWeightCaps.measurements * M) /
                  r.effectiveWeightCaps.magic,
              ),
            )
          : 0;
      if (
        row.measurements !== M ||
        !valid(T, 0, 10000000) ||
        row.theoremOneTotalLower !== one ||
        row.coveringTotalLower !== cover ||
        row.logicalPackingTotalLower !== logical ||
        row.arithmeticMagicLower !== arithmetic ||
        row.effectiveWeightMagicLower !== weight
      )
        return fail('bound row mismatch');
      const necessary = (x: number) =>
        x >= 0 &&
        M + x >= one &&
        M + x >= cover &&
        M + x >= logical &&
        M + Math.floor(Math.max(x - 1, 0) / 2) >= Bt &&
        (!r.effectiveWeightCaps ||
          r.effectiveWeightCaps.measurements * M + r.effectiveWeightCaps.magic * x >=
            2 * (k + d + t - 1));
      if (
        !necessary(T) ||
        necessary(T - 1) ||
        row.notExcludedByTheseNecessaryBounds !== T <= r.maximumNativeMagicGates ||
        row.necessaryCostLower !== M * r.measurementCost + T * r.magicCost
      )
        return fail('claimed minimal magic count does not match inequalities');
      if (
        row.notExcludedByTheseNecessaryBounds &&
        (!chosen ||
          row.necessaryCostLower < chosen.necessaryCostLower ||
          (row.necessaryCostLower === chosen.necessaryCostLower &&
            row.measurements < chosen.measurements))
      )
        chosen = row;
    }
    if (
      JSON.stringify(chosen) !== JSON.stringify(c.lowestCostNotExcluded) ||
      !Object.is(
        p.status,
        chosen === null
          ? 'QEC-resource-menu-excluded-by-finite-necessary-bounds'
          : 'QEC-resource-menu-not-excluded-by-finite-necessary-bounds',
      )
    )
      return fail('cost summary mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-QEC-measurement-magic-resource-envelope' as const,
      certificate: {
        artifactDigest,
        verifiedRows: c.rows.length,
        excludedByNecessaryBounds: chosen === null,
        physicalDecoderEstablished: false as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid envelope');
  }
}
