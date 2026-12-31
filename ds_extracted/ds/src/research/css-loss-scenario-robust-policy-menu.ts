import {
  certifyCssLossScenarioRobustPolicy,
  type CssLossScenarioRobustPolicyRequest,
} from './css-loss-scenario-robust-policy.js';
import {
  verifyCssLossScenarioRobustPolicy,
  type CssLossScenarioRobustPolicyReport,
} from './css-loss-scenario-robust-policy-replay.js';
import type { CssLossScenarioPolicyAdmissionRequest } from './css-loss-scenario-policy-admission.js';
export interface CssLossScenarioRobustPolicyMenuRequest {
  readonly model: Omit<CssLossScenarioPolicyAdmissionRequest, 'policy'>;
  readonly probabilityBox: CssLossScenarioRobustPolicyRequest['probabilityBox'];
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly policy: CssLossScenarioPolicyAdmissionRequest['policy'];
  }>;
  readonly maximumMenuDeclaredRegions: number;
  readonly maximumMenuDeclaredRankWork: number;
}
export interface CssLossScenarioRobustPolicyMenuRow {
  readonly id: string;
  readonly lowerNumerator: number;
  readonly upperNumerator: number;
}
/** Best independently proved robust lower guarantee mass over a declared
 * finite policy menu; secondary objective narrower robust bracket, stable ID. */
export function selectCssLossScenarioRobustPolicyMenu(
  input: CssLossScenarioRobustPolicyMenuRequest,
) {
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
    throw new RangeError('Invalid bounded robust CSS loss policy menu');
  const rows: CssLossScenarioRobustPolicyMenuRow[] = [],
    evidence: Array<{
      id: string;
      proof: CssLossScenarioRobustPolicyReport;
      replay: ReturnType<typeof verifyCssLossScenarioRobustPolicy>;
    }> = [];
  for (const c of r.candidates) {
    const request = { policy: { ...r.model, policy: c.policy }, probabilityBox: r.probabilityBox },
      proof = certifyCssLossScenarioRobustPolicy(request),
      replay = verifyCssLossScenarioRobustPolicy(request, proof);
    evidence.push({ id: c.id, proof, replay });
    if (!replay.certificate)
      return {
        status: 'robust-css-loss-policy-menu-withheld' as const,
        evidence,
        certificate: null,
      };
    rows.push({
      id: c.id,
      lowerNumerator: replay.certificate.robustSuccessLowerNumerator,
      upperNumerator: replay.certificate.robustSuccessUpperNumerator,
    });
  }
  rows.sort(
    (a, b) =>
      b.lowerNumerator - a.lowerNumerator ||
      a.upperNumerator - a.lowerNumerator - (b.upperNumerator - b.lowerNumerator) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const chosen = rows[0]!.lowerNumerator >= r.model.minimumSuccessNumerator ? rows[0]! : null;
  return {
    status: chosen
      ? ('selected-certified-robust-css-loss-policy' as const)
      : ('no-certified-robust-css-loss-policy-in-menu' as const),
    evidence,
    certificate: {
      denominator: r.model.denominator,
      rows,
      selected: chosen,
      hardwareExecuted: false as const,
      scope: 'best-proved-robust-guarantee-mass-among-declared-policy-menu' as const,
    },
  };
}
