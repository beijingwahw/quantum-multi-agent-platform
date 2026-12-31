import { createHash } from 'node:crypto';
import {
  selectRobustProtectedResourceBellBackfillMenu,
  type RobustProtectedResourceBellBackfillMenuRequest,
} from './robust-protected-resource-bell-backfill-menu.js';
import { verifyRobustProtectedResourceBellBackfillMenu } from './robust-protected-resource-bell-backfill-menu-replay.js';
import {
  planNonanticipativeBellWindowPolicy,
  type NonanticipativeBellWindowPolicyRequest,
} from '../../research/nonanticipative-bell-window-policy.js';
import { verifyNonanticipativeBellWindowPolicy } from '../../research/nonanticipative-bell-window-policy-replay.js';
import {
  verifyNonanticipativeBellWindowInfeasibility,
  type NonanticipativeBellWindowInfeasibilityReplayBudget,
} from '../../research/nonanticipative-bell-window-infeasibility-replay.js';
export interface RobustNonanticipativeProtectedBellMenuRequest {
  readonly robust: RobustProtectedResourceBellBackfillMenuRequest;
  readonly maximumPolicySearchWorkPerCandidate: number;
  readonly maximumPolicyRowsPerCandidate: number;
  readonly maximumIndependentPolicyWorkPerCandidate: number;
  readonly independentInfeasibilityBudgetPerCandidate: NonanticipativeBellWindowInfeasibilityReplayBudget;
  readonly maximumAggregatePolicySearchWork: number;
  readonly maximumAggregateIndependentPolicyWork: number;
}
type PolicyProof = ReturnType<typeof planNonanticipativeBellWindowPolicy>;
/** Further restrict the declared robust candidate intersection by an
 * independently verified feasible nonanticipative policy; an unproved
 * rejection or bounded search refusal cannot silently drop an alternative. */
