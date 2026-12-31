import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyHunterJointShotConfidence } from './hunter-joint-shot-confidence-replay.js';
import type {
  HunterJointShotConfidenceProfileMenuRequest,
  certifyHunterJointShotConfidenceProfileMenu,
} from './hunter-joint-shot-confidence-profile-menu.js';
export type HunterJointShotConfidenceProfileMenuReport = ReturnType<
  typeof certifyHunterJointShotConfidenceProfileMenu
>;
/** Independently sum the shared profile-wise endpoint confidence allocations
 * and replay all profile risk proofs before selecting the tightest bound. */
export function verifyHunterJointShotConfidenceProfileMenu(
  input: HunterJointShotConfidenceProfileMenuRequest,
  claimed: HunterJointShotConfidenceProfileMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.profiles.length, 1, 32) ||
    !safe(r.maximumProfiles, 1, 32) ||
    !safe(r.maximumAggregateWork, 1, 100000000) ||
    new Set(r.profiles.map((x) => x.id)).size !== r.profiles.length ||
    r.profiles.some((x) => !x.id) ||
    !safe(r.base.maximumWork, 1, 5000000)
  )
    throw new RangeError('Invalid Hunter profile replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    A = boundedComplexRational(4096),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    target = f(r.maximumMenuAlpha);
  if (target.n <= 0n || target.n >= target.d)
    throw new RangeError('Invalid replay profile menu alpha');
  if (
    r.profiles.length > r.maximumProfiles ||
    r.profiles.length * r.base.maximumWork > r.maximumAggregateWork ||
    c.rows.length !== r.profiles.length
  )
    return mismatch('complete profile menu or work budget differs');
  let sum = zero,
    best: { id: string; upper: number } | null = null;
  for (const [i, x] of r.profiles.entries()) {
    const endpoint = f(x.alphaPerEndpoint),
      allocation = A.f(
        endpoint.n * BigInt(r.base.eventIds.length + x.selectedPairs.length),
        endpoint.d,
      );
    if (allocation.n <= 0n || allocation.n >= allocation.d)
      throw new RangeError('Invalid profile alpha allocation');
    sum = A.add(sum, allocation);
    if (sum.n * target.d > target.n * sum.d)
      throw new RangeError('Profile selection confidence budget exceeded');
    const row = c.rows[i]!,
      v = verifyHunterJointShotConfidence(
        {
          ...r.base,
          selectedPairs: x.selectedPairs,
          alphaPerEndpoint: x.alphaPerEndpoint,
          maximumFamilyAlpha: serializeSignedRational(allocation),
        },
        row.proof,
      );
    if (row.id !== x.id || !v.certificate || JSON.stringify(v) !== JSON.stringify(row.replay))
      return mismatch('member profile proof differs');
    if (!best || v.certificate.hunterUpperUnits < best.upper)
      best = { id: x.id, upper: v.certificate.hunterUpperUnits };
  }
  if (
    !best ||
    JSON.stringify([
      p.status,
      p.scope,
      c.selectedProfileId,
      c.strongestHunterUpperUnits,
      c.denominator,
      c.simultaneousMenuConfidenceLower,
      c.targetEstablished,
      c.profileSelectionCoveredByFamilyAllocation,
      c.physicalShotProvenanceAuthenticated,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        'certified-Hunter-joint-shot-profile-menu',
        'conditional-joint-IID-shot-Hunter-profile-menu-simultaneous-confidence',
        best.id,
        best.upper,
        2 ** r.base.gridBits,
        serializeSignedRational(A.sub(one, sum)),
        best.upper <= r.base.targetRiskUpperUnits,
        true,
        false,
        false,
      ])
  )
    return mismatch('selected profile or global confidence differs');
  return {
    status: 'verified-Hunter-joint-shot-profile-menu' as const,
    certificate: {
      selectedProfileId: best.id,
      strongestHunterUpperUnits: best.upper,
      simultaneousMenuConfidenceLower: serializeSignedRational(A.sub(one, sum)),
      hardwareExecuted: false as const,
    },
  };
}
