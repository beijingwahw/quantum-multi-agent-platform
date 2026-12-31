import { createHash } from 'node:crypto';
import { validateDeclaredDecoderMenuNoise } from './declared-decoder-menu-noise.js';
import {
  selectPackedDualSpinRepeatedFaultMenu,
  type PackedDualSpinRepeatedFaultMenuRequest,
} from './packed-dual-spin-repeated-fault-menu.js';
import { verifyPackedDualSpinRepeatedFaultMenu } from './packed-dual-spin-repeated-fault-menu-replay.js';
import {
  compilePackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactRequest,
} from './packed-dual-spin-decoder-envelope-artifact.js';
import {
  verifyPackedDualSpinDecoderEnvelopeArtifact,
  type PackedDualSpinDecoderEnvelopeArtifactReport,
} from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import {
  optimizeOrderedBoundedResourceChoices,
  type OrderedBoundedResourceChoiceRequest,
} from '../../research/ordered-bounded-resource-choice.js';
import { verifyOrderedBoundedResourceChoices } from '../../research/ordered-bounded-resource-choice-replay.js';
export interface PackedDualSpinDecoderMultiprogramMenuRequest {
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly menu: PackedDualSpinRepeatedFaultMenuRequest;
    readonly decoder: Omit<PackedDualSpinDecoderEnvelopeArtifactRequest, 'repeated' | 'noise'> & {
      readonly noise: Omit<
        PackedDualSpinDecoderEnvelopeArtifactRequest['noise'],
        | 'perLocationOverrides'
        | 'perLocationConditionalPauliProbabilities'
        | 'heraldedFaultLocationIds'
        | 'correlatedLocationPairs'
      >;
    };
  }>;
  readonly maximumTotalPackedDots: number;
  readonly maximumConcurrentJobs: number;
  readonly maximumAggregateDeclaredWork: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
  readonly maximumIndependentChoicePopulation: number;
}
type Classification =
  | 'original-resource-or-restricted-fault-not-certified'
  | 'declared-decoder-proof-withheld'
  | 'declared-model-risk-cap-certified'
  | 'declared-model-risk-cap-excluded'
  | 'declared-model-risk-cap-undecided';
type RiskRow = {
  id: string;
  classification: Classification;
  proof: PackedDualSpinDecoderEnvelopeArtifactReport | null;
  replay: ReturnType<typeof verifyPackedDualSpinDecoderEnvelopeArtifact> | null;
};
type TaskProof = {
  taskId: string;
  resource: ReturnType<typeof selectPackedDualSpinRepeatedFaultMenu>;
  resourceReplay: ReturnType<typeof verifyPackedDualSpinRepeatedFaultMenu>;
  riskRows: RiskRow[];
};
/** Actual same-CSS repeated rail resource menu plus common declared noise
 * rates by location kind. Only independently upper-certified risk options
 * enter the unified resource optimizer; unknowns remain visible. */
