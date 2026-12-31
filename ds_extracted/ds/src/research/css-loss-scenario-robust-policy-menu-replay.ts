import type {
  CssLossScenarioRobustPolicyMenuRequest,
  CssLossScenarioRobustPolicyMenuRow,
  selectCssLossScenarioRobustPolicyMenu,
} from './css-loss-scenario-robust-policy-menu.js';
import { verifyCssLossScenarioRobustPolicy } from './css-loss-scenario-robust-policy-replay.js';
export type CssLossScenarioRobustPolicyMenuReport = ReturnType<
  typeof selectCssLossScenarioRobustPolicyMenu
>;
export function verifyCssLossScenarioRobustPolicyMenu(
  input: CssLossScenarioRobustPolicyMenuRequest,
  claimed: CssLossScenarioRobustPolicyMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.candidates.length, 1, 12) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => !x.id) ||
    !safe(r.maximumMenuDeclaredRegions, 1, 460800000) ||
    !safe(r.maximumMenuDeclaredRankWork, 1, 230400000000) ||
    r.candidates.length * r.model.maximumDeclaredProofRegions > r.maximumMenuDeclaredRegions ||
    r.candidates.length * r.model.maximumDeclaredRankWork > r.maximumMenuDeclaredRankWork
  )
    throw new RangeError('Invalid bounded robust CSS loss policy menu replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    !Object.is(c.scope, 'best-proved-robust-guarantee-mass-among-declared-policy-menu') ||
    !Object.is(c.hardwareExecuted, false) ||
    c.denominator !== r.model.denominator ||
    p.evidence.length !== r.candidates.length
  )
    return mismatch('robust declared policy population or scope differs');
  const rows: CssLossScenarioRobustPolicyMenuRow[] = [];
  for (const [i, x] of r.candidates.entries()) {
    const e = p.evidence[i]!;
    if (e.id !== x.id) return mismatch('original robust policy candidate identity differs');
    const v = verifyCssLossScenarioRobustPolicy(
      { policy: { ...r.model, policy: x.policy }, probabilityBox: r.probabilityBox },
      e.proof,
    );
    if (!v.certificate || JSON.stringify(v) !== JSON.stringify(e.replay))
      return mismatch('independent robust policy guarantee bracket differs');
    rows.push({
      id: x.id,
      lowerNumerator: v.certificate.robustSuccessLowerNumerator,
      upperNumerator: v.certificate.robustSuccessUpperNumerator,
    });
  }
  rows.sort(
    (a, b) =>
      b.lowerNumerator - a.lowerNumerator ||
      a.upperNumerator - a.lowerNumerator - (b.upperNumerator - b.lowerNumerator) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const chosen = rows[0]!.lowerNumerator >= r.model.minimumSuccessNumerator ? rows[0]! : null;
  if (
    JSON.stringify(rows) !== JSON.stringify(c.rows) ||
    JSON.stringify(chosen) !== JSON.stringify(c.selected) ||
    p.status !==
      (chosen
        ? 'selected-certified-robust-css-loss-policy'
        : 'no-certified-robust-css-loss-policy-in-menu')
  )
    return mismatch('independent robust policy ranking or chance admission differs');
  return {
    status: 'verified-css-loss-scenario-robust-policy-menu' as const,
    certificate: {
      selected: chosen,
      denominator: r.model.denominator,
      hardwareExecuted: false as const,
    },
  };
}
