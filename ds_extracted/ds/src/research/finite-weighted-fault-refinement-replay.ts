import { createHash } from 'node:crypto';
import { verifyFiniteWeightedUndetectedFaultProfile } from './finite-weighted-undetected-fault-profile-replay.js';
import type { FiniteWeightedFaultCostRow } from './finite-weighted-undetected-fault-profile.js';
import type {
  FiniteWeightedFaultRefinementRequest,
  certifyFiniteWeightedFaultRefinement,
} from './finite-weighted-fault-refinement.js';
export type FiniteWeightedFaultRefinementReport = ReturnType<
  typeof certifyFiniteWeightedFaultRefinement
>;
export function verifyFiniteWeightedFaultRefinement(
  input: FiniteWeightedFaultRefinementRequest,
  claimed: FiniteWeightedFaultRefinementReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (v: FiniteWeightedFaultRefinementRequest['candidate']) =>
      /^[0-9a-f]{64}$/.test(v.declaredIdealMapDigest) &&
      v.orderedEffectIds.length === v.profile.effectBitCount &&
      new Set(v.orderedEffectIds).size === v.orderedEffectIds.length &&
      v.orderedEffectIds.every((x) => typeof x === 'string' && x.trim().length > 0);
    if (
      !valid(r.candidate) ||
      !valid(r.specification) ||
      r.candidate.declaredIdealMapDigest !== r.specification.declaredIdealMapDigest ||
      JSON.stringify(r.candidate.orderedEffectIds) !==
        JSON.stringify(r.specification.orderedEffectIds)
    )
      return mismatch('Original declared ideal or effect schema differs');
    const t = r.exclusiveWeightThreshold;
    if (
      t !== null &&
      (typeof t === 'number'
        ? !Number.isSafeInteger(t) || t < 1
        : typeof t !== 'string' || t.length > 64 || !/^[1-9][0-9]*$/.test(t))
    )
      return mismatch('Original exclusive cost threshold invalid');
    const threshold = t === null ? null : BigInt(t);
    for (const model of [r.candidate, r.specification])
      if (
        model.profile.exclusiveProfileWeightThreshold != null &&
        (threshold === null || BigInt(model.profile.exclusiveProfileWeightThreshold) < threshold)
      )
        return mismatch('Original profile threshold does not cover declared comparison');
    const candidateReplay = verifyFiniteWeightedUndetectedFaultProfile(
        r.candidate.profile,
        c.candidate,
      ),
      specificationReplay = verifyFiniteWeightedUndetectedFaultProfile(
        r.specification.profile,
        c.specification,
      );
    if (
      !candidateReplay.certificate ||
      !specificationReplay.certificate ||
      JSON.stringify(candidateReplay) !== JSON.stringify(c.candidateReplay) ||
      JSON.stringify(specificationReplay) !== JSON.stringify(c.specificationReplay)
    )
      return mismatch('Original independent undetected fault profiles differ');
    const compare = (
      source: readonly FiniteWeightedFaultCostRow[],
      target: readonly FiniteWeightedFaultCostRow[],
    ) => {
      let checkedEffectCount = 0,
        violationCount = 0,
        j = 0,
        firstViolation: null | {
          effect: string;
          sourceMinimumWeight: string;
          targetMinimumWeight: string | null;
          sourceWitness: FiniteWeightedFaultCostRow['witness'];
        } = null;
      for (const x of source) {
        if (threshold !== null && BigInt(x.minimumWeight) >= threshold) continue;
        checkedEffectCount++;
        while (j < target.length && target[j]!.effect < x.effect) j++;
        const y = target[j]?.effect === x.effect ? target[j] : undefined;
        if (!y || BigInt(y.minimumWeight) > BigInt(x.minimumWeight)) {
          violationCount++;
          firstViolation ??= {
            effect: x.effect,
            sourceMinimumWeight: x.minimumWeight,
            targetMinimumWeight: y?.minimumWeight ?? null,
            sourceWitness: x.witness,
          };
        }
      }
      return { holds: violationCount === 0, checkedEffectCount, violationCount, firstViolation };
    };
    const forward = compare(candidateReplay.certificate.rows, specificationReplay.certificate.rows),
      reverse = compare(specificationReplay.certificate.rows, candidateReplay.certificate.rows),
      expected = {
        candidate: c.candidate,
        candidateReplay,
        specification: c.specification,
        specificationReplay,
        exclusiveWeightThreshold: threshold === null ? null : String(threshold),
        candidateFaultBoundedBySpecification: forward,
        specificationFaultBoundedByCandidate: reverse,
        faultEquivalentOnDeclaredModel: forward.holds && reverse.holds,
        declaredIdealMapIdentityComparedOnly: true as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-finite-weighted-fault-refinement') ||
      !Object.is(
        p.scope,
        'finite-declared-common-ideal-effect-schema-weighted-undetected-fault-refinement',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original directional weighted fault refinement or witness differs');
    return {
      status: 'verified-finite-weighted-fault-refinement' as const,
      certificate: {
        artifactDigest: digest,
        candidateFaultBoundedBySpecification: forward,
        specificationFaultBoundedByCandidate: reverse,
        faultEquivalentOnDeclaredModel: expected.faultEquivalentOnDeclaredModel,
        declaredIdealMapIdentityComparedOnly: true as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
