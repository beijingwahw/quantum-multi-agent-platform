import { createHash } from 'node:crypto';
import {
  selectNeutralAtomMultiprogramMenu,
  type NeutralAtomMultiprogramMenuRequest,
} from './neutral-atom-multiprogram-menu.js';
import { verifyNeutralAtomMultiprogramMenu } from './neutral-atom-multiprogram-menu-replay.js';
export interface NeutralAtomMultiprogramReadinessRobustMenuRequest {
  readonly menu: NeutralAtomMultiprogramMenuRequest;
  /** Complete original job/layer readiness scenarios, same composition menu.
   * These are declared possibilities, not future measurement observations. */
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly jobs: ReadonlyArray<{
      readonly jobId: string;
      readonly arrivalTick: number;
      readonly layers: ReadonlyArray<{
        readonly layerId: string;
        readonly transportReadyTick: number;
      }>;
    }>;
  }>;
  readonly maximumTotalSearchWork: number;
  readonly maximumTotalIndependentWork: number;
  readonly maximumTotalCompositionWork: number;
}
/** Select one original fixed composition/placement policy robustly across
 * every declared readiness scenario; no scenario-specific candidate choice. */
export function selectNeutralAtomMultiprogramReadinessRobustMenu(
  input: NeutralAtomMultiprogramReadinessRobustMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-fixed-policy-readiness-scenario-menu' as const;
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 20000000,
    nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    r.scenarios.length < 1 ||
    r.scenarios.length > 64 ||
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
    throw new RangeError('Invalid readiness scenario population or total work caps');
  const proofs: Array<{
    id: string;
    proof: ReturnType<typeof selectNeutralAtomMultiprogramMenu>;
    replay: Extract<
      ReturnType<typeof verifyNeutralAtomMultiprogramMenu>,
      { status: 'verified-finite-multiprogram-menu' }
    >;
  }> = [];
  for (const scenario of r.scenarios) {
    const original = r.menu.common.composition.jobs;
    if (scenario.jobs.length !== original.length)
      throw new RangeError('Incomplete readiness scenario job population');
    const jobs = original.map((j, i) => {
      const x = scenario.jobs[i]!;
      if (x.jobId !== j.id || !nonneg(x.arrivalTick) || x.layers.length !== j.layers.length)
        throw new RangeError('Readiness scenario changes original job identity');
      return {
        ...j,
        arrivalTick: x.arrivalTick,
        layers: j.layers.map((l, k) => {
          const y = x.layers[k]!;
          if (y.layerId !== l.id || !nonneg(y.transportReadyTick))
            throw new RangeError('Readiness scenario changes original layer identity');
          return { ...l, transportReadyTick: y.transportReadyTick };
        }),
      };
    });
    const menu = {
      ...r.menu,
      common: { ...r.menu.common, composition: { ...r.menu.common.composition, jobs } },
    };
    const proof = selectNeutralAtomMultiprogramMenu(menu),
      replay = verifyNeutralAtomMultiprogramMenu(menu, proof);
    if (!replay.certificate)
      return {
        status: 'readiness-scenario-menu-proof-withheld' as const,
        scope,
        certificate: null,
      };
    proofs.push({ id: scenario.id, proof, replay });
  }
  const rows = r.menu.candidates.map((candidate, i) => {
    const scenarios = proofs.map((p) => ({ scenarioId: p.id, ...p.replay.certificate.rows[i]! }));
    if (scenarios.some((s) => s.id !== candidate.id))
      throw new Error('Readiness scenario candidate population mismatch');
    const robustlyAdmitted = scenarios.every(
      (s) =>
        s.admitted && s.makespanTicks !== null && s.sumTurnaroundTicksToLastNativePulse !== null,
    );
    const maximum = (values: bigint[]) => values.reduce((a, b) => (a > b ? a : b), 0n);
    return {
      id: candidate.id,
      robustlyAdmitted,
      scenarioAdmissions: proofs.map((p) => ({
        scenarioId: p.id,
        admitted: p.replay.certificate.rows[i]!.admitted,
      })),
      worstMakespanTicks: robustlyAdmitted
        ? String(maximum(scenarios.map((s) => BigInt(s.makespanTicks!))))
        : null,
      worstSumTurnaroundTicksToLastNativePulse: robustlyAdmitted
        ? String(maximum(scenarios.map((s) => BigInt(s.sumTurnaroundTicksToLastNativePulse!))))
        : null,
    };
  });
  let selectedId: string | null = null,
    best: [bigint, bigint] | null = null;
  for (const row of rows)
    if (row.robustlyAdmitted) {
      const span = BigInt(row.worstMakespanTicks!),
        turn = BigInt(row.worstSumTurnaroundTicksToLastNativePulse!),
        value: [bigint, bigint] =
          r.menu.objective === 'makespan-then-turnaround' ? [span, turn] : [turn, span];
      if (!best || value[0] < best[0] || (value[0] === best[0] && value[1] < best[1])) {
        best = value;
        selectedId = row.id;
      }
    }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, rows, selectedId]))
    .digest('hex');
  return {
    status: 'verified-fixed-policy-readiness-robust-menu-selection' as const,
    scope,
    certificate: {
      selectedId,
      rows,
      proofs,
      artifactDigest,
      hardwareExecuted: false as const,
      globalRuntimeOptimumProved: false as const,
    },
  };
}
