import { createHash } from 'node:crypto';
import {
  certifyHeraldRateConfidence,
  type HeraldRateConfidenceRequest,
} from './independent-herald-rate-confidence.js';
import {
  certifyExactSyndromeBlockDeadline,
  type ExactSyndromeBlockDeadlineRequest,
} from './exact-syndrome-block-deadline.js';
export interface ConfidenceBoundSyndromeDeadlineRequest {
  readonly confidence: HeraldRateConfidenceRequest;
  readonly schedule: Omit<ExactSyndromeBlockDeadlineRequest, 'profiles'>;
  readonly buffers: ReadonlyArray<{ readonly checkId: string; readonly bufferSlots: number }>;
}
/** Substitute simultaneous lower trial-rate endpoints into the exact
 * monotone acquisition/robust-block CDF model. Conditional on the declared
 * fixed-n sampling and network assumptions, the selected deadline lower
 * bound inherits the family confidence; no extra claim of device validity. */
export function certifyConfidenceBoundSyndromeDeadline(
  input: ConfidenceBoundSyndromeDeadlineRequest,
) {
  const r = structuredClone(input),
    scope =
      'conditional-simultaneous-rate-confidence-to-declared-monotone-syndrome-deadline-bound-not-device-validation' as const;
  if (r.buffers.length > 64 || r.schedule.checks.length > 64 || r.confidence.profiles.length > 64)
    throw new RangeError('Invalid bounded confidence syndrome profile population');
  const buffers = new Map<string, number>();
  for (const row of r.buffers) {
    if (
      typeof row.checkId !== 'string' ||
      !row.checkId.trim() ||
      buffers.has(row.checkId) ||
      !Number.isSafeInteger(row.bufferSlots) ||
      row.bufferSlots < 0 ||
      row.bufferSlots > 128
    )
      throw new RangeError('Invalid or duplicate confidence-bound syndrome buffer');
    buffers.set(row.checkId, row.bufferSlots);
  }
  const checkIds = new Set(r.schedule.checks.map((c) => c.id)),
    profileIds = new Set(r.confidence.profiles.map((p) => p.checkId));
  if (
    checkIds.size !== r.schedule.checks.length ||
    buffers.size !== checkIds.size ||
    profileIds.size !== checkIds.size ||
    [...checkIds].some((id) => !buffers.has(id) || !profileIds.has(id))
  )
    throw new RangeError('Incomplete or mismatched confidence-bound syndrome profile population');
  const confidence = certifyHeraldRateConfidence(r.confidence);
  if (confidence.certificate === null)
    return { status: 'rate-confidence-withheld' as const, scope, certificate: null };
  const profiles = confidence.certificate.rows.map((p) => ({
    checkId: p.checkId,
    trialProbability: p.lowerRate,
    bufferSlots: buffers.get(p.checkId)!,
  }));
  const schedule = certifyExactSyndromeBlockDeadline({ ...r.schedule, profiles });
  if (schedule.certificate === null)
    return { status: 'deadline-proof-withheld' as const, scope, certificate: null };
  return {
    status: 'certified-conditional-deadline-lower-bound' as const,
    scope,
    certificate: {
      requestDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      rateConfidence: confidence.certificate,
      lowerRateProfiles: profiles,
      deadline: schedule.certificate,
      simultaneousConfidenceLower: confidence.certificate.simultaneousConfidenceLower,
      meetsDeclaredTarget: schedule.certificate.meetsDeclaredTarget,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
