import {
  certifyMagicRmAdmission,
  type CertifiedMagicRmAdmissionRequest,
} from './certified-magic-rm-admission.js';
import {
  certifyMagicRmExactAdmission,
  type CertifiedMagicRmExactAdmissionRequest,
} from './certified-magic-rm-exact-admission.js';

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
type Candidate = CertifiedMagicRmCohortSelectionRequest['candidates'][number];
type ResultStatus = { status: string };
type Decision = 'admitted' | 'rejected' | 'unresolved';
type Fraction = { numerator: string; denominator: string };
function selectDeclaredRmCohort<T extends ResultStatus, S extends string>(
  r: CertifiedMagicRmCohortSelectionRequest,
  scope: S,
  evaluate: (c: Candidate) => T,
  decide: (result: T) => Decision,
  probability: (result: T) => Fraction | null,
) {
  const ids = new Set<string>();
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
    const result = evaluate(c),
      decision = decide(result);
    checked.push({
      id: c.id,
      resourceCost: c.resourceCost,
      factories: c.profiles.length,
      status: result.status,
      lower: probability(result),
    });
    if (decision === 'admitted')
      return {
        status: 'minimum-declared-cost-certified' as const,
        scope,
        checked,
        work,
        selected: { id: c.id, resourceCost: c.resourceCost, result },
      };
    if (decision === 'unresolved')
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

/** Conservative declared joint lower-bound cohort selection. */
export function selectCertifiedMagicRmCohort(input: CertifiedMagicRmCohortSelectionRequest) {
  const r = structuredClone(input);
  return selectDeclaredRmCohort(
    r,
    'minimum-declared-rm-cohort-resource-cost-over-finite-candidate-list-not-global-hardware-optimum',
    (c) =>
      certifyMagicRmAdmission({
        lowering: { ...r.lowering, supply: { ...r.lowering.supply, factories: c.profiles.length } },
        cohort: { ...r.cohort, factoryInputProfiles: c.profiles },
        maxTotalWork: r.maxWorkPerCandidate,
      }),
    (v) =>
      v.status === 'declared-symbolic-rm-deadline-quality-admitted' ||
      v.status === 'no-magic-demand'
        ? 'admitted'
        : v.status === 'declared-symbolic-rm-deadline-quality-not-admitted'
          ? 'rejected'
          : 'unresolved',
    (v) =>
      'probabilityDeadlinesAndNoConsumedLogicalErrorLower' in v
        ? (v.probabilityDeadlinesAndNoConsumedLogicalErrorLower ?? null)
        : null,
  );
}

export interface CertifiedMagicRmExactCohortSelectionRequest extends Omit<
  CertifiedMagicRmCohortSelectionRequest,
  'cohort'
> {
  readonly cohort: Omit<CertifiedMagicRmExactAdmissionRequest['cohort'], 'factoryInputProfiles'>;
}

/** Explicit exact ordered small-cohort alternative: use the same cost
 * order and failure discipline, but require a complete exact joint census. */
export function selectCertifiedMagicRmExactCohort(
  input: CertifiedMagicRmExactCohortSelectionRequest,
) {
  const r = structuredClone(input);
  return selectDeclaredRmCohort(
    r,
    'minimum-declared-exact-ordered-rm-cohort-cost-not-global-hardware-optimum',
    (c) =>
      certifyMagicRmExactAdmission({
        lowering: { ...r.lowering, supply: { ...r.lowering.supply, factories: c.profiles.length } },
        cohort: { ...r.cohort, factoryInputProfiles: c.profiles },
        maxTotalWork: r.maxWorkPerCandidate,
      }),
    (v) =>
      v.status === 'exact-symbolic-rm-deadline-quality-admitted' || v.status === 'no-magic-demand'
        ? 'admitted'
        : v.status === 'exact-symbolic-rm-deadline-quality-not-admitted'
          ? 'rejected'
          : 'unresolved',
    (v) =>
      'probabilityDeadlinesAndNoConsumedLogicalError' in v
        ? (v.probabilityDeadlinesAndNoConsumedLogicalError ?? null)
        : null,
  );
}
