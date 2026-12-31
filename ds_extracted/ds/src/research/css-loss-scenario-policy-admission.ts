import {
  certifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorRequest,
} from './css-located-erasure-unknown-error-guarantee.js';
import {
  verifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorReport as ProofReport,
} from './css-located-erasure-unknown-error-guarantee-replay.js';
export interface CssLossScenarioPolicyAdmissionRequest {
  readonly geometry: Omit<
    CssLocatedErasureUnknownErrorRequest,
    'locatedErasures' | 'maximumUnknownErrors'
  >;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly weightNumerator: number;
    readonly initialErasures: readonly number[];
    readonly rounds: ReadonlyArray<{
      readonly id: string;
      readonly locatedLossEvents: readonly number[];
      readonly maximumUnknownErrors: number;
      readonly durationTicks: number;
    }>;
  }>;
  readonly denominator: number;
  readonly policy: ReadonlyArray<{
    readonly roundIndex: number;
    readonly observedErasures: readonly number[];
    readonly reload: readonly number[];
  }>;
  readonly assumption: 'finite-declared-scenarios-ideal-interround-recovery';
  readonly reloadTicksPerSlot: number;
  readonly maximumTotalTicks: number;
  readonly maximumTotalReloads: number;
  readonly minimumSuccessNumerator: number;
  readonly maximumDeclaredProofRegions: number;
  readonly maximumDeclaredRankWork: number;
}
export interface CssLossScenarioPolicyRoundEvidence {
  readonly id: string;
  readonly observedBefore: readonly number[];
  readonly reload: readonly number[];
  readonly activeAfter: readonly number[];
  readonly completionTick: string;
  readonly proof: ProofReport;
  readonly replay: ReturnType<typeof verifyCssLocatedErasureUnknownError>;
}
export interface CssLossScenarioPolicyEvidence {
  readonly id: string;
  readonly weightNumerator: number;
  readonly classification: 'certified-success' | 'certified-failure' | 'unresolved';
  readonly reason: string;
  readonly rows: readonly CssLossScenarioPolicyRoundEvidence[];
}
/** Chance bracket over finite declared correlated loss scenarios. The same
 * policy maps only observed erasure state and round, never future outcomes.
 * Geometry counterexample proves failure of the worst-case guarantee;
 * incomplete proof contributes only to the unresolved mass. */
export function certifyCssLossScenarioPolicyAdmission(
  input: CssLossScenarioPolicyAdmissionRequest,
) {
  const r = structuredClone(input),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const sites = (xs: readonly number[]) =>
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
        !sites(s.initialErasures) ||
        !safe(s.rounds.length, 1, 12) ||
        new Set(s.rounds.map((x) => x.id)).size !== s.rounds.length ||
        s.rounds.some(
          (x) =>
            !x.id ||
            !sites(x.locatedLossEvents) ||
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
    throw new RangeError('Invalid bounded finite CSS loss scenario policy');
  if (r.scenarios.reduce((a, b) => a + b.weightNumerator, 0) !== r.denominator)
    throw new RangeError('Declared scenario weights do not sum to common denominator');
  const horizon = r.scenarios[0]!.rounds.map((x) => x.id);
  if (
    r.scenarios.some((s) => JSON.stringify(s.rounds.map((x) => x.id)) !== JSON.stringify(horizon))
  )
    throw new RangeError('Unmatched scenario round horizon');
  const totalRounds = r.scenarios.length * horizon.length;
  if (
    totalRounds * g.maximumRegions > r.maximumDeclaredProofRegions ||
    totalRounds * g.maximumRankWork > r.maximumDeclaredRankWork
  )
    throw new RangeError('Declared aggregate scenario proof resource cap exceeded');
  const policy = new Map<string, readonly number[]>();
  for (const q of r.policy) {
    if (
      !safe(q.roundIndex, 0, horizon.length - 1) ||
      !sites(q.observedErasures) ||
      !sites(q.reload) ||
      q.reload.some((x) => !q.observedErasures.includes(x)) ||
      policy.has(key(q.roundIndex, q.observedErasures))
    )
      throw new RangeError('Invalid nonanticipative loss policy entry');
    policy.set(key(q.roundIndex, q.observedErasures), q.reload);
  }
  const evidence: CssLossScenarioPolicyEvidence[] = [];
  let success = 0,
    failure = 0,
    unresolved = 0;
  for (const scenario of r.scenarios) {
    const active = new Set(scenario.initialErasures),
      rows: CssLossScenarioPolicyRoundEvidence[] = [];
    let ticks = 0n,
      reloads = 0;
    let classification: CssLossScenarioPolicyEvidence['classification'] = 'certified-success',
      reason = 'all declared rounds independently correctable';
    for (const [i, round] of scenario.rounds.entries()) {
      const before = canonical([...active]),
        reload = policy.get(key(i, before));
      if (!reload) {
        classification = 'unresolved';
        reason = 'missing observed-state policy entry';
        break;
      }
      for (const q of reload) active.delete(q);
      for (const q of round.locatedLossEvents) active.add(q); // repeated reports do not double-count loss
      reloads += reload.length;
      ticks += BigInt(reload.length) * BigInt(r.reloadTicksPerSlot) + BigInt(round.durationTicks);
      if (reloads > r.maximumTotalReloads || ticks > BigInt(r.maximumTotalTicks)) {
        classification = 'certified-failure';
        reason = 'declared reload or time budget exceeded';
        break;
      }
      const after = canonical([...active]),
        request = {
          ...g,
          locatedErasures: after,
          maximumUnknownErrors: round.maximumUnknownErrors,
        };
      const proof = certifyCssLocatedErasureUnknownError(request),
        replay = verifyCssLocatedErasureUnknownError(request, proof);
      rows.push({
        id: round.id,
        observedBefore: before,
        reload: [...reload],
        activeAfter: after,
        completionTick: String(ticks),
        proof,
        replay,
      });
      if (replay.status === 'verified-css-located-erasure-counterexample-region') {
        classification = 'certified-failure';
        reason = 'independently verified counterexample to worst-case round guarantee';
        break;
      }
      if (replay.status !== 'verified-css-located-erasure-unknown-error-guarantee') {
        classification = 'unresolved';
        reason = 'independent round proof withheld';
        break;
      }
    }
    if (classification === 'certified-success') success += scenario.weightNumerator;
    else if (classification === 'certified-failure') failure += scenario.weightNumerator;
    else unresolved += scenario.weightNumerator;
    evidence.push({
      id: scenario.id,
      weightNumerator: scenario.weightNumerator,
      classification,
      reason,
      rows,
    });
  }
  const lower = success,
    upper = success + unresolved;
  return {
    status:
      lower >= r.minimumSuccessNumerator
        ? ('certified-css-loss-scenario-policy-admitted' as const)
        : upper < r.minimumSuccessNumerator
          ? ('certified-css-loss-scenario-policy-insufficient' as const)
          : ('css-loss-scenario-policy-unresolved' as const),
    certificate: {
      denominator: r.denominator,
      successLowerNumerator: lower,
      successUpperNumerator: upper,
      certifiedFailureNumerator: failure,
      unresolvedNumerator: unresolved,
      evidence,
      hardwareExecuted: false as const,
      scope:
        'finite-declared-scenario-mass-and-ideal-interround-guarantee-not-physical-error-rate' as const,
    },
  };
}
