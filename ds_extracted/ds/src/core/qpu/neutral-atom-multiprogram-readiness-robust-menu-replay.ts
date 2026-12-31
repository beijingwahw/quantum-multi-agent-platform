import { createHash } from 'node:crypto';
import { verifyNeutralAtomMultiprogramMenu } from './neutral-atom-multiprogram-menu-replay.js';
import type {
  NeutralAtomMultiprogramReadinessRobustMenuRequest,
  selectNeutralAtomMultiprogramReadinessRobustMenu,
} from './neutral-atom-multiprogram-readiness-robust-menu.js';
export type NeutralAtomMultiprogramReadinessRobustMenuReport = ReturnType<
  typeof selectNeutralAtomMultiprogramReadinessRobustMenu
>;
export function verifyNeutralAtomMultiprogramReadinessRobustMenu(
  input: NeutralAtomMultiprogramReadinessRobustMenuRequest,
  claimed: NeutralAtomMultiprogramReadinessRobustMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 20000000,
    nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    r.scenarios.length < 1 ||
    r.scenarios.length > 64 ||
    c.proofs.length !== r.scenarios.length ||
    new Set(r.scenarios.map((s) => s.id)).size !== r.scenarios.length ||
    r.scenarios.some((s) => typeof s.id !== 'string' || !s.id.trim()) ||
    ![
      r.maximumTotalSearchWork,
      r.maximumTotalIndependentWork,
      r.maximumTotalCompositionWork,
      r.menu.maximumAggregateSearchWork,
      r.menu.maximumAggregateIndependentWork,
      r.menu.maximumAggregateCompositionWork,
    ].every(positive) ||
    BigInt(r.scenarios.length) * BigInt(r.menu.maximumAggregateSearchWork) >
      BigInt(r.maximumTotalSearchWork) ||
    BigInt(r.scenarios.length) * BigInt(r.menu.maximumAggregateIndependentWork) >
      BigInt(r.maximumTotalIndependentWork) ||
    BigInt(r.scenarios.length) * BigInt(r.menu.maximumAggregateCompositionWork) >
      BigInt(r.maximumTotalCompositionWork)
  )
    return mismatch('Invalid complete original scenario work bounds');
  const originals = r.menu.common.composition.jobs;
  const reports = [];
  for (let i = 0; i < r.scenarios.length; i++) {
    const scenario = r.scenarios[i]!,
      actual = c.proofs[i]!;
    if (scenario.id !== actual.id || scenario.jobs.length !== originals.length)
      return mismatch('Original readiness scenario population differs');
    const jobs = structuredClone(originals);
    for (let j = 0; j < jobs.length; j++) {
      const original = jobs[j]!,
        override = scenario.jobs[j]!;
      if (
        override.jobId !== original.id ||
        !nonneg(override.arrivalTick) ||
        override.layers.length !== original.layers.length
      )
        return mismatch('Original readiness job identity differs');
      for (let k = 0; k < original.layers.length; k++) {
        if (
          override.layers[k]!.layerId !== original.layers[k]!.id ||
          !nonneg(override.layers[k]!.transportReadyTick)
        )
          return mismatch('Original readiness layer identity differs');
      }
    }
    const menu = {
      ...r.menu,
      common: {
        ...r.menu.common,
        composition: {
          ...r.menu.common.composition,
          jobs: jobs.map((j, k) => ({
            ...j,
            arrivalTick: scenario.jobs[k]!.arrivalTick,
            layers: j.layers.map((l, h) => ({
              ...l,
              transportReadyTick: scenario.jobs[k]!.layers[h]!.transportReadyTick,
            })),
          })),
        },
      },
    };
    const replay = verifyNeutralAtomMultiprogramMenu(menu, actual.proof);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(actual.replay))
      return mismatch('Original scenario candidate replay differs');
    reports.push(replay.certificate);
  }
  const rows = [];
  for (let i = 0; i < r.menu.candidates.length; i++) {
    const id = r.menu.candidates[i]!.id,
      scenarioAdmissions = [];
    let admitted = true,
      span = 0n,
      turn = 0n;
    for (let k = 0; k < reports.length; k++) {
      const row = reports[k]!.rows[i]!;
      if (row.id !== id) return mismatch('Fixed candidate identity across scenarios differs');
      scenarioAdmissions.push({ scenarioId: r.scenarios[k]!.id, admitted: row.admitted });
      if (
        !row.admitted ||
        row.makespanTicks === null ||
        row.sumTurnaroundTicksToLastNativePulse === null
      ) {
        admitted = false;
        continue;
      }
      const a = BigInt(row.makespanTicks),
        b = BigInt(row.sumTurnaroundTicksToLastNativePulse);
      if (a > span) span = a;
      if (b > turn) turn = b;
    }
    rows.push({
      id,
      robustlyAdmitted: admitted,
      scenarioAdmissions,
      worstMakespanTicks: admitted ? String(span) : null,
      worstSumTurnaroundTicksToLastNativePulse: admitted ? String(turn) : null,
    });
  }
  const order = rows.flatMap((row, index) =>
    row.robustlyAdmitted
      ? [
          {
            index,
            id: row.id,
            first: BigInt(
              r.menu.objective === 'makespan-then-turnaround'
                ? row.worstMakespanTicks!
                : row.worstSumTurnaroundTicksToLastNativePulse!,
            ),
            second: BigInt(
              r.menu.objective === 'makespan-then-turnaround'
                ? row.worstSumTurnaroundTicksToLastNativePulse!
                : row.worstMakespanTicks!,
            ),
          },
        ]
      : [],
  );
  order.sort((a, b) =>
    a.first < b.first
      ? -1
      : a.first > b.first
        ? 1
        : a.second < b.second
          ? -1
          : a.second > b.second
            ? 1
            : a.index - b.index,
  );
  const selectedId = order[0]?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, c.proofs, rows, selectedId]))
      .digest('hex');
  if (
    !Object.is(p.status, 'verified-fixed-policy-readiness-robust-menu-selection') ||
    !Object.is(p.scope, 'verified-finite-fixed-policy-readiness-scenario-menu') ||
    JSON.stringify([
      c.selectedId,
      c.rows,
      c.artifactDigest,
      c.hardwareExecuted,
      c.globalRuntimeOptimumProved,
    ]) !== JSON.stringify([selectedId, rows, artifactDigest, false, false])
  )
    return mismatch('Robust fixed-policy ranking, scope or source digest differs');
  return {
    status: 'verified-fixed-policy-readiness-robust-menu' as const,
    certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
  };
}