export function selectPackedDualSpinDecoderMultiprogramMenu(
  input: PackedDualSpinDecoderMultiprogramMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-ordered-dual-spin-multiprogram-declared-decoder-risk-and-resource-caps' as const,
    n = r.tasks.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 16) ||
    new Set(r.tasks.map((t) => t.id)).size !== n ||
    r.tasks.some(
      (t) =>
        typeof t.id !== 'string' ||
        !t.id.trim() ||
        !safe(t.menu.maximumAggregateDeclaredWork, 1, 10000000000) ||
        !safe(t.menu.candidates.length, 1, 16) ||
        !safe(t.decoder.noise.maximumDecoderWork, 1, 100000000) ||
        !safe(t.decoder.maximumIndependentDecoderWork, 1, 100000000) ||
        'perLocationOverrides' in t.decoder.noise ||
        'perLocationConditionalPauliProbabilities' in t.decoder.noise,
    ) ||
    !safe(r.maximumTotalPackedDots, 1, 1536) ||
    !safe(r.maximumConcurrentJobs, 1, 16) ||
    !safe(r.maximumAggregateDeclaredWork, 1, 100000000000) ||
    !safe(r.maximumStates, 1, 100000) ||
    !safe(r.maximumTransitions, 1, 1000000) ||
    !safe(r.maximumIndependentChoicePopulation, 1, 1000000)
  )
    throw new RangeError('Invalid original decoder multiprogram resource menu');
  for (const task of r.tasks)
    validateDeclaredDecoderMenuNoise(
      task.decoder.noise,
      task.decoder.maximumDeclaredOptimalLogicalFailure,
    );
  const declared = r.tasks.reduce(
    (s, t) =>
      s +
      2 * t.menu.maximumAggregateDeclaredWork +
      t.menu.candidates.length *
        (t.decoder.noise.maximumDecoderWork + t.decoder.maximumIndependentDecoderWork),
    0,
  );
  if (declared > r.maximumAggregateDeclaredWork)
    throw new RangeError('Original decoder multiprogram aggregate model work cap exceeded');
  const proofs: TaskProof[] = [],
    tasks: Array<OrderedBoundedResourceChoiceRequest['tasks'][number]> = [];
  for (const t of r.tasks) {
    const resource = selectPackedDualSpinRepeatedFaultMenu(t.menu),
      resourceReplay = verifyPackedDualSpinRepeatedFaultMenu(t.menu, resource);
    if (!resourceReplay.certificate)
      return {
        status: 'decoder-multiprogram-original-resource-menu-withheld' as const,
        scope,
        certificate: null,
      };
    const riskRows: RiskRow[] = [],
      choices: Array<OrderedBoundedResourceChoiceRequest['tasks'][number]['choices'][number]> = [];
    for (const [i, x] of t.menu.candidates.entries()) {
      const row = resourceReplay.certificate.rows[i]!;
      if (
        row.classification !== 'verified-declared-resource-and-restricted-fault-caps' ||
        !row.resources
      ) {
        riskRows.push({
          id: x.id,
          classification: 'original-resource-or-restricted-fault-not-certified',
          proof: null,
          replay: null,
        });
        continue;
      }
      const model: PackedDualSpinDecoderEnvelopeArtifactRequest = {
          ...t.decoder,
          repeated: x.plan,
        },
        proof = compilePackedDualSpinDecoderEnvelopeArtifact(model),
        replay = verifyPackedDualSpinDecoderEnvelopeArtifact(model, proof);
      const classification =
        replay.certificate?.risk.classification ?? 'declared-decoder-proof-withheld';
      riskRows.push({ id: x.id, classification, proof, replay });
      if (
        classification === 'declared-model-risk-cap-certified' &&
        replay.certificate &&
        JSON.stringify(row.resources) === JSON.stringify(replay.certificate.repeatedResources)
      )
        choices.push({
          sourceIndex: i,
          id: x.id,
          units: row.resources.packedDotCount,
          costTicks: row.resources.totalRepeatedCycleTicks,
        });
      else if (classification === 'declared-model-risk-cap-certified')
        throw new Error(
          'Original decoder risk artifact does not bind identical repeated resources',
        );
    }
    proofs.push({ taskId: t.id, resource, resourceReplay, riskRows });
    tasks.push({ id: t.id, choices });
  }
  const choiceRequest = {
      tasks,
      maximumTotalUnits: r.maximumTotalPackedDots,
      maximumConcurrentTasks: r.maximumConcurrentJobs,
      maximumStates: r.maximumStates,
      maximumTransitions: r.maximumTransitions,
    },
    choice = optimizeOrderedBoundedResourceChoices(choiceRequest),
    choiceReplay = verifyOrderedBoundedResourceChoices(
      choiceRequest,
      choice,
      r.maximumIndependentChoicePopulation,
    );
  if (!choiceReplay.certificate)
    return {
      status: 'decoder-multiprogram-independent-resource-choice-withheld' as const,
      scope,
      certificate: null,
    };
  const e = choiceReplay.certificate,
    ledger = {
      selected: e.selected.map((x) => ({
        taskId: x.taskId,
        planId: x.choiceId,
        packedDots: x.units,
        repeatedCycleTicks: x.costTicks,
      })),
      totalPackedDots: e.totalUnits,
      totalRepeatedCycleTicks: e.totalCostTicks,
      concurrentJobs: e.concurrentTasks,
      admissionVector: e.admissionVector,
    },
    certificate = {
      proofs,
      choiceRequest,
      choice,
      choiceReplay,
      ledger,
      aggregateDeclaredWork: declared,
      optimalAmongVerifiedDeclaredRiskAndResourceCandidatesEstablished: true as const,
      globalAcrossWithheldCandidatesEstablished: false as const,
      actualPhysicalLogicalFailureRateEstablished: false as const,
      physicalCoexecutionEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'verified-declared-dual-spin-decoder-multiprogram-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
