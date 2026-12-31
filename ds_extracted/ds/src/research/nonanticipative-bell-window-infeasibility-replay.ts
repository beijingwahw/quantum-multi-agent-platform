import type {
  NonanticipativeBellWindowPolicyRequest,
  planNonanticipativeBellWindowPolicy,
} from './nonanticipative-bell-window-policy.js';
export interface NonanticipativeBellWindowInfeasibilityReplayBudget {
  readonly maximumFrontierStates: number;
  readonly maximumWork: number;
}
/** Independently verify a producer's negative result via forward breadth
 * exploration of complete joint policy states. Each state encodes all
 * scenario histories and used identities; Cartesian choices are made
 * only between distinguishable observation classes. No producer DFS. */
export function verifyNonanticipativeBellWindowInfeasibility(
  input: NonanticipativeBellWindowPolicyRequest,
  claimed: ReturnType<typeof planNonanticipativeBellWindowPolicy>,
  budget: NonanticipativeBellWindowInfeasibilityReplayBudget,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0;
    if (
      !safe(r.demands.length, 1, 64) ||
      !safe(r.scenarios.length, 1, 16) ||
      !safe(r.maximumSearchWork, 1, 10000000) ||
      !safe(r.maximumPolicyRows, 1, 100000) ||
      !safe(budget.maximumFrontierStates, 1, 100000) ||
      !safe(budget.maximumWork, 1, 10000000) ||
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
      return mismatch('Original bounded exogenous model or independent search caps invalid');
    if (
      !Object.is(p.status, 'no-declared-nonanticipative-window-policy') ||
      !Object.is(p.scope, 'finite-observable-window-nonanticipative-one-use-Bell-policy') ||
      !Object.is(p.certificate, null)
    )
      return mismatch('Original producer did not claim a completed negative search');
    type State = { used: string[][]; histories: string[][] };
    const demands = [...r.demands].sort((a, b) => a.consumeTick - b.consumeTick),
      start: State = { used: r.scenarios.map(() => []), histories: r.scenarios.map(() => []) };
    let frontier = [start],
      work = 0;
    const populations = [1],
      spend = (n: number) => {
        work += n;
        if (work > budget.maximumWork) throw new Error('independent-infeasibility-work-withheld');
      };
    for (const d of demands) {
      const next = new Map<string, State>();
      for (const state of frontier) {
        const observations = r.scenarios.map((s, i) => {
          spend(s.windows.length * (s.windows.length + 1) + 1);
          return s.windows
            .filter(
              (w) =>
                w.availableAt <= d.consumeTick &&
                d.consumeTick < w.expiresAt &&
                !state.used[i]!.includes(w.id),
            )
            .map((w) => JSON.stringify([w.channelId, w.id]))
            .sort();
        });
        const histories = state.histories.map((h, i) => [...h, JSON.stringify(observations[i])]),
          groups = new Map<string, number[]>();
        for (const [i, h] of histories.entries()) {
          const key = JSON.stringify(h),
            old = groups.get(key);
          if (old) old.push(i);
          else groups.set(key, [i]);
        }
        const parts = [...groups.values()].map((group) => ({
          group,
          options: observations[group[0]!]!.map((x) => JSON.parse(x) as [string, string])
            .filter((x) => x[0] === d.channelId)
            .map((x) => x[1]),
        }));
        if (parts.some((x) => x.options.length === 0)) continue;
        const combine = (at: number, used: string[][]) => {
          if (at === parts.length) {
            spend(1);
            const state = { used: used.map((x) => [...x].sort()), histories },
              key = JSON.stringify(state);
            if (!next.has(key)) {
              if (next.size >= budget.maximumFrontierStates)
                throw new Error('independent-infeasibility-state-withheld');
              next.set(key, state);
            }
            return;
          }
          const part = parts[at]!;
          for (const option of part.options) {
            spend(1);
            const updated = used.map((u, i) => (part.group.includes(i) ? [...u, option] : u));
            combine(at + 1, updated);
          }
        };
        combine(0, state.used);
      }
      frontier = [...next.values()];
      populations.push(frontier.length);
      if (frontier.length === 0)
        return {
          status: 'independently-verified-no-nonanticipative-window-policy' as const,
          certificate: {
            frontierPopulations: populations,
            firstEmptyDemandId: d.id,
            independentWork: work,
            dynamicAlternativeConsumeHistoriesEstablished: false as const,
            hardwareExecuted: false as const,
          },
        };
    }
    return mismatch('Independent forward search found at least one complete feasible policy');
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'independent-infeasibility-work-withheld',
        'independent-infeasibility-state-withheld',
      ].includes(error.message)
    )
      return { status: 'independent-infeasibility-budget-withheld' as const, certificate: null };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
