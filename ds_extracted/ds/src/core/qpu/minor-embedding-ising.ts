import { createHash } from 'node:crypto';
import { exactBinary64Units as units } from '../../utils/exact-binary64.js';
import { BackendError } from '../../utils/errors.js';
import {
  encodeSapiQpIsing,
  type SapiQpTopology,
  type SapiQpEncodingRequest,
} from './sapi-qp-codec.js';
export interface EmbeddedIsingRequest {
  readonly topology: SapiQpTopology;
  readonly logicalLinear: readonly number[];
  readonly logicalQuadratic: SapiQpEncodingRequest['quadratic'];
  /** One connected, disjoint chain per logical variable, in logical order. */
  readonly chains: ReadonlyArray<readonly number[]>;
  /** Ferromagnetic minus-M tree coupling. Each M strictly exceeds its
   * chain's entire logical incident coefficient mass. */
  readonly chainPenalties: readonly number[];
  readonly maxPhysicalQubits: number;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
const dense = (a: readonly unknown[], max: number) => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const edgeKey = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);
/** Exact minor embedding with one physical witness per nonzero logical
 * coupling and one spanning tree per chain. For aligned chains original
 * energy is preserved after adding the known constant sum(M*(|C|-1)).
 * For any broken tree chain, aligning it changes incident logical terms by
 * at most 2B and improves tree energy by at least 2M. M>B therefore excludes
 * broken-chain ground states. It is a conservative exact sufficient condition,
 * NOT a guarantee under finite hardware coupling ranges, noise or temperature. */
