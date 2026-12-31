import {
  certifyCssLossScenarioPolicyAdmission,
  type CssLossScenarioPolicyAdmissionRequest,
} from './css-loss-scenario-policy-admission.js';
import {
  verifyCssLossScenarioPolicyAdmission,
  type CssLossScenarioPolicyAdmissionReport,
} from './css-loss-scenario-policy-admission-replay.js';
export interface CssLossScenarioPolicyMenuRequest {
  readonly model: Omit<CssLossScenarioPolicyAdmissionRequest, 'policy'>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly policy: CssLossScenarioPolicyAdmissionRequest['policy'];
  }>;
  readonly maximumMenuDeclaredRegions: number;
  readonly maximumMenuDeclaredRankWork: number;
}
export interface CssLossScenarioPolicyMenuRow {
  readonly id: string;
  readonly lowerNumerator: number;
  readonly upperNumerator: number;
  readonly unresolvedNumerator: number;
}
/** Exact declared menu of nonanticipative policies. Rank by independently
 * proved success lower mass, then fewer unresolved mass units and stable ID.
 * This is not a claim of globally optimal unseen policy or true success rate. */
export function selectCssLossScenarioPolicyMenu(input: CssLossScenarioPolicyMenuRequest) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.candidates.length, 1, 12) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => !x.id) ||
    !safe(r.maximumMenuDeclaredRegions, 1, 460800000) ||
    !safe(r.maximumMenuDeclaredRankWork, 1, 230400000000) ||
    r.candidates.length * r.model.maximumDeclaredProofRegions > r.maximumMenuDeclaredRegions ||
    r.candidates.length * r.model.maximumDeclaredRankWork > r.maximumMenuDeclaredRankWork
  )
    throw new RangeError('Invalid bounded loss scenario policy menu');
  const rows: CssLossScenarioPolicyMenuRow[] = [],
    evidence: Array<{
      id: string;
      proof: CssLossScenarioPolicyAdmissionReport;
      replay: ReturnType<typeof verifyCssLossScenarioPolicyAdmission>;
    }> = [];
  for (const candidate of r.candidates) {
    const request = { ...r.model, policy: candidate.policy },
      proof = certifyCssLossScenarioPolicyAdmission(request),
      replay = verifyCssLossScenarioPolicyAdmission(request, proof);
    evidence.push({ id: candidate.id, proof, replay });
    if (!replay.certificate)
      return {
        status: 'css-loss-scenario-policy-menu-withheld' as const,
        evidence,
        certificate: null,
      };
    const c = replay.certificate;
    rows.push({
      id: candidate.id,
      lowerNumerator: c.successLowerNumerator,
      upperNumerator: c.successUpperNumerator,
      unresolvedNumerator: c.unresolvedNumerator,
    });
  }
  rows.sort(
    (a, b) =>
      b.lowerNumerator - a.lowerNumerator ||
      a.unresolvedNumerator - b.unresolvedNumerator ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const selected = rows[0]!.lowerNumerator >= r.model.minimumSuccessNumerator ? rows[0]! : null;
  return {
    status: selected
      ? ('selected-certified-css-loss-scenario-policy' as const)
      : ('no-certified-css-loss-scenario-policy-in-menu' as const),
    evidence,
    certificate: {
      denominator: r.model.denominator,
      rows,
      selected,
      hardwareExecuted: false as const,
      scope:
        'best-proved-success-mass-among-declared-policy-menu-not-optimal-unseen-policy' as const,
    },
  };
}
