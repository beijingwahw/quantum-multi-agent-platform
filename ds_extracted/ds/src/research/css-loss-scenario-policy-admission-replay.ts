import { verifyCssLocatedErasureUnknownError } from './css-located-erasure-unknown-error-guarantee-replay.js';
import type {
  CssLossScenarioPolicyAdmissionRequest,
  certifyCssLossScenarioPolicyAdmission,
  CssLossScenarioPolicyEvidence,
} from './css-loss-scenario-policy-admission.js';
export type CssLossScenarioPolicyAdmissionReport = ReturnType<
  typeof certifyCssLossScenarioPolicyAdmission
>;
/** Independently reconstruct every original scenario's observed-state
 * decision path, persistent loss, resource cap and exact success mass. */
export function verifyCssLossScenarioPolicyAdmission(
  input: CssLossScenarioPolicyAdmissionRequest,
  claimed: CssLossScenarioPolicyAdmissionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  const valid = (xs: readonly number[]) =>
      new Set(xs).size === xs.length && xs.every((x) => safe(x, 0, n - 1)),
    canonical = (xs: readonly number[]) => [...xs].sort((a, b) => a - b),
    key = (i: number, x: readonly number[]) => i + ':' + canonical(x).join(',');
  if (
    !Object.is(r.assumption, 'finite-declared-scenarios-ideal-interround-recovery') ||
    !safe(n, 1, 16) ||
    !safe(g.maximumRegions, 1, 100000) ||
    !safe(g.maximumRankWork, 1, 50000000) ||
    !safe(r.scenarios.length, 1, 32) ||
    !safe(r.denominator, 1, 1000000) ||
    !safe(r.minimumSuccessNumerator, 0, r.denominator) ||
    new Set(r.scenarios.map((x) => x.id)).size !== r.scenarios.length ||
    r.scenarios.some(
      (s) =>
        !s.id ||
        !safe(s.weightNumerator, 0, r.denominator) ||
        !valid(s.initialErasures) ||
        !safe(s.rounds.length, 1, 12) ||
        new Set(s.rounds.map((x) => x.id)).size !== s.rounds.length ||
        s.rounds.some(
          (x) =>
            !x.id ||
            !valid(x.locatedLossEvents) ||
            !safe(x.maximumUnknownErrors, 0, 10) ||
            !safe(x.durationTicks, 0, Number.MAX_SAFE_INTEGER),
        ),
    ) ||
    !safe(r.policy.length, 1, 256) ||
    !safe(r.reloadTicksPerSlot, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTotalTicks, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumTotalReloads, 0, 192) ||
    !safe(r.maximumDeclaredProofRegions, 1, 38400000) ||
    !safe(r.maximumDeclaredRankWork, 1, 19200000000)
  )
    throw new RangeError('Invalid scenario policy replay model');
  if (r.scenarios.reduce((a, b) => a + b.weightNumerator, 0) !== r.denominator)
    throw new RangeError('Scenario replay weights do not sum to denominator');
  const horizon = r.scenarios[0]!.rounds.map((x) => x.id),
    totalRounds = r.scenarios.length * horizon.length;
  if (
    r.scenarios.some(
      (s) => JSON.stringify(s.rounds.map((x) => x.id)) !== JSON.stringify(horizon),
    ) ||
    totalRounds * g.maximumRegions > r.maximumDeclaredProofRegions ||
    totalRounds * g.maximumRankWork > r.maximumDeclaredRankWork
  )
    throw new RangeError('Scenario replay horizon or aggregate cap differs');
  const policy = new Map<string, readonly number[]>();
  for (const q of r.policy) {
    if (
      !safe(q.roundIndex, 0, horizon.length - 1) ||
      !valid(q.observedErasures) ||
      !valid(q.reload) ||
      q.reload.some((x) => !q.observedErasures.includes(x)) ||
      policy.has(key(q.roundIndex, q.observedErasures))
    )
      throw new RangeError('Invalid nonanticipative policy replay entry');
    policy.set(key(q.roundIndex, q.observedErasures), q.reload);
  }
  const c = p.certificate;
  if (
    !Object.is(
      c.scope,
      'finite-declared-scenario-mass-and-ideal-interround-guarantee-not-physical-error-rate',
    ) ||
    !Object.is(c.hardwareExecuted, false) ||
    c.denominator !== r.denominator ||
    c.evidence.length !== r.scenarios.length
  )
    return mismatch('original scenario population or scope differs');
  let success = 0,
    failure = 0,
    unresolved = 0;
  for (const [j, s] of r.scenarios.entries()) {
    const e = c.evidence[j]!;
    if (e.id !== s.id || e.weightNumerator !== s.weightNumerator)
      return mismatch('scenario identity or exact mass differs');
    let active = canonical(s.initialErasures),
      ticks = 0n,
      reloads = 0,
      processed = 0,
      classification: CssLossScenarioPolicyEvidence['classification'] = 'certified-success',
      reason = 'all declared rounds independently correctable';
    for (const [i, round] of s.rounds.entries()) {
      const before = active,
        reload = policy.get(key(i, before));
      if (!reload) {
        classification = 'unresolved';
        reason = 'missing observed-state policy entry';
        break;
      }
      active = canonical([
        ...new Set([...active.filter((x) => !reload.includes(x)), ...round.locatedLossEvents]),
      ]);
      reloads += reload.length;
      ticks += BigInt(reload.length) * BigInt(r.reloadTicksPerSlot) + BigInt(round.durationTicks);
      if (reloads > r.maximumTotalReloads || ticks > BigInt(r.maximumTotalTicks)) {
        classification = 'certified-failure';
        reason = 'declared reload or time budget exceeded';
        break;
      }
      const row = e.rows[processed++];
      if (
        row?.id !== round.id ||
        JSON.stringify(row.observedBefore) !== JSON.stringify(before) ||
        JSON.stringify(row.reload) !== JSON.stringify(reload) ||
        JSON.stringify(row.activeAfter) !== JSON.stringify(active) ||
        row.completionTick !== String(ticks)
      )
        return mismatch('independent nonanticipative scenario state or time ledger differs');
      const v = verifyCssLocatedErasureUnknownError(
        { ...g, locatedErasures: active, maximumUnknownErrors: round.maximumUnknownErrors },
        row.proof,
      );
      if (JSON.stringify(v) !== JSON.stringify(row.replay) || v.status === 'proof-mismatch')
        return mismatch('independent scenario round evidence differs');
      if (v.status === 'verified-css-located-erasure-counterexample-region') {
        classification = 'certified-failure';
        reason = 'independently verified counterexample to worst-case round guarantee';
        break;
      }
      if (v.status !== 'verified-css-located-erasure-unknown-error-guarantee') {
        classification = 'unresolved';
        reason = 'independent round proof withheld';
        break;
      }
    }
    if (e.rows.length !== processed || e.classification !== classification || e.reason !== reason)
      return mismatch('scenario terminal proof population or classification differs');
    if (classification === 'certified-success') success += s.weightNumerator;
    else if (classification === 'certified-failure') failure += s.weightNumerator;
    else unresolved += s.weightNumerator;
  }
  const upper = success + unresolved,
    status =
      success >= r.minimumSuccessNumerator
        ? 'certified-css-loss-scenario-policy-admitted'
        : upper < r.minimumSuccessNumerator
          ? 'certified-css-loss-scenario-policy-insufficient'
          : 'css-loss-scenario-policy-unresolved';
  if (
    p.status !== status ||
    c.successLowerNumerator !== success ||
    c.successUpperNumerator !== upper ||
    c.certifiedFailureNumerator !== failure ||
    c.unresolvedNumerator !== unresolved
  )
    return mismatch('independent finite scenario success mass bracket differs');
  return {
    status: 'verified-css-loss-scenario-policy-admission' as const,
    certificate: {
      admissionStatus: status,
      denominator: r.denominator,
      successLowerNumerator: success,
      successUpperNumerator: upper,
      certifiedFailureNumerator: failure,
      unresolvedNumerator: unresolved,
      hardwareExecuted: false as const,
    },
  };
}
