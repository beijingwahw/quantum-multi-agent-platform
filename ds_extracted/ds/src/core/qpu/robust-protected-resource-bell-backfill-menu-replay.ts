import { createHash } from 'node:crypto';
import { verifyProtectedResourceBellBackfillMenu } from './protected-resource-bell-backfill-menu-replay.js';
import type {
  RobustProtectedResourceBellBackfillMenuRequest,
  selectRobustProtectedResourceBellBackfillMenu,
} from './robust-protected-resource-bell-backfill-menu.js';
export type RobustProtectedResourceBellBackfillMenuReport = ReturnType<
  typeof selectRobustProtectedResourceBellBackfillMenu
>;
export function verifyRobustProtectedResourceBellBackfillMenu(
  input: RobustProtectedResourceBellBackfillMenuRequest,
  claimed: RobustProtectedResourceBellBackfillMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    m = r.common;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.scenarios.length,
      safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
    if (
      !safe(n, 1, 32) ||
      c.proofs.length !== n ||
      new Set(r.scenarios.map((x) => x.id)).size !== n ||
      r.scenarios.some((x) => typeof x.id !== 'string' || !x.id.trim())
    )
      return mismatch('Original complete scenario population differs');
    const caps = [
      [
        m.maximumAggregateFeasibilityChecks,
        1000000,
        r.maximumAllScenarioFeasibilityChecks,
        100000000,
      ],
      [m.maximumAggregateSourceWork, 100000000, r.maximumAllScenarioSourceWork, 1000000000],
      [m.maximumAggregateEdgeChecks, 100000000, r.maximumAllScenarioEdgeChecks, 1000000000],
      [m.maximumAggregateMatchingWork, 1000000000, r.maximumAllScenarioMatchingWork, 10000000000],
    ] as const;
    for (const [each, eachLimit, all, allLimit] of caps)
      if (
        !safe(each, 1, eachLimit) ||
        !safe(all, 1, allLimit) ||
        BigInt(n) * BigInt(each) > BigInt(all)
      )
        return mismatch('Original robust full scenario work budget exceeded');
    const checks: Array<ReadonlyArray<{ id: string; admitted: boolean }>> = [];
    let resourceReference: string | null = null;
    for (const [i, s] of r.scenarios.entries()) {
      const proof = c.proofs[i]!;
      if (proof.scenarioId !== s.id) return mismatch('Original scenario proof identity differs');
      const replay = verifyProtectedResourceBellBackfillMenu(
        { ...m, sources: s.sources },
        proof.proof,
      );
      if (
        !replay.certificate ||
        Object.is(proof.proof.certificate, null) ||
        JSON.stringify(replay) !== JSON.stringify(proof.replay)
      )
        return mismatch('Original independent scenario replay differs');
      const ref = JSON.stringify(proof.proof.certificate.proofs.map((x) => x.resourceReplay));
      if (resourceReference !== null && resourceReference !== ref)
        return mismatch('Original resource commitments are not common across declared scenarios');
      resourceReference = ref;
      checks.push(replay.certificate.rows);
    }
    const rows = m.candidates.map((x, i) => {
      const admittedScenarioIds = r.scenarios
        .filter((_, j) => checks[j]![i]!.id === x.id && checks[j]![i]!.admitted)
        .map((s) => s.id);
      return {
        id: x.id,
        backfillIds: x.backfillIds,
        admittedScenarioIds,
        allScenariosAdmitted: admittedScenarioIds.length === n,
        admissionVector: m.queue.backfill.map((j) => x.backfillIds.includes(j.id)),
      };
    });
    const eligible = rows.map((x, i) => ({ x, i })).filter((v) => v.x.allScenariosAdmitted);
    eligible.sort((a, b) => {
      if (m.objective === 'maximum-count')
        return b.x.backfillIds.length - a.x.backfillIds.length || a.i - b.i;
      for (let j = 0; j < a.x.admissionVector.length; j++)
        if (a.x.admissionVector[j] !== b.x.admissionVector[j])
          return a.x.admissionVector[j] ? -1 : 1;
      return a.i - b.i;
    });
    const selectedId = eligible[0]?.x.id ?? null,
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, c.proofs, rows, selectedId]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-robust-declared-protected-resource-Bell-menu') ||
      !Object.is(p.scope, 'finite-declared-scenario-common-protected-resource-Bell-subset') ||
      JSON.stringify([
        c.rows,
        c.selectedId,
        c.artifactDigest,
        c.commonNonadaptiveSubsetEstablished,
        c.scenarioPopulationCompletenessEstablished,
        c.nonanticipativePairPolicyEstablished,
        c.probabilityGuaranteeEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          rows,
          selectedId,
          artifactDigest,
          selectedId !== null,
          false,
          false,
          false,
          false,
        ])
    )
      return mismatch(
        'Original common subset intersection, ranking or declared scenario scope differs',
      );
    return {
      status: 'verified-robust-declared-protected-resource-Bell-menu-replay' as const,
      certificate: { rows, selectedId, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
