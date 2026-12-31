import { createHash } from 'node:crypto';
import {
  selectProtectedResourceBellBackfillMenu,
  type ProtectedResourceBellBackfillMenuRequest,
} from './protected-resource-bell-backfill-menu.js';
import { verifyProtectedResourceBellBackfillMenu } from './protected-resource-bell-backfill-menu-replay.js';
export interface RobustProtectedResourceBellBackfillMenuRequest {
  readonly common: Omit<ProtectedResourceBellBackfillMenuRequest, 'sources'>;
  /** Complete caller-declared alternative supply histories, no probability weights. */
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly sources: ProtectedResourceBellBackfillMenuRequest['sources'];
  }>;
  readonly maximumAllScenarioFeasibilityChecks: number;
  readonly maximumAllScenarioSourceWork: number;
  readonly maximumAllScenarioEdgeChecks: number;
  readonly maximumAllScenarioMatchingWork: number;
}
/** Select one nonadaptive lower-job subset that is independently feasible
 * in every declared scenario. Pair identities may depend on the observed
 * scenario; this is not a nonanticipative matching policy or a probability guarantee. */
export function selectRobustProtectedResourceBellBackfillMenu(
  input: RobustProtectedResourceBellBackfillMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-scenario-common-protected-resource-Bell-subset' as const;
  const size = r.scenarios.length,
    c = r.common,
    safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !safe(size, 1, 32) ||
    new Set(r.scenarios.map((x) => x.id)).size !== size ||
    r.scenarios.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
    !safe(r.maximumAllScenarioFeasibilityChecks, 1, 100000000) ||
    !safe(r.maximumAllScenarioSourceWork, 1, 1000000000) ||
    !safe(r.maximumAllScenarioEdgeChecks, 1, 1000000000) ||
    !safe(r.maximumAllScenarioMatchingWork, 1, 10000000000) ||
    !safe(c.maximumAggregateFeasibilityChecks, 1, 1000000) ||
    !safe(c.maximumAggregateSourceWork, 1, 100000000) ||
    !safe(c.maximumAggregateEdgeChecks, 1, 100000000) ||
    !safe(c.maximumAggregateMatchingWork, 1, 1000000000) ||
    BigInt(size) * BigInt(c.maximumAggregateFeasibilityChecks) >
      BigInt(r.maximumAllScenarioFeasibilityChecks) ||
    BigInt(size) * BigInt(c.maximumAggregateSourceWork) > BigInt(r.maximumAllScenarioSourceWork) ||
    BigInt(size) * BigInt(c.maximumAggregateEdgeChecks) > BigInt(r.maximumAllScenarioEdgeChecks) ||
    BigInt(size) * BigInt(c.maximumAggregateMatchingWork) > BigInt(r.maximumAllScenarioMatchingWork)
  )
    throw new RangeError('Invalid robust declared Bell scenario aggregate caps');
  const proofs = [],
    admitted = new Map(c.candidates.map((x) => [x.id, [] as string[]]));
  let resourceReference: string | null = null;
  for (const scenario of r.scenarios) {
    const request = { ...c, sources: scenario.sources },
      proof = selectProtectedResourceBellBackfillMenu(request),
      replay = verifyProtectedResourceBellBackfillMenu(request, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'robust-declared-scenario-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const reference = JSON.stringify(proof.certificate.proofs.map((x) => x.resourceReplay));
    if (resourceReference !== null && reference !== resourceReference)
      throw new Error('Common declared resource commitments changed across Bell supply scenarios');
    resourceReference = reference;
    for (const row of replay.certificate.rows)
      if (row.admitted) admitted.get(row.id)!.push(scenario.id);
    proofs.push({ scenarioId: scenario.id, proof, replay });
  }
  const rows = c.candidates.map((x) => ({
    id: x.id,
    backfillIds: x.backfillIds,
    admittedScenarioIds: admitted.get(x.id)!,
    allScenariosAdmitted: admitted.get(x.id)!.length === size,
    admissionVector: c.queue.backfill.map((j) => x.backfillIds.includes(j.id)),
  }));
  let best: (typeof rows)[number] | null = null;
  for (const row of rows)
    if (row.allScenariosAdmitted) {
      if (
        !best ||
        (c.objective === 'maximum-count'
          ? row.backfillIds.length > best.backfillIds.length
          : row.admissionVector.some(
              (v, i) =>
                v &&
                !best!.admissionVector[i] &&
                row.admissionVector.slice(0, i).every((x, j) => x === best!.admissionVector[j]),
            ))
      )
        best = row;
    }
  const selectedId = best?.id ?? null,
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, proofs, rows, selectedId]))
      .digest('hex');
  return {
    status: 'verified-robust-declared-protected-resource-Bell-menu' as const,
    scope,
    certificate: {
      proofs,
      rows,
      selectedId,
      artifactDigest,
      commonNonadaptiveSubsetEstablished: selectedId !== null,
      scenarioPopulationCompletenessEstablished: false as const,
      nonanticipativePairPolicyEstablished: false as const,
      probabilityGuaranteeEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
