import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyHunterJointShotConfidence,
  type HunterJointShotConfidenceRequest,
} from './hunter-joint-shot-confidence.js';
import { verifyHunterJointShotConfidence } from './hunter-joint-shot-confidence-replay.js';
export interface HunterJointShotConfidenceProfileMenuRequest {
  readonly base: Omit<
    HunterJointShotConfidenceRequest,
    'selectedPairs' | 'alphaPerEndpoint' | 'maximumFamilyAlpha'
  >;
  readonly profiles: ReadonlyArray<{
    readonly id: string;
    readonly selectedPairs: HunterJointShotConfidenceRequest['selectedPairs'];
    readonly alphaPerEndpoint: HunterJointShotConfidenceRequest['alphaPerEndpoint'];
  }>;
  readonly maximumMenuAlpha: { readonly numerator: string; readonly denominator: string };
  readonly maximumProfiles: number;
  readonly maximumAggregateWork: number;
}
/** Compare a finite declared menu of confidence profiles on the same joint
 * shot cohort. Spend a shared Bonferroni budget across ALL profiles before
 * selecting the strongest valid risk bound; no data-dependent confidence reuse. */
export function certifyHunterJointShotConfidenceProfileMenu(
  input: HunterJointShotConfidenceProfileMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'conditional-joint-IID-shot-Hunter-profile-menu-simultaneous-confidence' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.profiles.length, 1, 32) ||
    !safe(r.maximumProfiles, 1, 32) ||
    !safe(r.maximumAggregateWork, 1, 100000000) ||
    new Set(r.profiles.map((x) => x.id)).size !== r.profiles.length ||
    r.profiles.some((x) => !x.id) ||
    !safe(r.base.maximumWork, 1, 5000000)
  )
    throw new RangeError('Invalid Hunter confidence profile menu');
  if (
    r.profiles.length > r.maximumProfiles ||
    r.profiles.length * r.base.maximumWork > r.maximumAggregateWork
  )
    return { status: 'Hunter-profile-aggregate-work-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(4096),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    target = f(r.maximumMenuAlpha);
  if (target.n <= 0n || target.n >= target.d)
    throw new RangeError('Invalid Hunter profile family alpha');
  const allocations = r.profiles.map((x) =>
      A.scale(f(x.alphaPerEndpoint), BigInt(r.base.eventIds.length + x.selectedPairs.length)),
    ),
    sum = allocations.reduce(A.add, zero);
  if (allocations.some((x) => x.n <= 0n || x.n >= x.d) || cmp(sum, target) > 0n)
    throw new RangeError('Hunter confidence profile allocations exceed family alpha');
  const rows = [];
  let best: { id: string; upper: number } | null = null;
  for (const [i, x] of r.profiles.entries()) {
    const request = {
        ...r.base,
        selectedPairs: x.selectedPairs,
        alphaPerEndpoint: x.alphaPerEndpoint,
        maximumFamilyAlpha: serializeSignedRational(allocations[i]!),
      },
      proof = certifyHunterJointShotConfidence(request),
      replay = verifyHunterJointShotConfidence(request, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'Hunter-profile-confidence-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const upper = replay.certificate.hunterUpperUnits;
    if (!best || upper < best.upper) best = { id: x.id, upper };
    rows.push({ id: x.id, proof, replay });
  }
  if (!best) throw new Error('complete confidence profile population invariant');
  return {
    status: 'certified-Hunter-joint-shot-profile-menu' as const,
    scope,
    certificate: {
      rows,
      selectedProfileId: best.id,
      strongestHunterUpperUnits: best.upper,
      denominator: 2 ** r.base.gridBits,
      simultaneousMenuConfidenceLower: serializeSignedRational(A.sub(one, sum)),
      targetEstablished: best.upper <= r.base.targetRiskUpperUnits,
      profileSelectionCoveredByFamilyAllocation: true as const,
      physicalShotProvenanceAuthenticated: false as const,
      hardwareExecuted: false as const,
    },
  };
}
