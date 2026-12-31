import { createHash } from 'node:crypto';
import { verifyRobustProtectedResourceBellBackfillMenu } from './robust-protected-resource-bell-backfill-menu-replay.js';
import { verifyNonanticipativeBellWindowPolicy } from '../../research/nonanticipative-bell-window-policy-replay.js';
import { verifyNonanticipativeBellWindowInfeasibility } from '../../research/nonanticipative-bell-window-infeasibility-replay.js';
import type {
  RobustNonanticipativeProtectedBellMenuRequest,
  selectRobustNonanticipativeProtectedBellMenu,
} from './robust-nonanticipative-protected-bell-menu.js';
export type RobustNonanticipativeProtectedBellMenuReport = ReturnType<
  typeof selectRobustNonanticipativeProtectedBellMenu
>;
export function verifyRobustNonanticipativeProtectedBellMenu(
  input: RobustNonanticipativeProtectedBellMenuRequest,
  claimed: RobustNonanticipativeProtectedBellMenuReport,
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
    const common = r.robust.common,
      n = common.candidates.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 128) ||
      c.entries.length !== n ||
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
      return mismatch('Original full nonanticipative menu caps invalid');
    const robust = verifyRobustProtectedResourceBellBackfillMenu(r.robust, c.robustProof),
      proof = c.robustProof.certificate;
    if (
      !robust.certificate ||
      Object.is(proof, null) ||
      JSON.stringify(robust) !== JSON.stringify(c.robustReplay)
    )
      return mismatch('Original robust candidate intersection does not replay');
    const add = (a: number, b: number) => {
      const x = BigInt(a) + BigInt(b);
      if (x > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Original demand tick overflow');
      return Number(x);
    };
    const rows = [];
    for (const [i, row] of robust.certificate.rows.entries()) {
      const entry = c.entries[i]!;
      if (entry.id !== row.id)
        return mismatch('Original nonanticipative candidate identity differs');
      let rejection: string | null = null;
      if (!row.allScenariosAdmitted) {
        if (
          !Object.is(entry.model, null) ||
          !Object.is(entry.policy, null) ||
          !Object.is(entry.positiveReplay, null) ||
          !Object.is(entry.negativeReplay, null)
        )
          return mismatch('Original rejected robust candidate has unexpected policy proof');
        rejection = 'original-robust-protected-menu-inadmissible';
      } else {
        if (entry.policy === null || Object.is(entry.model, null))
          return mismatch('Original robust-admitted candidate missing policy proof');
        const before = proof.proofs[0]!.proof.certificate.proofs[i]!.resourceReplay.certificate;
        if (!before.completeProtectedQueue)
          return mismatch('Original protected reservations missing');
        const demands = common.queue.protectedJobs.flatMap((job) => {
          const start = before.protectedReservations.find((x) => x.id === job.id)?.startTick,
            record = common.jobBellDemands.find((x) => x.jobId === job.id);
          if (start === undefined || !record)
            throw new Error('Original protected job reservation or Bell map missing');
          return record.demands.map((d) => ({
            id: d.id,
            channelId: d.channelId,
            consumeTick: add(start, d.offsetTicks),
          }));
        });
        for (const id of row.backfillIds) {
          const record = common.jobBellDemands.find((x) => x.jobId === id);
          if (!record) throw new Error('Original lower job Bell map missing');
          demands.push(
            ...record.demands.map((d) => ({
              id: d.id,
              channelId: d.channelId,
              consumeTick: add(common.queue.nowTick, d.offsetTicks),
            })),
          );
        }
        const scenarios = r.robust.scenarios.map((s, j) => {
          const actual = proof.proofs[j]!.proof.certificate.proofs[i]!.pairProof?.certificate;
          if (!actual) throw new Error('Original eligible staged scenario evidence missing');
          const windows = actual.sourceProofs.flatMap((x) => {
            if (Object.is(x.replay.certificate, null))
              throw new Error('Original eligible staged source evidence missing');
            return x.replay.certificate.windows.map((w) => ({
              id: JSON.stringify([w.communicationQubit, w.id]),
              channelId: w.communicationQubit,
              availableAt: w.availableAt,
              expiresAt: w.expiresAt,
            }));
          });
          return { id: s.id, windows };
        });
        const model = {
          demands,
          scenarios,
          maximumSearchWork: r.maximumPolicySearchWorkPerCandidate,
          maximumPolicyRows: r.maximumPolicyRowsPerCandidate,
        };
        if (JSON.stringify(model) !== JSON.stringify(entry.model))
          return mismatch('Original staged candidate policy manifest differs');
        if (entry.policy.certificate) {
          const positive = verifyNonanticipativeBellWindowPolicy(
            model,
            entry.policy,
            r.maximumIndependentPolicyWorkPerCandidate,
          );
          if (
            !positive.certificate ||
            !Object.is(entry.negativeReplay, null) ||
            JSON.stringify(positive) !== JSON.stringify(entry.positiveReplay)
          )
            return mismatch('Original positive policy proof missing or altered');
        } else {
          const negative = verifyNonanticipativeBellWindowInfeasibility(
            model,
            entry.policy,
            r.independentInfeasibilityBudgetPerCandidate,
          );
          if (
            !negative.certificate ||
            !Object.is(entry.positiveReplay, null) ||
            JSON.stringify(negative) !== JSON.stringify(entry.negativeReplay)
          )
            return mismatch('Original negative policy proof missing or altered');
          rejection = 'verified-no-declared-nonanticipative-policy';
        }
      }
      rows.push({
        id: row.id,
        backfillIds: row.backfillIds,
        admitted: rejection === null,
        rejection,
        admissionVector: row.admissionVector,
      });
    }
    const eligible = rows.map((row, i) => ({ row, i })).filter((x) => x.row.admitted);
    eligible.sort((a, b) => {
      if (common.objective === 'maximum-count')
        return b.row.backfillIds.length - a.row.backfillIds.length || a.i - b.i;
      for (let j = 0; j < a.row.admissionVector.length; j++)
        if (a.row.admissionVector[j] !== b.row.admissionVector[j])
          return a.row.admissionVector[j] ? -1 : 1;
      return a.i - b.i;
    });
    const selectedId = eligible[0]?.row.id ?? null,
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, c.robustProof, robust, c.entries, rows, selectedId]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-robust-nonanticipative-protected-Bell-menu') ||
      !Object.is(p.scope, 'finite-declared-robust-protected-calendar-Bell-nonanticipative-menu') ||
      JSON.stringify([
        c.rows,
        c.selectedId,
        c.artifactDigest,
        c.originalConservativeRobustMenuOptimalityEstablished,
        c.dynamicCounterfactualSourceHistoriesEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([rows, selectedId, artifactDigest, true, false, false])
    )
      return mismatch(
        'Original complete candidate ranking, provenance or declared history scope differs',
      );
    return {
      status: 'verified-declared-robust-nonanticipative-protected-Bell-menu-replay' as const,
      certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
