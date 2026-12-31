import type {
  CssLossScenarioPolicyMenuRequest,
  CssLossScenarioPolicyMenuRow,
  selectCssLossScenarioPolicyMenu,
} from './css-loss-scenario-policy-menu.js';
import { verifyCssLossScenarioPolicyAdmission } from './css-loss-scenario-policy-admission-replay.js';
export type CssLossScenarioPolicyMenuReport = ReturnType<typeof selectCssLossScenarioPolicyMenu>;
/** Independently replay every declared policy and compare certified success
 * lower mass/unresolved tie-break, no search over an undeclared policy space. */
export function verifyCssLossScenarioPolicyMenu(
  input: CssLossScenarioPolicyMenuRequest,
  claimed: CssLossScenarioPolicyMenuReport,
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
    throw new RangeError('Invalid bounded loss scenario menu replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate;
  if (
    !Object.is(
      c.scope,
      'best-proved-success-mass-among-declared-policy-menu-not-optimal-unseen-policy',
    ) ||
    !Object.is(c.hardwareExecuted, false) ||
    c.denominator !== r.model.denominator ||
    p.evidence.length !== r.candidates.length
  )
    return mismatch('declared policy menu scope or population differs');
  const rows: CssLossScenarioPolicyMenuRow[] = [];
  for (const [i, x] of r.candidates.entries()) {
    const e = p.evidence[i]!;
    if (e.id !== x.id) return mismatch('original policy candidate identity differs');
    const v = verifyCssLossScenarioPolicyAdmission({ ...r.model, policy: x.policy }, e.proof);
    if (!v.certificate || JSON.stringify(v) !== JSON.stringify(e.replay))
      return mismatch('independent scenario policy evidence differs');
    const a = v.certificate;
    rows.push({
      id: x.id,
      lowerNumerator: a.successLowerNumerator,
      upperNumerator: a.successUpperNumerator,
      unresolvedNumerator: a.unresolvedNumerator,
    });
  }
  rows.sort(
    (a, b) =>
      b.lowerNumerator - a.lowerNumerator ||
      a.unresolvedNumerator - b.unresolvedNumerator ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const selected = rows[0]!.lowerNumerator >= r.model.minimumSuccessNumerator ? rows[0]! : null;
  if (
    JSON.stringify(rows) !== JSON.stringify(c.rows) ||
    JSON.stringify(selected) !== JSON.stringify(c.selected) ||
    p.status !==
      (selected
        ? 'selected-certified-css-loss-scenario-policy'
        : 'no-certified-css-loss-scenario-policy-in-menu')
  )
    return mismatch('independent policy menu ranking or chance admission differs');
  return {
    status: 'verified-css-loss-scenario-policy-menu' as const,
    certificate: { selected, denominator: r.model.denominator, hardwareExecuted: false as const },
  };
}
