import {
  certifyMagicRmAdmission,
  type CertifiedMagicRmAdmissionRequest,
} from './certified-magic-rm-admission.js';

type Lowering = CertifiedMagicRmAdmissionRequest['lowering'];
type Profiles = CertifiedMagicRmAdmissionRequest['cohort']['factoryInputProfiles'];
export interface CertifiedMagicRmCohortSelectionRequest {
  readonly lowering: Omit<Lowering, 'supply'> & {
    readonly supply: Omit<Lowering['supply'], 'factories'>;
  };
  readonly cohort: Omit<CertifiedMagicRmAdmissionRequest['cohort'], 'factoryInputProfiles'>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly resourceCost: number;
    readonly profiles: Profiles;
  }>;
  readonly maxCandidateChecks: number;
  readonly maxWorkPerCandidate: number;
  readonly maxTotalWork: number;
}

/** Minimize explicitly declared cost within the finite candidate list.
 * A lower-cost unresolved proof blocks a minimum claim; do not confuse
 * failed proof work with physical or mathematical infeasibility. */
export function selectCertifiedMagicRmCohort(input: CertifiedMagicRmCohortSelectionRequest) {
  const r = structuredClone(input),
    ids = new Set<string>();
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !safe(r.candidates.length, 1, 64) ||
    !safe(r.maxCandidateChecks, 1, 64) ||
    !safe(r.maxWorkPerCandidate, 1, 200000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded RM cohort selection');
  for (const c of r.candidates) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      ids.has(c.id) ||
      !safe(c.resourceCost, 0, 1000000000) ||
      !safe(c.profiles.length, 1, 32)
    )
      throw new RangeError('Invalid declared RM factory candidate');
    ids.add(c.id);
  }
  const sorted = [...r.candidates].sort(
    (a, b) =>
      a.resourceCost - b.resourceCost ||
      a.profiles.length - b.profiles.length ||
      a.id.localeCompare(b.id),
  );
  const scope =
    'minimum-declared-rm-cohort-resource-cost-over-finite-candidate-list-not-global-hardware-optimum' as const;
  const checked = [];
  let work = 0;
  for (const c of sorted) {
    if (checked.length === r.maxCandidateChecks || r.maxWorkPerCandidate > r.maxTotalWork - work)
      return {
        status: 'candidate-search-budget-exhausted' as const,
        scope,
        checked,
        work,
        selected: null,
      };
    work += r.maxWorkPerCandidate;
    const result = certifyMagicRmAdmission({
      lowering: { ...r.lowering, supply: { ...r.lowering.supply, factories: c.profiles.length } },
      cohort: { ...r.cohort, factoryInputProfiles: c.profiles },
      maxTotalWork: r.maxWorkPerCandidate,
    });
    checked.push({
      id: c.id,
      resourceCost: c.resourceCost,
      factories: c.profiles.length,
      status: result.status,
      lower:
        'probabilityDeadlinesAndNoConsumedLogicalErrorLower' in result
          ? result.probabilityDeadlinesAndNoConsumedLogicalErrorLower
          : null,
    });
    if (
      result.status === 'declared-symbolic-rm-deadline-quality-admitted' ||
      result.status === 'no-magic-demand'
    )
      return {
        status: 'minimum-declared-cost-certified' as const,
        scope,
        checked,
        work,
        selected: { id: c.id, resourceCost: c.resourceCost, result },
      };
    if (result.status !== 'declared-symbolic-rm-deadline-quality-not-admitted')
      return {
        status: 'lower-cost-candidate-unresolved' as const,
        scope,
        checked,
        work,
        selected: null,
      };
  }
  return {
    status: 'no-declared-candidate-admitted' as const,
    scope,
    checked,
    work,
    selected: null,
  };
}
