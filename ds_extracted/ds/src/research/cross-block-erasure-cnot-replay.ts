import { exactProbability, serializeExactProbability } from './exact-probability.js';

/** Ideal two-block [[4,1,2]] transversal CNOT with one known loss before
 * (missing physical CNOT) or after the gate, ideal refill and ideal syndrome
 * extraction. The partner uses the remote flag's site in the cross-block
 * correction. Inspired by arXiv:2612.26230v1 Sec. III.4.1. No noisy syndrome,
 * detector faults, adaptive gate implementation, or multi-loss proof. */
const size = 256;
const checks = [
  [0xc0, 0],
  [0x30, 0],
  [0, 0xf0],
  [0x0c, 0],
  [0x03, 0],
  [0, 0x0f],
] as const;
const support = [0, 3, 12, 15];
const basisMask = (bit: number) => (bit === 0 ? 0 : 10);
const parity = (x: number) => {
  let p = 0;
  for (let v = x; v; v &= v - 1) p ^= 1;
  return p;
};
const one = (v: Int32Array) => v.some((x) => x !== 0);
const initial = (label: number) => {
  const vec = new Int32Array(size);
  for (const a of support)
    for (const b of support)
      vec[((a ^ basisMask(label >> 1)) << 4) | (b ^ basisMask(label & 1))] = 1;
  return vec;
};
const transversal = (vec: Int32Array, skip: number | null) => {
  const out = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    let j = i;
    for (let site = 0; site < 4; site++)
      if (site !== skip && (i & (1 << (7 - site))) !== 0) j ^= 1 << (3 - site);
    out[j] = vec[i]!;
  }
  return out;
};
const idealColumns = () =>
  Array.from({ length: 4 }, (_, label) => {
    const actual = transversal(initial(label), null);
    const expected = initial((label & 2) | ((label & 1) ^ (label >> 1)));
    if (!actual.every((v, i) => v === expected[i]))
      throw new Error('Transversal operation is not the declared logical CNOT');
    return actual;
  });
const reset = (vec: Int32Array, mask: number, bit: number) => {
  const out = new Int32Array(size);
  for (let i = 0; i < size; i++) if (((i & mask) !== 0 ? 1 : 0) === bit) out[i & ~mask] = vec[i]!;
  return out;
};
const apply = (vec: Int32Array, x: number, z: number) => {
  const out = new Int32Array(size);
  for (let i = 0; i < size; i++) out[i ^ x] = (parity(i & z) ? -1 : 1) * vec[i]!;
  return out;
};
const project = (vec: Int32Array, x: number, z: number, minus: boolean) => {
  const shifted = apply(vec, x, z);
  // Numerator only: denominator doubles in each of the six projections.
  return Int32Array.from(vec, (v, i) => v + (minus ? -1 : 1) * shifted[i]!);
};
const syndromeBranches = (vec: Int32Array) => {
  let current = new Map<string, Int32Array>([['', vec]]);
  for (const [x, z] of checks) {
    const next = new Map<string, Int32Array>();
    for (const [s, v] of current)
      for (const bit of [0, 1]) {
        const projected = project(v, x, z, bit === 1);
        if (one(projected)) next.set(s + bit, projected);
      }
    current = next;
  }
  return current;
};
type Block = 'control' | 'target';
type Timing = 'before' | 'after';
interface RecoveryCase {
  readonly erasedBlock: Block;
  readonly site: number;
  readonly timing: Timing;
}
function recovery(c: RecoveryCase, syndrome: string, remoteFlag: boolean) {
  const local = c.erasedBlock === 'control' ? 0 : 3,
    remote = 3 - local;
  const localMask = 1 << (c.erasedBlock === 'control' ? 7 - c.site : 3 - c.site);
  const remoteShift = c.erasedBlock === 'control' ? 3 : 7;
  const localZ = syndrome[local + (c.site < 2 ? 0 : 1)] === '1';
  if (syndrome[local + (c.site < 2 ? 1 : 0)] !== '0')
    throw new Error('Unexpected local syndrome outside known single-site erasure');
  let x = syndrome[local + 2] === '1' ? localMask : 0,
    z = localZ ? localMask : 0;
  if (c.erasedBlock === 'control') {
    if (syndrome[remote] !== '0' || syndrome[remote + 1] !== '0')
      throw new Error('Unexpected target Z error for a lost control');
    if (syndrome[remote + 2] === '1') x |= 1 << (remoteShift - (remoteFlag ? c.site : 0));
  } else {
    if (syndrome[remote + 2] !== '0' || (syndrome[remote] === '1' && syndrome[remote + 1] === '1'))
      throw new Error('Unexpected control X or two-pair Z error for a lost target');
    if (syndrome[remote] === '1' || syndrome[remote + 1] === '1') {
      const chosen = remoteFlag ? c.site : syndrome[remote] === '1' ? 0 : 2;
      z |= 1 << (remoteShift - chosen);
    }
  }
  return { x, z };
}
/** Replays all 4 logical matrix columns, both reset outcomes and all nonzero
 * syndrome Kraus branches. Integer amplitude numerator scale = 1/(4*64).
 * Global Pauli phase from using XZ instead of Y is irrelevant to each branch. */
