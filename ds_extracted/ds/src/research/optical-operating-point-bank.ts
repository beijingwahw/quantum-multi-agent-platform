import { createHash } from 'node:crypto';
import {
  evaluateOpticalModeLinkPipeline,
  type OpticalModeLinkPipelineRequest,
} from './optical-mode-link-pipeline.js';
import { parseExactProbabilityFraction, serializeExactProbability } from './exact-probability.js';
import { boundedComplexRational } from './bounded-complex-rational.js';
import type { OpticalLinkProbability } from './optical-bell-link-budget.js';
export interface OpticalOperatingPointBankRequest {
  readonly contextId: string;
  readonly minimumClickConditionalBellFidelity: OpticalLinkProbability;
  readonly candidates: ReadonlyArray<{
    readonly candidateId: string;
    readonly scenarios: ReadonlyArray<{
      readonly scenarioId: string;
      readonly pipeline: OpticalModeLinkPipelineRequest;
    }>;
  }>;
  readonly maxIntegerBits: number;
}
const cmpId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const cmp = (
  a: { numerator: string; denominator: string },
  b: { numerator: string; denominator: string },
) => BigInt(a.numerator) * BigInt(b.denominator) - BigInt(b.numerator) * BigInt(a.denominator);
const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
/** Exhaustive robust choice over a finite declared operating-point bank. All
 * candidates share the same scenario IDs and fixed source/transport/atom
 * capacity in each scenario. Common mask commands cannot change with the
 * uncertainty scenario; physical response may. No intrinsic rate is used as
 * an operational objective. No iid, calibration, or hardware claim follows. */
export function selectOpticalOperatingPoint(r: OpticalOperatingPointBankRequest) {
  const bits = r.maxIntegerBits;
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    r.candidates.length < 1 ||
    r.candidates.length > 16 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 4096
  )
    throw new RangeError('Invalid optical operating-point bank');
  const p = (v: OpticalLinkProbability) =>
    serializeExactProbability(parseExactProbabilityFraction(v.numerator, v.denominator, bits));
  const target = p(r.minimumClickConditionalBellFidelity),
    A = boundedComplexRational(bits),
    ids = new Set<string>(),
    scenarioContexts = new Map<string, string>();
  const maskCommand = (node: OpticalModeLinkPipelineRequest['nodeA']) => ({
    cells: node.mode.cells.map((x) => x.id).sort(cmpId),
    mask:
      node.mode.compensation === undefined
        ? null
        : {
            duration: node.mode.compensation.additionalDurationPicoseconds,
            phases: [...node.mode.compensation.phaseByCell]
              .sort((a, b) => cmpId(a.cellId, b.cellId))
              .map((x) => [x.cellId, A.serialize(A.pc(x.phase))]),
          },
  });
  const sharedResources = (x: OpticalModeLinkPipelineRequest) =>
    hash({
      sourcePeriod: x.minimumSourceIntervalPicoseconds,
      atomsA: x.nodeA.baseCycle.communicationAtoms,
      atomsB: x.nodeB.baseCycle.communicationAtoms,
      source: p(x.sourceProbability),
      input: p(x.inputTransmission),
      output: p(x.outputTransmission),
      conversion: p(x.conversionEfficiency),
      detector: p(x.detectorEfficiency),
    });
  let expectedScenarios: string[] | null = null;
  const outcomes = [...r.candidates]
    .sort((a, b) => cmpId(a.candidateId, b.candidateId))
    .map((c) => {
      if (
        typeof c.candidateId !== 'string' ||
        c.candidateId.length === 0 ||
        c.candidateId.length > 256 ||
        ids.has(c.candidateId) ||
        c.scenarios.length < 1 ||
        c.scenarios.length > 16
      )
        throw new RangeError('Invalid or duplicate optical candidate');
      ids.add(c.candidateId);
      const scenarios = [...c.scenarios].sort((a, b) => cmpId(a.scenarioId, b.scenarioId)),
        scenarioIds = scenarios.map((s) => s.scenarioId);
      if (
        scenarioIds.some((s) => typeof s !== 'string' || s.length === 0 || s.length > 256) ||
        new Set(scenarioIds).size !== scenarioIds.length
      )
        throw new RangeError('Invalid or duplicate optical scenario');
      if (expectedScenarios === null) expectedScenarios = scenarioIds;
      else if (JSON.stringify(expectedScenarios) !== JSON.stringify(scenarioIds))
        throw new RangeError('Incomplete matched optical scenario bank');
      let command: string | null = null;
      const runs = scenarios.map((s) => {
        const resource = sharedResources(s.pipeline),
          previous = scenarioContexts.get(s.scenarioId);
        if (previous !== undefined && resource !== previous)
          throw new RangeError('Mismatched optical operating-point resources');
        scenarioContexts.set(s.scenarioId, resource);
        const current = hash([maskCommand(s.pipeline.nodeA), maskCommand(s.pipeline.nodeB)]);
        if (command !== null && current !== command)
          throw new RangeError('Optical mask command changes across uncertainty scenarios');
        command = current;
        const run = evaluateOpticalModeLinkPipeline(s.pipeline);
        return {
          scenarioId: s.scenarioId,
          digest: run.pipelineDigest,
          acceptedRate: run.link.acceptedHeraldRate,
          conditionalFidelityLower: run.link.clickConditionalBellFidelity?.lower ?? null,
          trueAcceptedBellFidelityDefined: run.trueAcceptedBellFidelityDefined,
        };
      });
      const worstRate = runs.reduce((a, b) =>
        cmp(a.acceptedRate, b.acceptedRate) <= 0 ? a : b,
      ).acceptedRate;
      let worstFidelity: typeof target | null = null;
      let fidelityUndefined = false;
      for (const run of runs) {
        const f = run.conditionalFidelityLower;
        if (f === null) {
          fidelityUndefined = true;
          break;
        }
        if (worstFidelity === null || cmp(f, worstFidelity) < 0n) worstFidelity = f;
      }
      const feasible =
        !fidelityUndefined &&
        worstFidelity !== null &&
        cmp(worstFidelity, target) >= 0n &&
        runs.every(
          (x) => x.trueAcceptedBellFidelityDefined && BigInt(x.acceptedRate.numerator) > 0n,
        );
      return {
        candidateId: c.candidateId,
        maskCommandDigest: command,
        feasible,
        worstAcceptedRate: worstRate,
        worstConditionalFidelity: fidelityUndefined ? null : worstFidelity,
        runs,
      };
    });
  const feasible = outcomes
    .filter((x) => x.feasible)
    .sort((a, b) => {
      const rate = cmp(b.worstAcceptedRate, a.worstAcceptedRate);
      return rate > 0n ? 1 : rate < 0n ? -1 : cmpId(a.candidateId, b.candidateId);
    });
  return {
    bankDigest: hash({
      contextId: r.contextId,
      target,
      resources: [...scenarioContexts].sort(([a], [b]) => cmpId(a, b)),
      candidates: outcomes.map((x) => ({
        id: x.candidateId,
        command: x.maskCommandDigest,
        scenarios: x.runs.map((s) => [s.scenarioId, s.digest]),
      })),
    }),
    minimumClickConditionalBellFidelity: target,
    selectedCandidateId: feasible[0]?.candidateId ?? null,
    criterion: 'max-min operational accepted herald rate' as const,
    candidateOutcomes: outcomes,
    evidenceOrigin: 'declared-model' as const,
    confidenceClaimAllowed: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
