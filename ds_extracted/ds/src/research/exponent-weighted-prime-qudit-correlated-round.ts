import { createHash } from 'node:crypto';
import {
  evaluateExponentWeightedPrimeQuditDistillation,
  type ExponentWeightedPrimeQuditDistillationRequest,
} from './exponent-weighted-prime-qudit-distillation.js';
import { verifyExponentWeightedPrimeQuditDistillation } from './exponent-weighted-prime-qudit-distillation-replay.js';
import {
  deriveExponentWeightedPrimeQuditPuncture,
  type ExponentWeightedPrimeQuditPunctureRequest,
} from './exponent-weighted-prime-qudit-puncture.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditCorrelatedRoundRequest {
  readonly parent: ExponentWeightedPrimeQuditDistillationRequest;
  readonly target: ExponentWeightedPrimeQuditPunctureRequest;
  /** Each named source block is an independent accepted copy of parent.
   * Multiple slots within one block retain the full joint output law. */
  readonly sourceBlocks: ReadonlyArray<{
    readonly id: string;
    readonly slots: ReadonlyArray<{ readonly targetSite: number; readonly parentOutput: number }>;
  }>;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxIntegerBits: number;
}
const ratio = (n: bigint, d: bigint) => {
  if (d === 0n) return null;
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: String(n / a), denominator: String(d / a) };
};
/** Exact finite second-round categorical distribution from independent
 * accepted parent blocks, preserving correlations within each block.
 * Only reference cube-class target inputs may use normalized parent states. */