export function replayCrossBlockErasureCnot(c: RecoveryCase) {
  const raw: unknown = c;
  if (
    raw === null ||
    typeof raw !== 'object' ||
    !Number.isSafeInteger(c.site) ||
    c.site < 0 ||
    c.site >= 4 ||
    !['control', 'target'].includes(c.erasedBlock) ||
    !['before', 'after'].includes(c.timing)
  )
    throw new RangeError('Invalid single-loss transversal CNOT fixture');
  const ideal = idealColumns();
  const mask = 1 << (c.erasedBlock === 'control' ? 7 - c.site : 3 - c.site);
  let correctedTraceSquare = 0n,
    localTraceSquare = 0n,
    branches = 0,
    allScalar = true;
  const columnNorms = [0, 0, 0, 0];
  for (const bit of [0, 1]) {
    const outputs = Array.from({ length: 4 }, (_, label) => {
      const v = initial(label);
      return c.timing === 'before'
        ? transversal(reset(v, mask, bit), c.site)
        : reset(transversal(v, null), mask, bit);
    }).map(syndromeBranches);
    const signatures = new Set(outputs.flatMap((m) => [...m.keys()]));
    for (const signature of signatures) {
      branches++;
      let correctedTrace = 0,
        localTrace = 0;
      let scalar: null | number = null;
      const aware = recovery(c, signature, true),
        local = recovery(c, signature, false);
      for (let label = 0; label < 4; label++) {
        const vec = outputs[label]!.get(signature) ?? new Int32Array(size);
        columnNorms[label]! += vec.reduce((s, x) => s + x * x, 0);
        const corrected = apply(vec, aware.x, aware.z),
          naive = apply(vec, local.x, local.z),
          target = ideal[label]!;
        correctedTrace += corrected.reduce((s, x, i) => s + x * target[i]!, 0);
        localTrace += naive.reduce((s, x, i) => s + x * target[i]!, 0);
        const first = target.findIndex((x) => x !== 0);
        scalar ??= corrected[first]!;
        if (!corrected.every((x, i) => x === scalar! * target[i]!)) allScalar = false;
      }
      correctedTraceSquare += BigInt(correctedTrace) ** 2n;
      localTraceSquare += BigInt(localTrace) ** 2n;
    }
  }
  if (columnNorms.some((x) => x !== 256 * 256))
    throw new Error('Trace replay failed for a logical basis column');
  // Each individual encoded state has amplitude 1/4; each projected vector
  // has numerator over 256. The 4-dimensional normalized Choi overlap thus
  // has squared denominator (4*4*256)^2.
  const denominator = 4096n ** 2n;
  const corrected = exactProbability(correctedTraceSquare, denominator, 128);
  const naive = exactProbability(localTraceSquare, denominator, 128);
  if (allScalar !== (corrected.p === corrected.q))
    throw new Error('Scalar Kraus and Choi overlap disagree');
  return {
    ...c,
    branches,
    allCorrectedKrausScalarLogicalCnot: allScalar,
    correctedEntanglementFidelity: serializeExactProbability(corrected),
    fixedRepresentativeWithoutRemoteFlagEntanglementFidelity: serializeExactProbability(naive),
    scope: 'single-loss-ideal-refill-and-projective-syndrome' as const,
  };
}

/** Two distinct block flags after the ideal transversal gate. Their local
 * ideal recovery channels compose correctly even on a logical entangled
 * input; verify every nonzero joint Kraus branch on all logical columns. */
export function replayPostCnotDoubleLoss(controlSite: number, targetSite: number) {
  for (const q of [controlSite, targetSite])
    if (!Number.isSafeInteger(q) || q < 0 || q >= 4)
      throw new RangeError('Invalid post-CNOT flag site');
  const ideal = idealColumns();
  const aMask = 1 << (7 - controlSite),
    bMask = 1 << (3 - targetSite);
  const norms = [0, 0, 0, 0];
  let branches = 0,
    allScalar = true;
  for (const a of [0, 1])
    for (const b of [0, 1]) {
      const outputs = ideal.map((v) => syndromeBranches(reset(reset(v, aMask, a), bMask, b)));
      const signatures = new Set(outputs.flatMap((m) => [...m.keys()]));
      for (const s of signatures) {
        branches++;
        const correction = (offset: number, site: number, mask: number) => {
          if (s[offset + (site < 2 ? 1 : 0)] !== '0')
            throw new Error('Unexpected nonlocal syndrome');
          return {
            x: s[offset + 2] === '1' ? mask : 0,
            z: s[offset + (site < 2 ? 0 : 1)] === '1' ? mask : 0,
          };
        };
        const ca = correction(0, controlSite, aMask),
          cb = correction(3, targetSite, bMask);
        let scalar: number | null = null;
        for (let label = 0; label < 4; label++) {
          const v = outputs[label]!.get(s) ?? new Int32Array(size),
            target = ideal[label]!;
          norms[label]! += v.reduce((sum, x) => sum + x * x, 0);
          const result = apply(v, ca.x | cb.x, ca.z | cb.z);
          scalar ??= result[target.findIndex((x) => x !== 0)]!;
          if (!result.every((x, i) => x === scalar! * target[i]!)) allScalar = false;
        }
      }
    }
  if (norms.some((n) => n !== 256 * 256))
    throw new Error('Post-CNOT double-loss trace replay failed');
  return {
    controlSite,
    targetSite,
    branches,
    allCorrectedKrausScalarLogicalCnot: allScalar,
    scope: 'one-known-post-cnot-loss-per-block-ideal-refill-syndrome' as const,
  };
}
