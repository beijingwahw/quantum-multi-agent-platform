import { createHash } from 'node:crypto';
import { QuantumStateVector, isValidAssignment } from '../core/quantum-optimizer.js';
import {
  prepareProbabilitySampler,
  assertUnitStateProbabilityMass,
} from '../core/solver-common.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import { mulberry32 } from '../utils/rng.js';
import { certifyRoundedColoredQuotaIsing } from './rounded-colored-quota-ising.js';
import type { ExactColoredQuotaQuboRequest } from './exact-colored-quota-qubo.js';

export interface CertifiedQuotaIsingSimulatorRequest extends ExactColoredQuotaQuboRequest {
  readonly gamma: readonly number[];
  readonly beta: readonly number[];
  readonly seed: number;
  readonly shots: number;
  readonly maxSimulatorWork: number;
}

/** Actual project statevector simulation of the certified expanded-slack
 * Ising objective. Fixed caller-declared angles, no variational-training or
 * hardware claim. Every shot includes the slack coordinates without repair. */
export function prepareCertifiedQuotaIsingSimulator(input: CertifiedQuotaIsingSimulatorRequest) {
  const r = structuredClone(input),
    layers = r.gamma.length;
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    layers < 1 ||
    layers > 16 ||
    r.beta.length !== layers ||
    [...r.gamma, ...r.beta].some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6) ||
    !safe(r.seed, 0, 0xffffffff) ||
    !safe(r.shots, 1, 100000) ||
    !safe(r.maxSimulatorWork, 1, 20000000)
  )
    throw new RangeError('Invalid bounded quota Ising simulation manifest');
  const rounded = certifyRoundedColoredQuotaIsing(r);
  const scope = 'fixed-angle-expanded-slack-statevector-simulator-no-training-no-hardware' as const;
  if (rounded.model === null) return { status: rounded.status, scope, prepared: null };
  const model = rounded.model,
    proof = rounded.proof,
    n = model.variables,
    dim = 2 ** n;
  const p = r.problem,
    m = p.taskIds.length,
    a = p.agentIds.length;
  const work =
    dim *
      (n +
        model.j.length +
        layers * (n + 1) +
        p.couplings.size +
        model.baseVariables +
        model.slack.reduce((s, q) => s + q.terms.length, 0) +
        r.quotas.length +
        1) +
    dim * r.shots;
  if (n > 14 || work > r.maxSimulatorWork)
    return { status: 'simulation-work-budget-exhausted' as const, scope, prepared: null };
  const offset = exactBinary64Units(model.offset),
    h = model.h.map(exactBinary64Units),
    j = model.j.map((e) => ({ ...e, v: exactBinary64Units(e.value) }));
  const energies = Array<bigint>(dim);
  let min: bigint | null = null,
    max: bigint | null = null;
  const bit = (mask: number, i: number) => (mask >> i) & 1;
  for (let mask = 0; mask < dim; mask++) {
    const z = (i: number) => 1 - 2 * bit(mask, i);
    const e =
      h.reduce((s, v, i) => s + v * BigInt(z(i)), offset) +
      j.reduce((s, v) => s + v.v * BigInt(z(v.left) * z(v.right)), 0n);
    energies[mask] = e;
    if (min === null || e < min) min = e;
    if (max === null || e > max) max = e;
  }
  if (min === null || max === null) throw new Error('Empty quota Ising spectrum');
  const lo = min,
    span = max - min,
    normalized = new Float64Array(dim),
    seen = new Map<number, bigint>();
  let normalizationOrderPreserved = true;
  for (const [i, e] of energies.entries()) {
    const x = span === 0n ? 0 : roundExactBinary64Units((e - lo) << 1074n, span);
    if (x === null) throw new Error('Normalized quota Ising spectrum overflow');
    const old = seen.get(x);
    if (old !== undefined && old !== e) normalizationOrderPreserved = false;
    seen.set(x, e);
    normalized[i] = x;
  }
  const welfare = exactQpuWelfareModel(p),
    target = BigInt(proof.exactOptimumWelfareNumerator);
  const colors = new Map(r.quotas.map((q, i) => [q.color, i]));
  const classify = (mask: number) => {
    const assignment = Array.from({ length: m }, (_, t) => {
      let selected = -1;
      for (let k = 0; k < a; k++)
        if (bit(mask, t * a + k) === 1) {
          if (selected !== -1) return -1;
          selected = k;
        }
      return selected;
    });
    if (!isValidAssignment(p, assignment))
      return { hard: false, strict: false, slack: false, optimal: false };
    const amounts = Array<number>(r.quotas.length).fill(0);
    for (const [t, k] of assignment.entries()) {
      const e = r.labels[t]![k];
      if (e) amounts[colors.get(e.color)!]! += e.units;
    }
    const strict = model.slack.every((q, i) => amounts[i]! >= q.minimumUnits);
    const slack =
      strict &&
      model.slack.every(
        (q, i) =>
          amounts[i]! - q.minimumUnits ===
          q.terms.reduce((s, e) => s + e.weight * bit(mask, e.index), 0),
      );
    return { hard: true, strict, slack, optimal: strict && welfare.score(assignment) === target };
  };
  let grounds = 0;
  for (const [mask, e] of energies.entries())
    if (e === lo) {
      const c = classify(mask);
      grounds++;
      if (!c.slack || !c.optimal)
        throw new Error('Rounded quota Ising ground state contradicts strict certificate');
    }
  const sample = (gamma: readonly number[], beta: readonly number[], seed: number) => {
    if (
      gamma.length !== layers ||
      beta.length !== layers ||
      [...gamma, ...beta].some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6) ||
      !safe(seed, 0, 0xffffffff)
    )
      throw new RangeError('Invalid prepared quota Ising evaluation parameters');
    const circuit = new QuantumStateVector(n);
    circuit.setUniformSuperposition();
    for (let l = 0; l < layers; l++) {
      circuit.applyCostPhase(gamma[l]!, normalized);
      circuit.applyMixer(beta[l]!);
    }
    const sampler = prepareProbabilitySampler(circuit.probabilities()),
      rng = mulberry32(seed),
      counts = new Map<number, number>();
    assertUnitStateProbabilityMass(sampler.mass);
    for (let i = 0; i < r.shots; i++) {
      const s = sampler.sample(rng);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    let hard = 0,
      strict = 0,
      slack = 0,
      optimum = 0,
      ground = 0;
    const lossCounts = new Map<number, number>();
    const outcomes = [...counts]
      .sort(([x], [y]) => x - y)
      .map(([mask, count]) => {
        const value = normalized[mask]!;
        lossCounts.set(value, (lossCounts.get(value) ?? 0) + count);
        const c = classify(mask);
        if (c.hard) hard += count;
        if (c.strict) strict += count;
        if (c.slack) slack += count;
        if (c.slack && c.optimal) optimum += count;
        if (energies[mask] === lo) ground += count;
        return { bits: Array.from({ length: n }, (_, i) => String(bit(mask, i))).join(''), count };
      });
    const executionId = createHash('sha256')
      .update(
        JSON.stringify({
          basis: 'fixed-angle-quota-ising-sim-v1',
          modelDigest: model.digest,
          gamma,
          beta,
          seed,
          shots: r.shots,
          outcomes,
        }),
      )
      .digest('hex');
    return {
      status: 'simulated' as const,
      scope,
      evidence: {
        executionId,
        sourceRoundedModelDigest: model.digest,
        work,
        variables: n,
        layers,
        shots: r.shots,
        normalizationOrderPreserved,
        exactNominalGroundStates: grounds,
        hardFeasibleShots: hard,
        strictQuotaShots: strict,
        slackConsistentShots: slack,
        encodedExactOptimalShots: optimum,
        exactRoundedGroundShots: ground,
        outcomes,
        normalizedLossOutcomes: [...lossCounts]
          .sort(([x], [y]) => x - y)
          .map(([value, count]) => ({ value, count })),
        evidenceOrigin: 'simulated' as const,
        quantumAdvantageClaimAllowed: false as const,
      },
    };
  };
  return {
    status: 'prepared' as const,
    scope,
    prepared: {
      modelDigest: model.digest,
      work,
      variables: n,
      layers,
      normalizationOrderPreserved,
      sample,
    },
  };
}

/** Fixed-angle public wrapper uses the same prepared evaluator as the budgeted optimizer. */
export function simulateCertifiedQuotaIsingQaoa(input: CertifiedQuotaIsingSimulatorRequest) {
  const r = structuredClone(input),
    result = prepareCertifiedQuotaIsingSimulator(r);
  if (result.prepared === null)
    return { status: result.status, scope: result.scope, evidence: null };
  return result.prepared.sample(r.gamma, r.beta, r.seed);
}