export function evaluateExponentWeightedPrimeQuditCorrelatedRound(
  input: ExponentWeightedPrimeQuditCorrelatedRoundRequest,
) {
  const r = structuredClone(input),
    parent = evaluateExponentWeightedPrimeQuditDistillation(r.parent),
    parentReplay = verifyExponentWeightedPrimeQuditDistillation(r.parent, parent),
    target = deriveExponentWeightedPrimeQuditPuncture(r.target),
    targetReplay = verifyExponentWeightedPrimeQuditPuncture(r.target, target);
  if (
    !parentReplay.valid ||
    !targetReplay.valid ||
    !target.distanceAtLeastTwo ||
    parent.code.prime !== target.prime
  )
    throw new RangeError('Original parent/target weighted code proof withheld');
  const p = target.prime,
    h = target.checks.length,
    k = target.logicalOutputs,
    n = target.physicalInputs,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 128 ||
    r.sourceBlocks.length < 1 ||
    r.sourceBlocks.length > 128 ||
    !safe(r.maxStates, 1, 262144) ||
    !safe(r.maxTransitions, 1, 10000000) ||
    !safe(r.maxIntegerBits, 1, 16384)
  )
    throw new RangeError('Invalid bounded correlated weighted round');
  const size = p ** (h + k);
  if (!Number.isSafeInteger(size) || size > r.maxStates)
    throw new RangeError('Correlated weighted round state cap exceeded');
  const checked = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Correlated round integer budget exceeded');
    return x;
  };
  const conversionRoots = target.physicalInputExponents.map((g) => {
    const root = Array.from({ length: p - 1 }, (_, i) => i + 1).find((s) => s ** 3 % p === g);
    if (root === undefined)
      throw new RangeError('Target physical input is outside parent reference cube class');
    return root;
  });
  const ids = new Set<string>(),
    sites = new Set<number>();
  for (const block of r.sourceBlocks) {
    if (
      typeof block.id !== 'string' ||
      !block.id.trim() ||
      ids.has(block.id) ||
      block.slots.length < 1 ||
      block.slots.length > parent.code.logicalOutputs
    )
      throw new RangeError('Invalid independent accepted source block');
    ids.add(block.id);
    const outputs = new Set<number>();
    for (const slot of block.slots) {
      if (
        !safe(slot.targetSite, 0, n - 1) ||
        !safe(slot.parentOutput, 0, parent.code.logicalOutputs - 1) ||
        sites.has(slot.targetSite) ||
        outputs.has(slot.parentOutput)
      )
        throw new RangeError('Original target site or parent output assigned more than once');
      sites.add(slot.targetSite);
      outputs.add(slot.parentOutput);
    }
  }
  if (sites.size !== n) throw new RangeError('Incomplete original target site source mapping');
  const parentTotal = r.parent.siteWeights.reduce(
    (total, row) => checked(total * row.reduce((s, x) => s + BigInt(x), 0n)),
    1n,
  );
  const outcomes = parent.acceptedLogicalMass.map((x) => {
    if (!x.mass) throw new Error('Original accepted parent mass missing');
    const den = BigInt(x.mass.denominator);
    if (parentTotal % den !== 0n) throw new Error('Original parent mass denominator not matched');
    return { key: x.key, mass: checked(BigInt(x.mass.numerator) * (parentTotal / den)) };
  });
  const acceptedParent = outcomes.reduce((s, x) => s + x.mass, 0n);
  if (acceptedParent === 0n) throw new RangeError('No accepted parent blocks in original model');
  const rows = [
      ...target.checks,
      ...target.logical.map((row, j) =>
        row.map((x) => (x * target.logicalNormalizationRoots[j]!) % p),
      ),
    ],
    powers = Array.from({ length: h + k }, (_, i) => p ** i);
  let masses = new Map<number, bigint>([[0, 1n]]),
    total = 1n,
    transitions = 0;
  for (const block of r.sourceBlocks) {
    total = checked(total * acceptedParent);
    const response = outcomes.map((x) => ({
      mass: x.mass,
      vector: rows.map((row) =>
        block.slots.reduce((s, slot) => {
          const z =
            ((Math.floor(x.key / p ** slot.parentOutput) % p) * conversionRoots[slot.targetSite]!) %
            p;
          return (s + row[slot.targetSite]! * z) % p;
        }, 0),
      ),
    }));
    const next = new Map<number, bigint>();
    for (const [state, mass] of masses)
      for (const x of response) {
        if (x.mass === 0n) continue;
        if (++transitions > r.maxTransitions)
          throw new RangeError('Correlated weighted round transition budget exceeded');
        let key = 0;
        for (let i = 0; i < rows.length; i++)
          key += (((Math.floor(state / powers[i]!) % p) + x.vector[i]!) % p) * powers[i]!;
        next.set(key, checked((next.get(key) ?? 0n) + mass * x.mass));
      }
    masses = next;
  }
  if ([...masses.values()].reduce((s, x) => s + x, 0n) !== total)
    throw new Error('Correlated weighted round mass conservation failed');
  const synMod = p ** h,
    acceptedLogicalMass: Array<{ key: number; mass: ReturnType<typeof ratio> }> = [],
    marginals = Array<bigint>(k).fill(0n);
  let accepted = 0n,
    any = 0n,
    errors = 0n,
    pairs = 0n;
  for (const [state, mass] of masses) {
    if (state % synMod !== 0) continue;
    const key = state / synMod;
    accepted += mass;
    acceptedLogicalMass.push({ key, mass: ratio(mass, total) });
    if (key !== 0) any += mass;
    let w = 0;
    for (let j = 0; j < k; j++)
      if (Math.floor(key / p ** j) % p !== 0) {
        w++;
        marginals[j] = marginals[j]! + mass;
      }
    errors += BigInt(w) * mass;
    pairs += BigInt(w * (w - 1)) * mass;
  }
  acceptedLogicalMass.sort((a, b) => a.key - b.key);
  const raw = ratio(
    checked(
      BigInt(r.sourceBlocks.length) * BigInt(parent.code.physicalInputs) * parentTotal * total,
    ),
    checked(BigInt(k) * acceptedParent * accepted),
  );
  const certificate = {
    parent,
    parentReplay,
    target,
    targetReplay,
    conversionRoots,
    sourceBlockCount: r.sourceBlocks.length,
    transitions,
    parentAcceptance: ratio(acceptedParent, parentTotal),
    acceptance: ratio(accepted, total),
    conditionalAnyLogicalError: ratio(any, accepted),
    conditionalAverageLogicalError: ratio(errors, accepted * BigInt(k)),
    conditionalMarginals: marginals.map((x) => ratio(x, accepted)),
    conditionalPairError: k > 1 ? ratio(pairs, accepted * BigInt(k * (k - 1))) : null,
    acceptedLogicalMass,
    expectedRawStatesPerOutput: raw,
  };
  return {
    ...certificate,
    digest: createHash('sha256')
      .update(JSON.stringify([r, certificate]))
      .digest('hex'),
    scope:
      'exact-correlated-within-independent-accepted-parent-blocks-weighted-qudit-Z-noise' as const,
  };
}
