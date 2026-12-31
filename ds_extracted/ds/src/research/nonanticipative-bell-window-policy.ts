import { createHash } from 'node:crypto';
import type {
  ProtectedBellPairWindow,
  ProtectedBellPairDemand,
} from './protected-bell-pair-backfill.js';
export interface NonanticipativeBellWindowPolicyRequest {
  readonly demands: readonly ProtectedBellPairDemand[];
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly windows: readonly ProtectedBellPairWindow[];
  }>;
  readonly maximumSearchWork: number;
  readonly maximumPolicyRows: number;
}
export interface NonanticipativeBellWindowPolicyRow {
  readonly demandId: string;
  readonly consumeTick: number;
  readonly scenarioIds: readonly string[];
  readonly observedAvailablePairs: readonly string[];
  readonly chosenPairId: string;
}
/** A finite robust policy under a declared exogenous window model.
 * At each fixed chronological demand, observe the currently available,
 * not-yet-used pair identities and remember all prior observations.
 * Future closing times and scenario identities are not observable. */
export function planNonanticipativeBellWindowPolicy(input: NonanticipativeBellWindowPolicyRequest) {
  const r = structuredClone(input),
    scope = 'finite-observable-window-nonanticipative-one-use-Bell-policy' as const;
  const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(r.demands.length, 1, 64) ||
    !safe(r.scenarios.length, 1, 16) ||
    !safe(r.maximumSearchWork, 1, 10000000) ||
    !safe(r.maximumPolicyRows, 1, 100000) ||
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
    throw new RangeError('Invalid declared nonanticipative Bell policy model');
  const demands = r.demands
    .map((d, i) => ({ d, i }))
    .sort((x, y) => x.d.consumeTick - y.d.consumeTick || x.i - y.i)
    .map((x) => x.d);
  let work = 0;
  const spend = (n: number) => {
    if (work + n > r.maximumSearchWork)
      throw new Error('nonanticipative-Bell-search-work-withheld');
    work += n;
  };
  const observation = (scenario: number, d: ProtectedBellPairDemand, used: ReadonlySet<string>) => {
    const windows = r.scenarios[scenario]!.windows;
    spend(windows.length + 1);
    return windows
      .filter(
        (w) => w.availableAt <= d.consumeTick && d.consumeTick < w.expiresAt && !used.has(w.id),
      )
      .map((w) => JSON.stringify([w.channelId, w.id]))
      .sort();
  };
  // All scenarios in a node share prior choices, hence one common used-ID set.
  const visit = (
    at: number,
    indices: readonly number[],
    used: ReadonlySet<string>,
  ): NonanticipativeBellWindowPolicyRow[] | null => {
    if (at === demands.length) return [];
    const d = demands[at]!,
      groups = new Map<string, { observed: string[]; indices: number[] }>();
    for (const i of indices) {
      const observed = observation(i, d, used),
        key = JSON.stringify(observed),
        old = groups.get(key);
      if (old) old.indices.push(i);
      else groups.set(key, { observed, indices: [i] });
    }
    const rows: NonanticipativeBellWindowPolicyRow[] = [];
    for (const group of groups.values()) {
      const options = group.observed
        .map((x) => JSON.parse(x) as [string, string])
        .filter((x) => x[0] === d.channelId)
        .map((x) => x[1]);
      let solved = false;
      for (const pairId of options) {
        spend(1);
        const nextUsed = new Set(used);
        nextUsed.add(pairId);
        const suffix = visit(at + 1, group.indices, nextUsed);
        if (suffix === null) continue;
        if (rows.length + 1 + suffix.length > r.maximumPolicyRows)
          throw new Error('nonanticipative-Bell-policy-row-cap-withheld');
        rows.push(
          {
            demandId: d.id,
            consumeTick: d.consumeTick,
            scenarioIds: group.indices.map((i) => r.scenarios[i]!.id),
            observedAvailablePairs: group.observed,
            chosenPairId: pairId,
          },
          ...suffix,
        );
        solved = true;
        break;
      }
      if (!solved) return null;
    }
    return rows;
  };
  try {
    const rows = visit(
      0,
      r.scenarios.map((_, i) => i),
      new Set<string>(),
    );
    if (!rows)
      return {
        status: 'no-declared-nonanticipative-window-policy' as const,
        scope,
        certificate: null,
      };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, rows]))
      .digest('hex');
    return {
      status: 'planned-declared-nonanticipative-Bell-window-policy' as const,
      scope,
      producerDiagnostics: { searchWork: work },
      certificate: {
        rows,
        digest,
        nonanticipativeForDeclaredObservationEstablished: true as const,
        scenarioCompletenessEstablished: false as const,
        counterfactualStagedConsumeHistoriesEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (
      e instanceof Error &&
      [
        'nonanticipative-Bell-search-work-withheld',
        'nonanticipative-Bell-policy-row-cap-withheld',
      ].includes(e.message)
    )
      return {
        status:
          e.message === 'nonanticipative-Bell-search-work-withheld'
            ? ('nonanticipative-Bell-search-work-withheld' as const)
            : ('nonanticipative-Bell-policy-row-cap-withheld' as const),
        scope,
        certificate: null,
      };
    throw e;
  }
}
