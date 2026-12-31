import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  ProjectiveQpeRequest,
  ProjectiveQpeResources,
  evaluateProjectiveQpeCost,
} from './projective-qpe-cost-ledger.js';
export interface ProjectiveQpeCostLedgerReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independent per-eigenlevel expected path-cost accumulation. Unlike
 * the primary stage-vector update, each initial mass contributes its
 * whole reach sequence and all conditional costs before reduction. */
export function verifyProjectiveQpeCost(
  r: ProjectiveQpeRequest,
  e: ReturnType<typeof evaluateProjectiveQpeCost>,
): ProjectiveQpeCostLedgerReplayReport {
  try {
    const label = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 256;
    const resource = (x: ProjectiveQpeResources) =>
      Number.isSafeInteger(x.ticks) &&
      x.ticks > 0 &&
      Number.isSafeInteger(x.physicalQubits) &&
      x.physicalQubits > 0;
    if (
      ![r.contextId, r.modelDigest].every(label) ||
      !Object.is(r.assumptions, 'diagonal-commuting-filters-iid-restarts') ||
      r.levels.length < 1 ||
      r.levels.length > 512 ||
      r.filters.length > 128 ||
      !resource(r.preparation) ||
      !resource(r.phaseEstimation)
    )
      throw new Error('Invalid original exact QPE ledger model');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n);
    const prob = (x: { numerator: string; denominator: string }) => {
      const v = parseExactProbabilityFraction(x.numerator, x.denominator, r.maxRationalBits);
      return a.f(v.p, v.q);
    };
    const div = (x: SignedRational, y: SignedRational) =>
      y.n === 0n ? null : a.mul(x, a.f(y.d, y.n));
    const show = (x: SignedRational | null) => (x === null ? null : serializeSignedRational(x));
    const ids = new Set(r.levels.map((l) => l.id));
    if (
      ids.size !== r.levels.length ||
      r.levels.some((l) => !label(l.id) || typeof l.target !== 'boolean')
    )
      throw new Error('Invalid original eigenlevel population');
    const fs = new Set<string>();
    const tables = r.filters.map((f) => {
      if (!label(f.id) || fs.has(f.id) || !resource(f.resources) || f.survival.length !== ids.size)
        throw new Error('Invalid original filter population or resources');
      fs.add(f.id);
      const table = new Map<string, SignedRational>();
      for (const v of f.survival) {
        if (!ids.has(v.levelId) || table.has(v.levelId))
          throw new Error('Unknown or duplicate original filter level');
        table.set(v.levelId, prob(v.probability));
      }
      return table;
    });
    const reaches = Array<SignedRational>(r.filters.length).fill(zero),
      passes = Array<SignedRational>(r.filters.length).fill(zero),
      qualifiedStages = Array<SignedRational>(r.filters.length).fill(zero);
    let initial = zero,
      baselineHit = zero,
      pass = zero,
      qualified = zero,
      ticks = zero,
      volume = zero;
    const cost = (x: ProjectiveQpeResources) => a.f(BigInt(x.ticks));
    const vol = (x: ProjectiveQpeResources) => a.f(BigInt(x.ticks) * BigInt(x.physicalQubits));
    for (const level of r.levels) {
      const mass = prob(level.initialMass),
        readout = prob(level.qpeTargetReadout),
        target = level.target ? readout : zero;
      initial = a.add(initial, mass);
      baselineHit = a.add(baselineHit, a.mul(mass, target));
      let weight = mass,
        levelTicks = a.mul(mass, cost(r.preparation)),
        levelVolume = a.mul(mass, vol(r.preparation));
      for (let i = 0; i < tables.length; i++) {
        reaches[i] = a.add(reaches[i]!, weight);
        const f = r.filters[i]!;
        levelTicks = a.add(levelTicks, a.mul(weight, cost(f.resources)));
        levelVolume = a.add(levelVolume, a.mul(weight, vol(f.resources)));
        weight = a.mul(weight, tables[i]!.get(level.id)!);
        passes[i] = a.add(passes[i]!, weight);
        qualifiedStages[i] = a.add(qualifiedStages[i]!, a.mul(weight, target));
      }
      pass = a.add(pass, weight);
      qualified = a.add(qualified, a.mul(weight, target));
      ticks = a.add(ticks, a.add(levelTicks, a.mul(weight, cost(r.phaseEstimation))));
      volume = a.add(volume, a.add(levelVolume, a.mul(weight, vol(r.phaseEstimation))));
    }
    if (a.sub(initial, one).n !== 0n || a.sub(qualified, baselineHit).n > 0n)
      throw new Error('Initial or unconditional mass invariant differs');
    const baselineTicks = a.add(cost(r.preparation), cost(r.phaseEstimation)),
      baselineVolume = a.add(vol(r.preparation), vol(r.phaseEstimation));
    const base = div(baselineTicks, baselineHit),
      projected = div(ticks, qualified);
    const preference =
      projected === null
        ? base === null
          ? 'neither'
          : 'baseline'
        : base === null
          ? 'projected'
          : a.sub(projected, base).n < 0n
            ? 'projected'
            : a.sub(projected, base).n > 0n
              ? 'baseline'
              : 'tie';
    const stages = r.filters.map((f, i) => ({
      id: f.id,
      reach: show(reaches[i]!),
      acceptedJoint: show(passes[i]!),
      qualifiedJoint: show(qualifiedStages[i]!),
    }));
    const peak = Math.max(
      r.preparation.physicalQubits,
      ...r.filters.flatMap((f, i) => (reaches[i]!.n > 0n ? [f.resources.physicalQubits] : [])),
      ...(pass.n > 0n ? [r.phaseEstimation.physicalQubits] : []),
    );
    const baseline = {
      jointQualifiedProbability: show(baselineHit),
      ticksPerAttempt: show(baselineTicks),
      expectedTicksPerQualified: show(base),
      expectedVolumePerQualified: show(div(baselineVolume, baselineHit)),
      peakPhysicalQubits: Math.max(r.preparation.physicalQubits, r.phaseEstimation.physicalQubits),
    };
    const projection = {
      passProbability: show(pass),
      conditionalQualifiedProbability: show(div(qualified, pass)),
      jointQualifiedProbability: show(qualified),
      ticksPerAttempt: show(ticks),
      expectedTicksPerQualified: show(projected),
      expectedVolumePerQualified: show(div(volume, qualified)),
      peakPhysicalQubits: peak,
    };
    if (
      e.digest !== createHash('sha256').update(JSON.stringify(r)).digest('hex') ||
      JSON.stringify(e.stages) !== JSON.stringify(stages) ||
      JSON.stringify(e.baseline) !== JSON.stringify(baseline) ||
      JSON.stringify(e.projected) !== JSON.stringify(projection) ||
      e.preservesUnconditionalQualifiedMass !== (a.sub(qualified, baselineHit).n === 0n) ||
      !Object.is(e.unconditionalMassIncreased, false) ||
      e.preferredExpectedTickRoute !== preference ||
      !Object.is(e.scope, 'declared-commuting-diagonal-filters-and-iid-restarts-not-hardware')
    )
      throw new Error('Independent exact projective QPE path-cost ledger mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
