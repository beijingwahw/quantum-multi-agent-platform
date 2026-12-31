import { createHash } from 'node:crypto';
import type { NeutralAtomLayeredProgramCompositionRequest } from '../../research/neutral-atom-layered-program-composition.js';
import {
  compileNeutralAtomMultiprogramPlanningArtifact,
  type NeutralAtomMultiprogramPlanningArtifactRequest,
} from './neutral-atom-multiprogram-planning-artifact.js';
import { verifyNeutralAtomMultiprogramPlanningArtifact } from './neutral-atom-multiprogram-planning-artifact-replay.js';
export interface NeutralAtomMultiprogramMenuRequest {
  readonly common: Omit<
    NeutralAtomMultiprogramPlanningArtifactRequest,
    'composition' | 'placements'
  > & { readonly composition: Omit<NeutralAtomLayeredProgramCompositionRequest, 'composition'> };
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly sequence: NeutralAtomLayeredProgramCompositionRequest['composition'];
    readonly placements: NeutralAtomMultiprogramPlanningArtifactRequest['placements'];
  }>;
  readonly objective: 'makespan-then-turnaround' | 'turnaround-then-makespan';
  readonly maximumAggregateSearchWork: number;
  readonly maximumAggregateIndependentWork: number;
  readonly maximumAggregateCompositionWork: number;
}
/** Evaluate a finite declared composition/placement menu on the identical
 * original workload, physical reserve and resource caps. Withhold any
 * optimal selection if a candidate cannot be independently verified. */
export function selectNeutralAtomMultiprogramMenu(input: NeutralAtomMultiprogramMenuRequest) {
  const r = structuredClone(input),
    scope = 'verified-finite-multiprogram-composition-menu' as const;
  const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 20000000;
  if (
    !['makespan-then-turnaround', 'turnaround-then-makespan'].includes(r.objective) ||
    r.candidates.length < 1 ||
    r.candidates.length > 256 ||
    ![
      r.maximumAggregateSearchWork,
      r.maximumAggregateIndependentWork,
      r.maximumAggregateCompositionWork,
      r.common.maxSearchWork,
      r.common.resources.maxIndependentWork,
      r.common.composition.maxWork,
    ].every(positive) ||
    BigInt(r.candidates.length) * BigInt(r.common.maxSearchWork) >
      BigInt(r.maximumAggregateSearchWork) ||
    BigInt(r.candidates.length) * BigInt(r.common.resources.maxIndependentWork) >
      BigInt(r.maximumAggregateIndependentWork) ||
    BigInt(r.candidates.length) * BigInt(r.common.composition.maxWork) >
      BigInt(r.maximumAggregateCompositionWork) ||
    new Set(r.candidates.map((c) => c.id)).size !== r.candidates.length ||
    r.candidates.some((c) => typeof c.id !== 'string' || !c.id.trim())
  )
    throw new RangeError('Invalid finite multiprogram menu or aggregate caps');
  const proofs = [],
    rows = [];
  let selectedIndex = -1,
    best: { primary: bigint; secondary: bigint } | null = null;
  for (const candidate of r.candidates) {
    const request = {
      ...r.common,
      composition: { ...r.common.composition, composition: candidate.sequence },
      placements: candidate.placements,
    };
    const proof = compileNeutralAtomMultiprogramPlanningArtifact(request),
      replay = verifyNeutralAtomMultiprogramPlanningArtifact(request, proof);
    if (!replay.certificate)
      return {
        status: 'multiprogram-menu-candidate-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const index = proofs.length;
    proofs.push({ id: candidate.id, proof, replay });
    const c = replay.certificate,
      turnaround =
        c.completion === null
          ? null
          : c.completion.reduce((s, x) => s + BigInt(x.turnaroundTicksToLastNativePulse), 0n);
    rows.push({
      id: candidate.id,
      admitted: c.admitted,
      makespanTicks: c.metrics.minimumTicks,
      sumTurnaroundTicksToLastNativePulse: turnaround === null ? null : String(turnaround),
    });
    if (c.admitted && turnaround !== null && c.metrics.minimumTicks !== null) {
      const makespan = BigInt(c.metrics.minimumTicks),
        value =
          r.objective === 'makespan-then-turnaround'
            ? { primary: makespan, secondary: turnaround }
            : { primary: turnaround, secondary: makespan };
      if (
        !best ||
        value.primary < best.primary ||
        (value.primary === best.primary && value.secondary < best.secondary)
      ) {
        best = value;
        selectedIndex = index;
      }
    }
  }
  const selectedId = selectedIndex < 0 ? null : proofs[selectedIndex]!.id;
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proofs, rows, selectedId]))
    .digest('hex');
  return {
    status: 'verified-finite-multiprogram-menu-selection' as const,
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