export function compileMinorEmbeddedIsing(r: EmbeddedIsingRequest) {
  const n = r.logicalLinear.length,
    t = r.topology;
  if (
    !dense(r.logicalLinear, 4096) ||
    n < 1 ||
    !dense(r.logicalQuadratic, 262144) ||
    !dense(r.chains, 4096) ||
    r.chains.length !== n ||
    !dense(r.chainPenalties, 4096) ||
    r.chainPenalties.length !== n ||
    !safe(r.maxPhysicalQubits) ||
    r.maxPhysicalQubits < 1 ||
    !dense(t.orderedQubits, 65536) ||
    !dense(t.orderedCouplers, 262144)
  )
    throw new BackendError('Invalid bounded embedded Ising context');
  const adj = new Map<number, Set<number>>();
  for (const v of t.orderedQubits) {
    if (!safe(v) || adj.has(v)) throw new BackendError('Invalid duplicate hardware vertex');
    adj.set(v, new Set());
  }
  const edgeSet = new Set<string>();
  for (const e of t.orderedCouplers) {
    if (
      !dense(e, 2) ||
      Array.from(e).length !== 2 ||
      e[0] === e[1] ||
      !adj.has(e[0]) ||
      !adj.has(e[1]) ||
      edgeSet.has(edgeKey(...e))
    )
      throw new BackendError('Invalid hardware coupler');
    edgeSet.add(edgeKey(...e));
    adj.get(e[0])!.add(e[1]);
    adj.get(e[1])!.add(e[0]);
  }
  const owner = new Map<number, number>(),
    mass = r.logicalLinear.map((v) => abs(units(v))),
    logicalIds = new Set<string>();
  for (const e of r.logicalQuadratic) {
    if (
      !safe(e.left) ||
      !safe(e.right) ||
      e.left >= e.right ||
      e.right >= n ||
      logicalIds.has(edgeKey(e.left, e.right))
    )
      throw new BackendError('Invalid duplicate logical Ising coupling');
    logicalIds.add(edgeKey(e.left, e.right));
    const c = abs(units(e.coefficient));
    mass[e.left]! += c;
    mass[e.right]! += c;
  }
  const trees: Array<Array<readonly [number, number]>> = [],
    flat: number[] = [];
  let offset = 0n;
  for (const [i, C] of r.chains.entries()) {
    if (!dense(C, 65536) || C.length < 1 || flat.length + C.length > r.maxPhysicalQubits)
      throw new BackendError('Empty chain or physical budget exceeded');
    const chain = new Set(C);
    if (chain.size !== C.length) throw new BackendError('Duplicate qubit inside minor chain');
    for (const v of C) {
      if (!adj.has(v) || owner.has(v))
        throw new BackendError('Unavailable or overlapping minor chain');
      owner.set(v, i);
      flat.push(v);
    }
    const pen = r.chainPenalties[i]!;
    if (!Number.isFinite(pen) || pen < 0 || (C.length > 1 && units(pen) <= mass[i]!))
      throw new BackendError('Chain penalty is not strictly above exact incident mass');
    const seen = new Set([C[0]!]),
      queue = [C[0]!],
      tree: Array<readonly [number, number]> = [];
    for (const u of queue)
      for (const v of adj.get(u)!) {
        if (chain.has(v) && !seen.has(v)) {
          seen.add(v);
          queue.push(v);
          tree.push([u, v]);
        }
      }
    if (seen.size !== chain.size) throw new BackendError('Disconnected minor chain');
    offset += BigInt(tree.length) * units(pen);
    trees.push(tree);
  }
  const idx = new Map(flat.map((v, i) => [v, i]));
  const linear = new Array<number>(flat.length).fill(0);
  const quadratic: Array<{ left: number; right: number; coefficient: number }> = [];
  const emit = (u: number, v: number, coefficient: number) => {
    const a = idx.get(u)!,
      b = idx.get(v)!;
    quadratic.push({ left: Math.min(a, b), right: Math.max(a, b), coefficient });
  };
  for (const [i, C] of r.chains.entries()) {
    linear[idx.get(C[0]!)!] = r.logicalLinear[i]!;
    for (const [u, v] of trees[i]!) emit(u, v, -r.chainPenalties[i]!);
  }
  const witnesses = new Map<string, readonly [number, number]>();
  for (const u of flat)
    for (const v of adj.get(u)!) {
      const a = owner.get(u)!,
        b = owner.get(v);
      if (b !== undefined && a < b && !witnesses.has(edgeKey(a, b)))
        witnesses.set(edgeKey(a, b), [u, v]);
    }
  for (const e of r.logicalQuadratic) {
    if (e.coefficient === 0) continue;
    const physical = witnesses.get(edgeKey(e.left, e.right));
    if (!physical) throw new BackendError('Missing logical interaction minor witness');
    emit(physical[0], physical[1], e.coefficient);
  }
  const qpRequest = { topology: t, logicalToPhysical: flat, linear, quadratic };
  const encoded = encodeSapiQpIsing(qpRequest);
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    topologyDigest: encoded.topologyDigest,
    physicalQubits: flat.length,
    physicalQubitIds: flat,
    physicalLinear: linear,
    physicalQuadratic: quadratic,
    chains: r.chains.map((c, i) => ({
      logical: i,
      physicalIds: [...c],
      physicalIndices: c.map((v) => idx.get(v)!),
      tree: trees[i]!,
      penalty: r.chainPenalties[i]!,
      incidentMassNumerator: mass[i]!.toString(),
    })),
    alignedEnergyOffset: { numerator: offset.toString(), exponent2: -1074 as const },
    qpRequest,
    encoded,
    scope:
      'exact-aligned-energy-and-strong-chain-ground-state-sufficient-condition-not-hardware-calibration' as const,
  };
}
/** Chain errors are explicit sample rejection, not unverified majority vote. */
export function decodeAlignedMinorIsingSample(
  plan: ReturnType<typeof compileMinorEmbeddedIsing>,
  spins: readonly number[],
) {
  if (
    !dense(spins, 65536) ||
    spins.length !== plan.physicalQubits ||
    spins.some((v) => v !== 1 && v !== -1)
  )
    throw new BackendError('Malformed physical spin vector');
  const broken: number[] = [],
    logical: number[] = [];
  for (const c of plan.chains) {
    const first = spins[c.physicalIndices[0]!]!;
    if (c.physicalIndices.some((i) => spins[i] !== first)) broken.push(c.logical);
    logical.push(first);
  }
  return {
    logicalSpins: broken.length === 0 ? logical : null,
    brokenChains: broken,
    aligned: broken.length === 0,
  };
}
