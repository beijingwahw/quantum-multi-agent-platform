import { createHash } from 'node:crypto';
import { exactBinary64Units as units, roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  prepareAssignmentQuboMilp,
  evaluateAssignmentQuboBits,
  type QuboPairCoefficient,
} from './assignment-qubo-milp-evidence.js';
import type { AssignmentProblem } from '../core/quantum-optimizer.js';
export interface CenteredQuboWarmStartRequest {
  readonly linear: readonly number[];
  readonly quadratic: readonly QuboPairCoefficient[];
  readonly offset: number;
  /** Selected blocks must be nonempty/disjoint. Every omitted vertex is residual. */
  readonly blocks: ReadonlyArray<readonly number[]>;
  /** Binary assignment in ascending omitted-vertex order; never silently solve residual. */
  readonly residualBits: readonly number[];
  readonly maxWork: number;
}
const abs = (n: bigint) => (n < 0n ? -n : n);
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const dense = (a: readonly unknown[], max: number) => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
function show(n: bigint) {
  return {
    numerator: n.toString(),
    exponent2: -1075 as const,
    rounded: roundExactBinary64Units(n, 2n),
  };
}
type Edge = { left: number; right: number; coefficient: bigint };
function energy(
  linear: readonly bigint[],
  edges: readonly Edge[],
  bits: readonly number[],
  offset = 0n,
) {
  let v = offset;
  for (let i = 0; i < linear.length; i++) if (bits[i] === 1) v += linear[i]!;
  for (const e of edges) if (bits[e.left] === 1 && bits[e.right] === 1) v += e.coefficient;
  return v;
}
/** Exact bounded reference for arXiv:2612.40045v1 Propositions 1-3.
 * Preserve half of each SIGNED cut interaction at both endpoints. Every
 * quantity uses twice the binary64 common unit, including subnormal halves.
 * Selected blocks are solved exactly by finite classical enumeration;
 * omitted variables keep their supplied assignment with conservative error
 * allowance. Warm-start soft-energy bounds do not establish hard feasibility. */
