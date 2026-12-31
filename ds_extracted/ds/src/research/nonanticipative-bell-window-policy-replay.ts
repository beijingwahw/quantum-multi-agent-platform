import { createHash } from 'node:crypto';
import type {
  NonanticipativeBellWindowPolicyRequest,
  planNonanticipativeBellWindowPolicy,
} from './nonanticipative-bell-window-policy.js';
export type NonanticipativeBellWindowPolicyReport = ReturnType<
  typeof planNonanticipativeBellWindowPolicy
>;
/** Verify a successful policy by reconstructing each scenario's chronological
 * observation history and checking the induced equivalence classes, without
 * solving the producer search or trusting its diagnostics. */
export function verifyNonanticipativeBellWindowPolicy(
  input: NonanticipativeBellWindowPolicyRequest,
  claimed: NonanticipativeBellWindowPolicyReport,
  maxReplayWork: number,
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
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      !safe(r.demands.length, 1, 64) ||
      !safe(r.scenarios.length, 1, 16) ||
      !safe(r.maximumSearchWork, 1, 10000000) ||
      !safe(r.maximumPolicyRows, 1, 100000) ||
      !safe(maxReplayWork, 1, 10000000) ||
      c.rows.length > r.maximumPolicyRows ||
      new Set(r.demands.map((x) => x.id)).size !== r.demands.length ||
      r.demands.some(
        (x) => !id(x.id) || !id(x.channelId) || !safe(x.consumeTick, 0, Number.MAX_SAFE_INTEGER),
      ) ||
      new Set(r.scenarios.map((x) => x.id)).size !== r.scenarios.length ||
      r.scenarios.some(
        (s) =>
          !id(s.id) ||
          s.windows.length > 256 ||
          new Set(s.windows.map((w) => w.id)).size !== s.windows.length ||
          s.windows.some(
            (w) =>
              !id(w.id) ||
              !id(w.channelId) ||
              !safe(w.availableAt, 0, Number.MAX_SAFE_INTEGER) ||
              !safe(w.expiresAt, 1, Number.MAX_SAFE_INTEGER) ||
              w.expiresAt <= w.availableAt,
          ),
      )
    )
      return mismatch('Original bounded exogenous window scenario model invalid');
    const work =
      r.demands.length *
        r.scenarios.reduce((sum, s) => sum + s.windows.length * (s.windows.length + 1) + 4, 0) +
      r.demands.length * r.scenarios.length * c.rows.length +
      c.rows.length;
    if (work > maxReplayWork)
      return {
        status: 'independent-nonanticipative-replay-work-withheld' as const,
        certificate: null,
      };
    const demands = [...r.demands].sort((a, b) => a.consumeTick - b.consumeTick),
      used = r.scenarios.map(() => new Set<string>()),
      history = r.scenarios.map(() => [] as string[]),
      seen = new Set<number>();
    for (const d of demands) {
      const groups = new Map<string, { ids: string[]; indices: number[]; observed: string[] }>();
      for (const [i, s] of r.scenarios.entries()) {
        const observed = s.windows
            .filter(
              (w) =>
                w.availableAt <= d.consumeTick &&
                d.consumeTick < w.expiresAt &&
                !used[i]!.has(w.id),
            )
            .map((w) => JSON.stringify([w.channelId, w.id]))
            .sort(),
          observation = JSON.stringify(observed);
        history[i]!.push(observation);
        const key = JSON.stringify(history[i]),
          group = groups.get(key);
        if (group) {
          group.ids.push(s.id);
          group.indices.push(i);
        } else groups.set(key, { ids: [s.id], indices: [i], observed });
      }
      for (const group of groups.values()) {
        const matches = c.rows.flatMap((row, i) =>
          row.demandId === d.id && JSON.stringify(row.scenarioIds) === JSON.stringify(group.ids)
            ? [i]
            : [],
        );
        if (matches.length !== 1)
          return mismatch(
            'Original same-history equivalence class does not have exactly one decision',
          );
        const i = matches[0]!,
          row = c.rows[i]!;
        if (
          seen.has(i) ||
          row.consumeTick !== d.consumeTick ||
          JSON.stringify(row.observedAvailablePairs) !== JSON.stringify(group.observed) ||
          !group.observed.includes(JSON.stringify([d.channelId, row.chosenPairId]))
        )
          return mismatch('Original decision uses unobserved, noneligible or reused pair');
        seen.add(i);
        for (const j of group.indices) {
          if (used[j]!.has(row.chosenPairId))
            return mismatch('Original pair reused along one scenario');
          used[j]!.add(row.chosenPairId);
        }
      }
    }
    if (seen.size !== c.rows.length) return mismatch('Extra unreachable scenario policy row');
    const digest = createHash('sha256')
      .update(JSON.stringify([r, c.rows]))
      .digest('hex');
    if (
      !Object.is(p.status, 'planned-declared-nonanticipative-Bell-window-policy') ||
      !Object.is(p.scope, 'finite-observable-window-nonanticipative-one-use-Bell-policy') ||
      JSON.stringify([
        c.digest,
        c.nonanticipativeForDeclaredObservationEstablished,
        c.scenarioCompletenessEstablished,
        c.counterfactualStagedConsumeHistoriesEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([digest, true, false, false, false])
    )
      return mismatch('Original successful nonanticipative scope or digest differs');
    return {
      status: 'verified-declared-nonanticipative-Bell-window-policy' as const,
      certificate: {
        digest,
        verifiedPolicyRows: seen.size,
        verifiedScenarios: r.scenarios.length,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
