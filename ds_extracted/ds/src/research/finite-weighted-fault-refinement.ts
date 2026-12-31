import { createHash } from 'node:crypto';
import {
  certifyFiniteWeightedUndetectedFaultProfile,
  type FiniteWeightedFaultProfileRequest,
  type FiniteWeightedFaultCostRow,
} from './finite-weighted-undetected-fault-profile.js';
import { verifyFiniteWeightedUndetectedFaultProfile } from './finite-weighted-undetected-fault-profile-replay.js';
export interface FiniteWeightedFaultRefinementRequest {
  readonly candidate: {
    readonly declaredIdealMapDigest: string;
    readonly orderedEffectIds: readonly string[];
    readonly profile: FiniteWeightedFaultProfileRequest;
  };
  readonly specification: {
    readonly declaredIdealMapDigest: string;
    readonly orderedEffectIds: readonly string[];
    readonly profile: FiniteWeightedFaultProfileRequest;
  };
  /** Strictly below this cost, null = all thresholds. */
  readonly exclusiveWeightThreshold: number | string | null;
}
/** Direction is candidate <= specification: every undetected candidate
 * effect below the threshold has a specification witness at no greater
 * minimum cost. No claim that declared ideal digests prove ZX equality. */
export function certifyFiniteWeightedFaultRefinement(input: FiniteWeightedFaultRefinementRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-common-ideal-effect-schema-weighted-undetected-fault-refinement' as const,
    valid = (v: FiniteWeightedFaultRefinementRequest['candidate']) =>
      /^[0-9a-f]{64}$/.test(v.declaredIdealMapDigest) &&
      v.orderedEffectIds.length === v.profile.effectBitCount &&
      new Set(v.orderedEffectIds).size === v.orderedEffectIds.length &&
      v.orderedEffectIds.every((x) => typeof x === 'string' && x.trim().length > 0),
    integer = (x: number | string) => {
      if (typeof x === 'number') {
        if (!Number.isSafeInteger(x) || x < 1)
          throw new RangeError('Invalid exclusive weight threshold');
        return BigInt(x);
      }
      if (typeof x !== 'string' || x.length > 64 || !/^[1-9][0-9]*$/.test(x))
        throw new RangeError('Invalid exclusive weight threshold');
      return BigInt(x);
    };
  if (!valid(r.candidate) || !valid(r.specification))
    throw new RangeError('Invalid original declared ideal and effect schema');
  const threshold =
    r.exclusiveWeightThreshold === null ? null : integer(r.exclusiveWeightThreshold);
  for (const model of [r.candidate, r.specification])
    if (
      model.profile.exclusiveProfileWeightThreshold != null &&
      (threshold === null || integer(model.profile.exclusiveProfileWeightThreshold) < threshold)
    )
      return {
        status: 'weighted-fault-refinement-profile-threshold-withheld' as const,
        scope,
        certificate: null,
      };
  if (
    r.candidate.declaredIdealMapDigest !== r.specification.declaredIdealMapDigest ||
    JSON.stringify(r.candidate.orderedEffectIds) !==
      JSON.stringify(r.specification.orderedEffectIds)
  )
    return {
      status: 'weighted-fault-refinement-declared-ideal-or-effect-schema-withheld' as const,
      scope,
      certificate: null,
    };
  const candidate = certifyFiniteWeightedUndetectedFaultProfile(r.candidate.profile),
    candidateReplay = verifyFiniteWeightedUndetectedFaultProfile(r.candidate.profile, candidate),
    specification = certifyFiniteWeightedUndetectedFaultProfile(r.specification.profile),
    specificationReplay = verifyFiniteWeightedUndetectedFaultProfile(
      r.specification.profile,
      specification,
    );
  if (!candidateReplay.certificate || !specificationReplay.certificate)
    return {
      status: 'weighted-fault-refinement-original-profile-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const compare = (
    source: readonly FiniteWeightedFaultCostRow[],
    target: readonly FiniteWeightedFaultCostRow[],
  ) => {
    const map = new Map(target.map((x) => [x.effect, x])),
      eligible = source.filter((x) => threshold === null || BigInt(x.minimumWeight) < threshold),
      failures = eligible.filter((x) => {
        const y = map.get(x.effect);
        return !y || BigInt(y.minimumWeight) > BigInt(x.minimumWeight);
      }),
      first = failures[0],
      matched = first ? map.get(first.effect) : undefined;
    return {
      holds: failures.length === 0,
      checkedEffectCount: eligible.length,
      violationCount: failures.length,
      firstViolation: first
        ? {
            effect: first.effect,
            sourceMinimumWeight: first.minimumWeight,
            targetMinimumWeight: matched?.minimumWeight ?? null,
            sourceWitness: first.witness,
          }
        : null,
    };
  };
  const forward = compare(candidateReplay.certificate.rows, specificationReplay.certificate.rows),
    reverse = compare(specificationReplay.certificate.rows, candidateReplay.certificate.rows),
    certificate = {
      candidate,
      candidateReplay,
      specification,
      specificationReplay,
      exclusiveWeightThreshold: threshold === null ? null : String(threshold),
      candidateFaultBoundedBySpecification: forward,
      specificationFaultBoundedByCandidate: reverse,
      faultEquivalentOnDeclaredModel: forward.holds && reverse.holds,
      declaredIdealMapIdentityComparedOnly: true as const,
      fullZXEquivalenceEstablished: false as const,
      physicalNoiseProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'certified-finite-weighted-fault-refinement' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