export function planCenteredQuboWarmStart(r: CenteredQuboWarmStartRequest) {
  const n = r.linear.length;
  if (
    !dense(r.linear, 128) ||
    n < 1 ||
    !dense(r.quadratic, 8128) ||
    !dense(r.blocks, 128) ||
    r.blocks.length < 1 ||
    !safe(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 5_000_000 ||
    !dense(r.residualBits, 128)
  )
    throw new RangeError('Invalid bounded decomposition request');
  const h = r.linear.map((v) => 2n * units(v)),
    offset = 2n * units(r.offset);
  const edgeIds = new Set<string>();
  const edges = r.quadratic
    .map((e) => {
      if (!safe(e.left) || !safe(e.right) || e.left >= e.right || e.right >= n)
        throw new RangeError('QUBO edges require unique canonical endpoints');
      const key = e.left + ':' + e.right;
      if (edgeIds.has(key)) throw new RangeError('Duplicate QUBO interaction');
      edgeIds.add(key);
      return { ...e, coefficient: 2n * units(e.coefficient) };
    })
    .filter((e) => e.coefficient !== 0n);
  const owner = new Array<number>(n).fill(-1);
  const blocks = r.blocks.map((block, i) => {
    if (!dense(block, 20) || block.length < 1)
      throw new RangeError('Selected block outside exact enumeration domain');
    for (const v of block) {
      if (!safe(v) || v >= n || owner[v] !== -1)
        throw new RangeError('Invalid or overlapping decomposition blocks');
      owner[v] = i;
    }
    return [...block];
  });
  const residual = owner.flatMap((v, i) => (v === -1 ? [i] : []));
  if (
    r.residualBits.length !== residual.length ||
    Array.from(r.residualBits).some((v) => v !== 0 && v !== 1)
  )
    throw new RangeError('Residual assignment must match omitted vertices');
  const centered = [...h],
    boundary = new Array<bigint>(blocks.length).fill(0n);
  const internal: Edge[][] = Array.from({ length: blocks.length }, () => []);
  let W = 0n,
    B0 = 0n,
    T0 = residual.reduce((sum, v) => sum + abs(h[v]!), 0n);
  for (const e of edges) {
    const a = owner[e.left]!,
      b = owner[e.right]!,
      mass = abs(e.coefficient);
    if (a === b) {
      if (a === -1) T0 += mass;
      else internal[a]!.push(e);
    } else {
      W += mass;
      centered[e.left]! += e.coefficient / 2n;
      centered[e.right]! += e.coefficient / 2n;
      if (a === -1 || b === -1) B0 += mass;
      if (a !== -1) boundary[a]! += mass;
      if (b !== -1) boundary[b]! += mass;
    }
  }
  const bitsA = new Array<number>(n).fill(0),
    bitsB = new Array<number>(n).fill(0);
  for (const [i, v] of residual.entries()) bitsA[v] = bitsB[v] = r.residualBits[i]!;
  let work = 0;
  const reports = blocks.map((block, i) => {
    const loc = new Map(block.map((v, j) => [v, j]));
    const E = internal[i]!.map((e) => ({
      left: loc.get(e.left)!,
      right: loc.get(e.right)!,
      coefficient: e.coefficient,
    }));
    const A = block.map((v) => h[v]!),
      B = block.map((v) => centered[v]!);
    const cost = 2 ** block.length * (2 * (block.length + E.length));
    if (!Number.isSafeInteger(cost) || work + cost > r.maxWork)
      throw new RangeError('Exact block enumeration work budget exhausted');
    work += cost;
    let bestA: bigint | null = null,
      bestB: bigint | null = null,
      ma = 0,
      mb = 0;
    for (let mask = 0; mask < 2 ** block.length; mask++) {
      const bits = block.map((_, j) => (mask >>> j) & 1);
      const a = energy(A, E, bits),
        b = energy(B, E, bits);
      if (bestA === null || a < bestA) {
        bestA = a;
        ma = mask;
      }
      if (bestB === null || b < bestB) {
        bestB = b;
        mb = mask;
      }
    }
    for (const [j, v] of block.entries()) {
      bitsA[v] = (ma >>> j) & 1;
      bitsB[v] = (mb >>> j) & 1;
    }
    const mass =
      A.reduce((sum, x) => sum + abs(x), 0n) + E.reduce((sum, e) => sum + abs(e.coefficient), 0n);
    return {
      variables: block,
      internalMass: show(mass),
      boundaryMass: show(boundary[i]!),
      inducedOptimum: show(bestA!),
      centeredOptimum: show(bestB!),
      inducedConditionalRegretUpper: show(boundary[i]!),
      centeredConditionalRegretUpper: show(boundary[i]! / 2n),
      centeredLinear: block.map((v) => show(centered[v]!)),
    };
  });
  const totalMass =
    h.reduce((sum, x) => sum + abs(x), 0n) + edges.reduce((sum, x) => sum + abs(x.coefficient), 0n);
  const gapA = T0 + W,
    gapB = T0 + (W + B0) / 2n;
  const eA = energy(h, edges, bitsA, offset),
    eB = energy(h, edges, bitsB, offset);
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    workUnits: work,
    selectedBlocks: reports,
    residualVariables: residual,
    originalCoefficientMass: show(totalMass),
    cutMass: show(W),
    residualInternalMass: show(T0),
    residualBoundaryMass: show(B0),
    selectedToSelectedCutMass: show(W - B0),
    induced: {
      bits: bitsA,
      energy: show(eA),
      globalGapUpper: show(gapA),
      globalLowerBound: show(eA - gapA),
    },
    centered: {
      bits: bitsB,
      energy: show(eB),
      globalGapUpper: show(gapB),
      globalLowerBound: show(eB - gapB),
    },
    bestFullObjective: eB < eA ? ('centered' as const) : ('induced' as const),
    scope:
      'exact-classical-block-reference-soft-qubo-no-hard-feasibility-or-hardware-claim' as const,
  };
}
/** Bridge to actual soft assignment model and independently decode each
 * warm-start bitstring against original hard-constraint semantics. */
export function planCenteredAssignmentWarmStart(
  problem: AssignmentProblem,
  blocks: CenteredQuboWarmStartRequest['blocks'],
  residualBits: readonly number[],
  maxWork: number,
) {
  const model = prepareAssignmentQuboMilp(problem);
  const plan = planCenteredQuboWarmStart({
    linear: model.linear,
    quadratic: model.quadratic,
    offset: model.offset,
    blocks,
    residualBits,
    maxWork,
  });
  return {
    problemDigest: model.problemDigest,
    plan,
    inducedWitness: evaluateAssignmentQuboBits(problem, plan.induced.bits),
    centeredWitness: evaluateAssignmentQuboBits(problem, plan.centered.bits),
  };
}
