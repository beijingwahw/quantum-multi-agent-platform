import { createHash } from 'node:crypto';
import { verifyExponentWeightedPrimeQuditDistillation } from './exponent-weighted-prime-qudit-distillation-replay.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
import type {
  ExponentWeightedPrimeQuditCorrelatedRoundRequest,
  evaluateExponentWeightedPrimeQuditCorrelatedRound,
} from './exponent-weighted-prime-qudit-correlated-round.js';
export interface ExponentWeightedPrimeQuditCorrelatedRoundReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independent explicit syndrome/logical vector convolution of original
 * accepted parent block joint outcomes; no within-block product shortcut. */
export function verifyExponentWeightedPrimeQuditCorrelatedRound(
  r: ExponentWeightedPrimeQuditCorrelatedRoundRequest,
  e: ReturnType<typeof evaluateExponentWeightedPrimeQuditCorrelatedRound>,
): ExponentWeightedPrimeQuditCorrelatedRoundReplayReport {
  try {
    const parent = e.parent,
      target = e.target,
      parentReplay = verifyExponentWeightedPrimeQuditDistillation(r.parent, parent),
      targetReplay = verifyExponentWeightedPrimeQuditPuncture(r.target, target);
    if (
      !parentReplay.valid ||
      !targetReplay.valid ||
      !target.distanceAtLeastTwo ||
      parent.code.prime !== target.prime ||
      JSON.stringify(parentReplay) !== JSON.stringify(e.parentReplay) ||
      JSON.stringify(targetReplay) !== JSON.stringify(e.targetReplay)
    )
      throw new Error('Original parent/target independent proof withheld');
    const p = target.prime,
      n = target.physicalInputs,
      h = target.checks.length,
      k = target.logicalOutputs,
      safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      n > 128 ||
      r.sourceBlocks.length < 1 ||
      r.sourceBlocks.length > 128 ||
      !safe(r.maxStates, 1, 262144) ||
      !safe(r.maxTransitions, 1, 10000000) ||
      !safe(r.maxIntegerBits, 1, 16384) ||
      !Number.isSafeInteger(p ** (h + k)) ||
      p ** (h + k) > r.maxStates
    )
      throw new Error('Invalid original correlated response bounds');
    const checked = (x: bigint) => {
      if (x.toString(2).length > r.maxIntegerBits)
        throw new Error('Original correlated integer bound exceeded');
      return x;
    };
    const ratio = (n: bigint, d: bigint) => {
      if (d === 0n) return null;
      let a = d,
        b = n;
      while (b !== 0n) {
        const x = a % b;
        a = b;
        b = x;
      }
      return { numerator: String(n / a), denominator: String(d / a) };
    };
    const conversionRoots = target.physicalInputExponents.map((g) => {
      for (let x = 1; x < p; x++) if ((x * x * x) % p === g) return x;
      throw new Error('Original target outside reference cube class');
    });
    const ids = r.sourceBlocks.map((b) => b.id),
      sites = r.sourceBlocks.flatMap((b) => b.slots.map((s) => s.targetSite));
    if (
      new Set(ids).size !== ids.length ||
      ids.some((x) => typeof x !== 'string' || !x.trim()) ||
      sites.length !== n ||
      new Set(sites).size !== n ||
      sites.some((x) => !safe(x, 0, n - 1)) ||
      r.sourceBlocks.some(
        (b) =>
          b.slots.length < 1 ||
          b.slots.length > parent.code.logicalOutputs ||
          new Set(b.slots.map((s) => s.parentOutput)).size !== b.slots.length ||
          b.slots.some((s) => !safe(s.parentOutput, 0, parent.code.logicalOutputs - 1)),
      )
    )
      throw new Error('Original independent parent block source population differs');
    const parentTotal = r.parent.siteWeights.reduce(
      (s, row) => checked(s * row.reduce((t, x) => t + BigInt(x), 0n)),
      1n,
    );
    const outcomes = parent.acceptedLogicalMass.map((x) => {
      if (x.mass === null) throw new Error('Missing original accepted joint mass');
      const denominator = BigInt(x.mass.denominator);
      if (parentTotal % denominator !== 0n)
        throw new Error('Original parent accepted mass denominator mismatch');
      const digits = Array.from(
        { length: parent.code.logicalOutputs },
        (_, j) => Math.floor(x.key / p ** j) % p,
      );
      return { digits, mass: checked(BigInt(x.mass.numerator) * (parentTotal / denominator)) };
    });
    const parentAccepted = outcomes.reduce((s, x) => s + x.mass, 0n);
    if (parentAccepted === 0n) throw new Error('Original parent acceptance zero');
    type State = { v: number[]; mass: bigint };
    const zero = Array<number>(h + k).fill(0);
    let population = new Map<string, State>([[zero.join(','), { v: zero, mass: 1n }]]),
      total = 1n,
      transitions = 0;
    for (const block of r.sourceBlocks) {
      total = checked(total * parentAccepted);
      const next = new Map<string, State>();
      for (const outcome of outcomes) {
        if (outcome.mass === 0n) continue;
        const siteError = Array<number>(n).fill(0);
        for (const slot of block.slots)
          siteError[slot.targetSite] =
            (outcome.digits[slot.parentOutput]! * conversionRoots[slot.targetSite]!) % p;
        const dot = (row: readonly number[]) =>
          row.reduce((s, x, i) => (s + x * siteError[i]!) % p, 0);
        const response = [
          ...target.checks.map(dot),
          ...target.logical.map((row, j) => (dot(row) * target.logicalNormalizationRoots[j]!) % p),
        ];
        for (const prev of population.values()) {
          if (++transitions > r.maxTransitions)
            throw new Error('Original correlated transition bound exceeded');
          const v = prev.v.map((x, j) => (x + response[j]!) % p),
            key = v.join(',');
          next.set(key, {
            v,
            mass: checked((next.get(key)?.mass ?? 0n) + prev.mass * outcome.mass),
          });
        }
      }
      population = next;
    }
    if ([...population.values()].reduce((s, x) => s + x.mass, 0n) !== total)
      throw new Error('Independent correlated mass conservation failed');
    const acceptedLogicalMass: Array<{ key: number; mass: ReturnType<typeof ratio> }> = [],
      marginals = Array<bigint>(k).fill(0n);
    let accepted = 0n,
      any = 0n,
      errors = 0n,
      pairs = 0n;
    for (const { v, mass } of population.values()) {
      if (v.slice(0, h).some((x) => x !== 0)) continue;
      const logical = v.slice(h),
        key = logical.reduce((s, x, i) => s + x * p ** i, 0);
      accepted += mass;
      acceptedLogicalMass.push({ key, mass: ratio(mass, total) });
      if (logical.some((x) => x !== 0)) any += mass;
      for (let j = 0; j < k; j++)
        if (logical[j] !== 0) {
          marginals[j] = marginals[j]! + mass;
          errors += mass;
          for (let i = 0; i < k; i++) if (i !== j && logical[i] !== 0) pairs += mass;
        }
    }
    acceptedLogicalMass.sort((a, b) => a.key - b.key);
    const raw = ratio(
      checked(
        BigInt(r.sourceBlocks.length) * BigInt(parent.code.physicalInputs) * parentTotal * total,
      ),
      checked(BigInt(k) * parentAccepted * accepted),
    );
    const cert = {
      parent,
      parentReplay,
      target,
      targetReplay,
      conversionRoots,
      sourceBlockCount: r.sourceBlocks.length,
      transitions,
      parentAcceptance: ratio(parentAccepted, parentTotal),
      acceptance: ratio(accepted, total),
      conditionalAnyLogicalError: ratio(any, accepted),
      conditionalAverageLogicalError: ratio(errors, accepted * BigInt(k)),
      conditionalMarginals: marginals.map((x) => ratio(x, accepted)),
      conditionalPairError: k > 1 ? ratio(pairs, accepted * BigInt(k * (k - 1))) : null,
      acceptedLogicalMass,
      expectedRawStatesPerOutput: raw,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, cert]))
      .digest('hex');
    if (
      JSON.stringify(e) !==
      JSON.stringify({
        ...cert,
        digest,
        scope: 'exact-correlated-within-independent-accepted-parent-blocks-weighted-qudit-Z-noise',
      })
    )
      throw new Error(
        'Original correlated normalized round distribution, raw cost or scope mismatch',
      );
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