export function selectRobustNonanticipativeProtectedBellMenu(
  input: RobustNonanticipativeProtectedBellMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-robust-protected-calendar-Bell-nonanticipative-menu' as const,
    common = r.robust.common,
    n = common.candidates.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 128) ||
    !safe(r.maximumPolicySearchWorkPerCandidate, 1, 10000000) ||
    !safe(r.maximumPolicyRowsPerCandidate, 1, 100000) ||
    !safe(r.maximumIndependentPolicyWorkPerCandidate, 1, 10000000) ||
    !safe(r.independentInfeasibilityBudgetPerCandidate.maximumFrontierStates, 1, 100000) ||
    !safe(r.independentInfeasibilityBudgetPerCandidate.maximumWork, 1, 10000000) ||
    !safe(r.maximumAggregatePolicySearchWork, 1, 1000000000) ||
    !safe(r.maximumAggregateIndependentPolicyWork, 1, 2000000000) ||
    n * r.maximumPolicySearchWorkPerCandidate > r.maximumAggregatePolicySearchWork ||
    n *
      (r.maximumIndependentPolicyWorkPerCandidate +
        r.independentInfeasibilityBudgetPerCandidate.maximumWork) >
      r.maximumAggregateIndependentPolicyWork
  )
    throw new RangeError('Invalid complete nonanticipative candidate menu work caps');
  const robustProof = selectRobustProtectedResourceBellBackfillMenu(r.robust),
    robustReplay = verifyRobustProtectedResourceBellBackfillMenu(r.robust, robustProof);
  if (!robustProof.certificate || !robustReplay.certificate)
    return {
      status: 'robust-nonanticipative-original-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const robust = robustProof.certificate,
    entries = [],
    rows = [];
  const jobDemands = new Map(common.jobBellDemands.map((x) => [x.jobId, x.demands]));
  const add = (a: number, b: number) => {
    const x = BigInt(a) + BigInt(b);
    if (x > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Original demand tick overflow');
    return Number(x);
  };
  for (const [i, row] of robustReplay.certificate.rows.entries()) {
    if (!row.allScenariosAdmitted) {
      entries.push({
        id: row.id,
        model: null,
        policy: null,
        positiveReplay: null,
        negativeReplay: null,
      });
      rows.push({
        id: row.id,
        backfillIds: row.backfillIds,
        admitted: false,
        rejection: 'original-robust-protected-menu-inadmissible',
        admissionVector: row.admissionVector,
      });
      continue;
    }
    const original = robust.proofs[0]!.proof.certificate.proofs[i]!.resourceReplay.certificate;
    if (!original.completeProtectedQueue)
      throw new Error('Original robust protected reservation evidence missing');
    const high = original.protectedReservations.flatMap((x) =>
      jobDemands.get(x.id)!.map((d) => ({
        id: d.id,
        channelId: d.channelId,
        consumeTick: add(x.startTick, d.offsetTicks),
      })),
    );
    const low = row.backfillIds.flatMap((id) =>
      jobDemands.get(id)!.map((d) => ({
        id: d.id,
        channelId: d.channelId,
        consumeTick: add(common.queue.nowTick, d.offsetTicks),
      })),
    );
    const scenarios = robust.proofs.map((s) => {
      const pair = s.proof.certificate.proofs[i]!.pairProof?.certificate;
      if (!pair) throw new Error('Original robust source proof omitted for eligible candidate');
      const windows = pair.sourceProofs.flatMap((x) => {
        if (Object.is(x.replay.certificate, null))
          throw new Error('Original robust source census withheld');
        return x.replay.certificate.windows.map((w) => ({
          id: JSON.stringify([w.communicationQubit, w.id]),
          channelId: w.communicationQubit,
          availableAt: w.availableAt,
          expiresAt: w.expiresAt,
        }));
      });
      return { id: s.scenarioId, windows };
    });
    const model: NonanticipativeBellWindowPolicyRequest = {
      demands: [...high, ...low],
      scenarios,
      maximumSearchWork: r.maximumPolicySearchWorkPerCandidate,
      maximumPolicyRows: r.maximumPolicyRowsPerCandidate,
    };
    let policy: PolicyProof;
    try {
      policy = planNonanticipativeBellWindowPolicy(model);
    } catch {
      return {
        status: 'robust-nonanticipative-policy-model-withheld' as const,
        scope,
        certificate: null,
      };
    }
    if (policy.certificate) {
      const positiveReplay = verifyNonanticipativeBellWindowPolicy(
        model,
        policy,
        r.maximumIndependentPolicyWorkPerCandidate,
      );
      if (!positiveReplay.certificate)
        return {
          status: 'robust-nonanticipative-positive-proof-withheld' as const,
          scope,
          certificate: null,
        };
      entries.push({ id: row.id, model, policy, positiveReplay, negativeReplay: null });
      rows.push({
        id: row.id,
        backfillIds: row.backfillIds,
        admitted: true,
        rejection: null,
        admissionVector: row.admissionVector,
      });
    } else if (policy.status === 'no-declared-nonanticipative-window-policy') {
      const negativeReplay = verifyNonanticipativeBellWindowInfeasibility(
        model,
        policy,
        r.independentInfeasibilityBudgetPerCandidate,
      );
      if (!negativeReplay.certificate)
        return {
          status: 'robust-nonanticipative-negative-proof-withheld' as const,
          scope,
          certificate: null,
        };
      entries.push({ id: row.id, model, policy, positiveReplay: null, negativeReplay });
      rows.push({
        id: row.id,
        backfillIds: row.backfillIds,
        admitted: false,
        rejection: 'verified-no-declared-nonanticipative-policy',
        admissionVector: row.admissionVector,
      });
    } else
      return {
        status: 'robust-nonanticipative-policy-search-withheld' as const,
        scope,
        certificate: null,
      };
  }
  let best: (typeof rows)[number] | null = null;
  for (const row of rows)
    if (
      row.admitted &&
      (!best ||
        (common.objective === 'maximum-count'
          ? row.backfillIds.length > best.backfillIds.length
          : row.admissionVector.some(
              (v, i) =>
                v &&
                !best!.admissionVector[i] &&
                row.admissionVector.slice(0, i).every((x, j) => x === best!.admissionVector[j]),
            )))
    )
      best = row;
  const selectedId = best?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, robustProof, robustReplay, entries, rows, selectedId]))
      .digest('hex');
  return {
    status: 'verified-declared-robust-nonanticipative-protected-Bell-menu' as const,
    scope,
    certificate: {
      robustProof,
      robustReplay,
      entries,
      rows,
      selectedId,
      artifactDigest,
      originalConservativeRobustMenuOptimalityEstablished: true as const,
      dynamicCounterfactualSourceHistoriesEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
