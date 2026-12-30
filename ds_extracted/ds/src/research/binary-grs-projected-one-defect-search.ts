import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import type { BinaryGrsMatrixProductEqualityRequest } from './binary-grs-matrix-product-equality-criterion.js';
export interface BinaryGrsProjectedOneDefectSearchRequest {
  readonly code: BinaryGrsMatrixProductEqualityRequest;
  readonly maxDistinctSupports: number;
  /** Null enumerates lexicographically; integer samples supports reproducibly. */
  readonly sampleSeed: number | null;
}
/** Efficient upper-witness search. Quotient parity syndrome by the
 * exceptional coordinate's whole field span. Solve all remaining binary
 * choices with GF(2) elimination in the projected syndrome and recover
 * the exceptional scalar. A concrete product word is evidence of an
 * upper bound; an exhausted or sampled search never proves absence. */
export function searchBinaryGrsProjectedOneDefectWitness(
  input: BinaryGrsProjectedOneDefectSearchRequest,
) {
  const r = structuredClone(input),
    code = r.code,
    F = createBinaryExtensionField(code.field),
    q = F.size,
    n = code.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    valid = (g: typeof code.first) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !valid(code.first) ||
    !valid(code.second) ||
    code.definingMatrix.length !== 2 ||
    code.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxDistinctSupports, 1, 2_000_000) ||
    (r.sampleSeed !== null && !safe(r.sampleSeed, 1, 0xffffffff))
  )
    throw new RangeError('Invalid bounded projected one-defect search');
  const [a, b] = code.definingMatrix[0]!,
    [c, d] = code.definingMatrix[1]!;
  if (a === 0 || b === 0 || F.add(F.multiply(a!, d!), F.multiply(b!, c!)) === 0)
    throw new RangeError('Non-NSC matrix');
  const table = Array.from({ length: q }, (_, a) =>
      Array.from({ length: q }, (_, b) => F.multiply(a, b)),
    ),
    mul = (a: number, b: number) => table[a]![b]!,
    l0 = mul(c!, F.inverse(a!)),
    l1 = mul(d!, F.inverse(b!)),
    delta = l0 ^ l1,
    d2 = n - code.second.dimension + 1,
    all = Array.from({ length: n }, (_, i) => i),
    weights = code.first.evaluationPoints.map((x, j) =>
      F.inverse(
        code.first.evaluationPoints.reduce(
          (z, y, i) => (i === j ? z : mul(z, x ^ y)),
          code.first.multipliers[j]!,
        ),
      ),
    ),
    H = Array.from({ length: n - code.first.dimension }, (_, i) =>
      code.first.evaluationPoints.map((x, j) => mul(weights[j]!, F.power(x, i))),
    ),
    scope = 'bounded-binary-GRS-one-exception-upper-witness-search-not-absence-proof' as const;
  if (H.length === 0)
    return {
      status: 'projected-defect-trivial-first-code-not-applicable' as const,
      scope,
      certificate: null,
    };
  const syn = (v: readonly number[]) =>
      H.map((row) => row.reduce((s, x, j) => s ^ mul(x, v[j]!), 0)),
    prod = (x: readonly number[], y: readonly number[]) =>
      code.definingMatrix[0]!.flatMap((a, j) =>
        x.map((v, i) => mul(a, v) ^ mul(code.definingMatrix[1]![j]!, y[i]!)),
      ),
    pack = (v: readonly number[]) =>
      v.reduce((z, x, i) => z | (BigInt(x) << BigInt(i * code.field.degree)), 0n);
  type Witness = {
    support: number[];
    exceptionalPosition: number;
    exceptionalCoefficient: number;
    binaryChoices: string;
    first: number[];
    second: number[];
    product: number[];
  };
  const state: { supports: number; exceptions: number; witness: Witness | null } = {
    supports: 0,
    exceptions: 0,
    witness: null,
  };
  function solve(columns: readonly number[][], target: readonly number[]) {
    const small = target.length * code.field.degree <= 30;
    if (small) {
      const packed = (v: readonly number[]) =>
          v.reduce((s, x, i) => s | (x << (i * code.field.degree)), 0),
        basis = new Map<number, { v: number; mask: number }>();
      for (const [i, col] of columns.entries()) {
        let v = packed(col),
          mask = 1 << i;
        while (v !== 0) {
          const h = 31 - Math.clz32(v),
            old = basis.get(h);
          if (!old) {
            basis.set(h, { v, mask });
            break;
          }
          v ^= old.v;
          mask ^= old.mask;
        }
      }
      let v = packed(target),
        mask = 0;
      while (v !== 0) {
        const old = basis.get(31 - Math.clz32(v));
        if (!old) return null;
        v ^= old.v;
        mask ^= old.mask;
      }
      return BigInt(mask >>> 0);
    }
    const basis = new Map<number, { v: bigint; mask: bigint }>(),
      high = (x: bigint) => x.toString(2).length - 1;
    for (const [i, col] of columns.entries()) {
      let v = pack(col),
        mask = 1n << BigInt(i);
      while (v !== 0n) {
        const k = high(v),
          old = basis.get(k);
        if (!old) {
          basis.set(k, { v, mask });
          break;
        }
        v ^= old.v;
        mask ^= old.mask;
      }
    }
    let v = pack(target),
      mask = 0n;
    while (v !== 0n) {
      const old = basis.get(high(v));
      if (!old) return null;
      v ^= old.v;
      mask ^= old.mask;
    }
    return mask;
  }
  function examine(support: readonly number[]) {
    state.supports++;
    const S = new Set(support),
      zeros = all.filter((j) => !S.has(j)),
      y = all.map((j) =>
        S.has(j)
          ? zeros.reduce(
              (v, z) => mul(v, code.second.evaluationPoints[j]! ^ code.second.evaluationPoints[z]!),
              code.second.multipliers[j]!,
            )
          : 0,
      ),
      base = y.map((v) => mul(l0, v)),
      target = syn(base),
      cols = support.map((j) => H.map((row) => mul(row[j]!, mul(delta, y[j]!))));
    for (const [i, pos] of support.entries()) {
      state.exceptions++;
      const direction = H.map((row) => mul(row[pos]!, y[pos]!)),
        pivot = direction.findIndex((v) => v !== 0);
      if (pivot < 0) throw new Error('GRS parity-check column cannot be zero');
      const inverse = F.inverse(direction[pivot]!),
        project = (v: readonly number[]) =>
          v
            .filter((_, k) => k !== pivot)
            .map((a, j) => a ^ mul(direction[j < pivot ? j : j + 1]!, mul(v[pivot]!, inverse))),
        rem = support.filter((_, j) => j !== i),
        mask = solve(cols.filter((_, j) => j !== i).map(project), project(target));
      if (mask === null) continue;
      const x = [...base];
      for (const [k, j] of rem.entries())
        if ((mask & (1n << BigInt(k))) !== 0n) x[j] = mul(l1, y[j]!);
      const shift = mul(syn(x)[pivot]!, inverse),
        lambda = l0 ^ shift;
      if (lambda === l0 || lambda === l1) continue; // equality witness is a different search mode.
      x[pos] = mul(lambda, y[pos]!);
      const product = prod(x, y);
      if (syn(x).some((v) => v !== 0) || product.filter((v) => v !== 0).length !== d2 + 1)
        throw new Error('Projected exception witness invariant');
      state.witness = {
        support: [...support],
        exceptionalPosition: pos,
        exceptionalCoefficient: lambda,
        binaryChoices: mask.toString(),
        first: x,
        second: y,
        product,
      };
      return;
    }
  }
  if (r.sampleSeed === null) {
    function walk(start: number, support: number[]) {
      if (state.supports === r.maxDistinctSupports || state.witness !== null) return;
      if (support.length === d2) {
        examine(support);
        return;
      }
      for (let j = start; j <= n - (d2 - support.length); j++) {
        support.push(j);
        walk(j + 1, support);
        support.pop();
        if (state.supports === r.maxDistinctSupports || !Object.is(state.witness, null)) return;
      }
    }
    walk(0, []);
  } else {
    let x = r.sampleSeed >>> 0;
    const next = () => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return x >>> 0;
      },
      seen = new Set<number>();
    for (
      let attempt = 0;
      attempt < r.maxDistinctSupports * 20 &&
      seen.size < r.maxDistinctSupports &&
      state.witness === null;
      attempt++
    ) {
      const pool = [...all];
      for (let i = 0; i < d2; i++) {
        const j = i + (next() % (n - i));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      const support = pool.slice(0, d2).sort((a, b) => a - b),
        key = support.reduce((z, i) => (z | (1 << i)) >>> 0, 0);
      if (seen.has(key)) continue;
      seen.add(key);
      examine(support);
    }
  }
  if (state.witness === null)
    return {
      status: 'projected-defect-witness-not-found' as const,
      scope,
      certificate: null,
      supportsChecked: state.supports,
      exceptionsChecked: state.exceptions,
    };
  return {
    status: 'certified-projected-one-defect-upper-witness' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, state.witness]))
        .digest('hex'),
      witness: state.witness,
      classicalDistanceUpperBound: d2 + 1,
      supportsChecked: state.supports,
      exceptionsChecked: state.exceptions,
      absenceProved: false as const,
      quantumDistanceEstablished: false as const,
    },
  };
}
