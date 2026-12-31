import { createHash } from 'node:crypto';
type Leaf = {
  readonly syndromePath: readonly string[];
  readonly correct: number;
  readonly wrong: number;
};
export interface QecAdaptiveAbortRequest {
  readonly contextId: string;
  readonly modelId: string;
  readonly trainingCohortId: string;
  readonly heldoutCohortId: string;
  readonly evidenceOrigin: 'synthetic' | 'simulated' | 'measured';
  readonly assumption: 'complete-fixed-depth-syndrome-counterfactuals';
  readonly trainingEndEpochMs: number;
  readonly policyFrozenEpochMs: number;
  readonly heldoutStartEpochMs: number;
  readonly setupTicks: number;
  readonly measurementTicks: readonly number[];
  readonly decodeTicks: number;
  readonly maxIterations: number;
  readonly maxWork: number;
  readonly training: readonly Leaf[];
  readonly heldout: readonly Leaf[];
}
type Node = {
  key: string;
  depth: number;
  mass: bigint;
  correct: bigint;
  children: Map<string, Node>;
};
type Value = { correct: bigint; cost: bigint; decoded: bigint; policy: Set<string> };
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const pos = (n: number) => nonneg(n) && n > 0;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const arr = (x: unknown): boolean => Array.isArray(x);
const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function fraction(n: bigint, d: bigint) {
  if (d === 0n) return null;
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
/** Finite population optimal-stopping reference, inspired by AdAbort
 * arXiv:2602.16929v1. Every continue/abort decision uses only observed
 * syndrome prefix, and heldout counts are scored after freezing training
 * policy. Dinkelbach solves the exact finite success-per-tick ratio. */
export function optimizeQecAdaptiveAbort(input: QecAdaptiveAbortRequest) {
  const r = structuredClone(input);
  const assumption: unknown = r.assumption;
  if (
    ![r.contextId, r.modelId, r.trainingCohortId, r.heldoutCohortId].every(id) ||
    r.trainingCohortId === r.heldoutCohortId ||
    assumption !== 'complete-fixed-depth-syndrome-counterfactuals' ||
    ![r.trainingEndEpochMs, r.policyFrozenEpochMs, r.heldoutStartEpochMs].every(nonneg) ||
    r.trainingEndEpochMs > r.policyFrozenEpochMs ||
    r.policyFrozenEpochMs >= r.heldoutStartEpochMs ||
    !['synthetic', 'simulated', 'measured'].includes(r.evidenceOrigin) ||
    !pos(r.setupTicks) ||
    !nonneg(r.decodeTicks) ||
    !arr(r.measurementTicks) ||
    r.measurementTicks.length < 1 ||
    r.measurementTicks.length > 64 ||
    !r.measurementTicks.every(pos) ||
    !pos(r.maxIterations) ||
    r.maxIterations > 1024 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    !arr(r.training) ||
    !arr(r.heldout) ||
    r.training.length < 1 ||
    r.heldout.length < 1 ||
    (r.training.length + r.heldout.length) * r.measurementTicks.length > 1000000
  )
    throw new RangeError('Invalid bounded QEC adaptive abort populations');
  const depth = r.measurementTicks.length,
    setup = BigInt(r.setupTicks),
    decode = BigInt(r.decodeTicks);
  let work = 0;
  const charge = () => {
    if (++work > r.maxWork) throw new RangeError('QEC adaptive abort work exhausted');
  };
  function build(rows: readonly Leaf[]) {
    const root: Node = { key: '[]', depth: 0, mass: 0n, correct: 0n, children: new Map() },
      leaves = new Set<string>();
    for (const x of rows) {
      if (
        !arr(x.syndromePath) ||
        x.syndromePath.length !== depth ||
        !x.syndromePath.every(id) ||
        !nonneg(x.correct) ||
        !nonneg(x.wrong)
      )
        throw new RangeError('Invalid syndrome path counts');
      const key = JSON.stringify(x.syndromePath);
      if (leaves.has(key)) throw new RangeError('Duplicate syndrome leaf');
      leaves.add(key);
      const correct = BigInt(x.correct),
        mass = correct + BigInt(x.wrong);
      root.mass += mass;
      root.correct += correct;
      let current = root;
      for (const [i, s] of x.syndromePath.entries()) {
        charge();
        let child = current.children.get(s);
        if (child === undefined) {
          child = {
            key: JSON.stringify(x.syndromePath.slice(0, i + 1)),
            depth: i + 1,
            mass: 0n,
            correct: 0n,
            children: new Map(),
          };
          current.children.set(s, child);
        }
        child.mass += mass;
        child.correct += correct;
        current = child;
      }
    }
    if (root.mass === 0n) throw new RangeError('Empty syndrome population');
    return root;
  }
  const train = build(r.training);
  function optimize(node: Node, lambdaN: bigint, lambdaD: bigint): Value {
    charge();
    let next: Value;
    if (node.depth === depth)
      next = {
        correct: node.correct,
        cost: decode * node.mass,
        decoded: node.mass,
        policy: new Set([node.key]),
      };
    else {
      next = {
        correct: 0n,
        cost: BigInt(r.measurementTicks[node.depth]!) * node.mass,
        decoded: 0n,
        policy: new Set([node.key]),
      };
      for (const child of node.children.values()) {
        const x = optimize(child, lambdaN, lambdaD);
        next.correct += x.correct;
        next.cost += x.cost;
        next.decoded += x.decoded;
        for (const key of x.policy) {
          charge();
          next.policy.add(key);
        }
      }
    }
    if (next.correct * lambdaD - lambdaN * next.cost <= 0n)
      return { correct: 0n, cost: 0n, decoded: 0n, policy: new Set() };
    return next;
  }
  let lambdaN = 0n,
    lambdaD = 1n,
    best: Value | null = null,
    iterations = 0;
  for (let i = 0; i < r.maxIterations; i++) {
    iterations++;
    const x = optimize(train, lambdaN, lambdaD);
    x.cost += setup * train.mass;
    const gap = x.correct * lambdaD - lambdaN * x.cost;
    if (gap < 0n) throw new Error('Dinkelbach ratio regressed');
    if (gap === 0n) {
      best = x;
      break;
    }
    const g = gcd(x.correct, x.cost);
    lambdaN = x.correct / g;
    lambdaD = x.cost / g;
  }
  if (best === null)
    throw new RangeError('QEC adaptive abort optimal ratio iteration budget exhausted');
  const policy = best.policy;
  function score(root: Node, selected: Set<string> | null) {
    function visit(node: Node): Omit<Value, 'policy'> {
      charge();
      if (selected !== null && !selected.has(node.key))
        return { correct: 0n, cost: 0n, decoded: 0n };
      if (node.depth === depth)
        return { correct: node.correct, cost: decode * node.mass, decoded: node.mass };
      const result = {
        correct: 0n,
        cost: BigInt(r.measurementTicks[node.depth]!) * node.mass,
        decoded: 0n,
      };
      for (const child of node.children.values()) {
        const v = visit(child);
        result.correct += v.correct;
        result.cost += v.cost;
        result.decoded += v.decoded;
      }
      return result;
    }
    const v = visit(root);
    v.cost += setup * root.mass;
    return {
      rawShots: root.mass.toString(),
      correct: v.correct.toString(),
      wrong: (v.decoded - v.correct).toString(),
      aborted: (root.mass - v.decoded).toString(),
      wouldHaveBeenCorrectIfFullyDecoded: (root.correct - v.correct).toString(),
      totalTicks: v.cost.toString(),
      correctPerTick: fraction(v.correct, v.cost),
      logicalErrorAmongDecoded: fraction(v.decoded - v.correct, v.decoded),
    };
  }
  const training = score(train, policy);
  if (BigInt(training.correct) * best.cost !== best.correct * BigInt(training.totalTicks))
    throw new Error('Frozen policy does not replay exact training optimum');
  const held = build(r.heldout); // no heldout information used by optimizer
  const sorted = [...policy].sort();
  return {
    contextDigest: digest(r),
    policyDigest: digest({
      model: r.modelId,
      training: r.trainingCohortId,
      trainingDigest: digest(r.training),
      confirmation: sorted,
      measurementTicks: r.measurementTicks,
      setupTicks: r.setupTicks,
      decodeTicks: r.decodeTicks,
    }),
    continuedPrefixes: sorted,
    training,
    trainingFixedDepth: score(train, null),
    heldout: score(held, policy),
    heldoutFixedDepth: score(held, null),
    iterations,
    work,
    exactTrainingRatioProved: true as const,
    scope: 'finite-declared-prefix-policy-success-per-tick-optimum' as const,
    hardwareAdvantageOrHeldoutOptimalityProved: false as const,
  };
}
