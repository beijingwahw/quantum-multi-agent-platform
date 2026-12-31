import { createHash } from 'node:crypto';
import { validateDeclaredDecoderMenuNoise } from './declared-decoder-menu-noise.js';
import { verifyPackedDualSpinRepeatedFaultMenu } from './packed-dual-spin-repeated-fault-menu-replay.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import { verifyOrderedBoundedResourceChoices } from '../../research/ordered-bounded-resource-choice-replay.js';
import type { OrderedBoundedResourceChoiceRequest } from '../../research/ordered-bounded-resource-choice.js';
import type {
  PackedDualSpinDecoderMultiprogramMenuRequest,
  selectPackedDualSpinDecoderMultiprogramMenu,
} from './packed-dual-spin-decoder-multiprogram-menu.js';
export type PackedDualSpinDecoderMultiprogramMenuReport = ReturnType<
  typeof selectPackedDualSpinDecoderMultiprogramMenu
>;
export function verifyPackedDualSpinDecoderMultiprogramMenu(
  input: PackedDualSpinDecoderMultiprogramMenuRequest,
  claimed: PackedDualSpinDecoderMultiprogramMenuReport,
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
    const n = r.tasks.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 16) ||
      c.proofs.length !== n ||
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
      return mismatch('Original decoder multiprogram resource menu caps invalid');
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
      return mismatch('Original decoder multiprogram aggregate model work cap exceeded');
    type Proofs = NonNullable<PackedDualSpinDecoderMultiprogramMenuReport['certificate']>['proofs'];
    const tasks: Array<OrderedBoundedResourceChoiceRequest['tasks'][number]> = [],
      proofs: Proofs = [];
    for (const [j, t] of r.tasks.entries()) {
      const q: Proofs[number] = c.proofs[j]!,
        resourceReplay = verifyPackedDualSpinRepeatedFaultMenu(t.menu, q.resource);
      if (
        q.taskId !== t.id ||
        !resourceReplay.certificate ||
        q.riskRows.length !== t.menu.candidates.length ||
        JSON.stringify(resourceReplay) !== JSON.stringify(q.resourceReplay)
      )
        return mismatch('Original resource menu or task candidate identity differs');
      const riskRows: Proofs[number]['riskRows'] = [],
        choices: Array<OrderedBoundedResourceChoiceRequest['tasks'][number]['choices'][number]> =
          [];
      for (const [i, x] of t.menu.candidates.entries()) {
        const base = resourceReplay.certificate.rows[i]!,
          risk = q.riskRows[i]!;
        if (risk.id !== x.id) return mismatch('Original decoder plan identity differs');
        if (
          base.classification !== 'verified-declared-resource-and-restricted-fault-caps' ||
          !base.resources
        ) {
          const expected = {
            id: x.id,
            classification: 'original-resource-or-restricted-fault-not-certified' as const,
            proof: null,
            replay: null,
          };
          if (JSON.stringify(risk) !== JSON.stringify(expected))
            return mismatch('Original resource-ineligible row altered');
          riskRows.push(expected);
          continue;
        }
        if (!risk.proof)
          return mismatch('Original eligible resource candidate missing decoder proof');
        const replay = verifyPackedDualSpinDecoderEnvelopeArtifact(
            { ...t.decoder, repeated: x.plan },
            risk.proof,
          ),
          classification =
            replay.certificate?.risk.classification ?? 'declared-decoder-proof-withheld';
        if (
          classification !== risk.classification ||
          JSON.stringify(replay) !== JSON.stringify(risk.replay)
        )
          return mismatch('Original independent declared decoder risk classification differs');
        riskRows.push({ id: x.id, classification, proof: risk.proof, replay });
        if (classification === 'declared-model-risk-cap-certified') {
          if (
            !replay.certificate ||
            JSON.stringify(base.resources) !== JSON.stringify(replay.certificate.repeatedResources)
          )
            return mismatch('Original risk and resource artifact do not refer to identical timing');
          choices.push({
            sourceIndex: i,
            id: x.id,
            units: base.resources.packedDotCount,
            costTicks: base.resources.totalRepeatedCycleTicks,
          });
        }
      }
      tasks.push({ id: t.id, choices });
      proofs.push({ taskId: t.id, resource: q.resource, resourceReplay, riskRows });
    }
    const choiceRequest = {
      tasks,
      maximumTotalUnits: r.maximumTotalPackedDots,
      maximumConcurrentTasks: r.maximumConcurrentJobs,
      maximumStates: r.maximumStates,
      maximumTransitions: r.maximumTransitions,
    };
    if (JSON.stringify(choiceRequest) !== JSON.stringify(c.choiceRequest))
      return mismatch('Original certified risk-qualified option population differs');
    const replay = verifyOrderedBoundedResourceChoices(
      choiceRequest,
      c.choice,
      r.maximumIndependentChoicePopulation,
    );
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.choiceReplay))
      return mismatch('Original independent exact risk-qualified resource optimum differs');
    const e = replay.certificate,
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
      expected = {
        proofs,
        choiceRequest,
        choice: c.choice,
        choiceReplay: replay,
        ledger,
        aggregateDeclaredWork: declared,
        optimalAmongVerifiedDeclaredRiskAndResourceCandidatesEstablished: true as const,
        globalAcrossWithheldCandidatesEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        physicalCoexecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-dual-spin-decoder-multiprogram-menu') ||
      !Object.is(
        p.scope,
        'finite-ordered-dual-spin-multiprogram-declared-decoder-risk-and-resource-caps',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original risk-qualified ordered resource ledger, scope or cap differs');
    return {
      status: 'independently-verified-declared-dual-spin-decoder-multiprogram-menu' as const,
      certificate: {
        artifactDigest: digest,
        ledger,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        physicalCoexecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
