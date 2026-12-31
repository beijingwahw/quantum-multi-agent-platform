import { createHash } from 'node:crypto';
import { exactProbability, addExactProbability } from './exact-probability.js';
/** Exact Choi CP sandwich at orders one and two for a declared finite
 * single-qubit ensemble of normalized integer quaternions. The relative
 * approximation definition is from arXiv:2612.28380v2 §1.1. This is a
 * small exact reference, not a certificate for unobserved ensembles or
 * large random-circuit mixing. */
export interface RationalQubitUnitary {
  readonly id: string;
  readonly quaternion: readonly number[];
  readonly probabilityNumerator: number;
  readonly probabilityDenominator: number;
}
export interface QubitRelativeDesignRequest {
  readonly contextId: string;
  readonly order: 1 | 2;
  readonly ensemble: readonly RationalQubitUnitary[];
  readonly epsilonNumerator: number;
  readonly epsilonDenominator: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
type C = readonly [bigint, bigint];
const z: C = [0n, 0n];
const abs = (x: bigint) => (x < 0n ? -x : x);
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const conj = (a: C): C => [a[0], -a[1]];
const isArray = (v: unknown): boolean => Array.isArray(v);
class Budget extends Error {}
export function certifyQubitRelativeDesign(r: QubitRelativeDesignRequest) {
  const {
    contextId,
    order,
    ensemble,
    epsilonNumerator,
    epsilonDenominator,
    maxWork,
    maxIntegerBits,
  } = r;
  const orderInput: unknown = order;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    (orderInput !== 1 && orderInput !== 2) ||
    !isArray(ensemble) ||
    ensemble.length < 1 ||
    ensemble.length > 256 ||
    !Number.isSafeInteger(epsilonNumerator) ||
    !Number.isSafeInteger(epsilonDenominator) ||
    epsilonNumerator < 0 ||
    epsilonNumerator >= epsilonDenominator ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384
  )
    throw new RangeError('Invalid bounded relative design model');
  let work = 0;
  const charge = () => {
    if (work === maxWork) throw new Budget();
    work++;
  };
  const bounded = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits) throw new Budget();
    return x;
  };
  const gcd = (a: bigint, b: bigint) => {
    a = abs(a);
    b = abs(b);
    while (b !== 0n) {
      charge();
      [a, b] = [b, a % b];
    }
    return a;
  };
  const lcm = (a: bigint, b: bigint) => bounded((a / gcd(a, b)) * b);
  const eps = exactProbability(
    BigInt(epsilonNumerator),
    BigInt(epsilonDenominator),
    maxIntegerBits,
  );
  const ids = new Set<string>();
  let total = { p: 0n, q: 1n };
  const input = ensemble
    .map((e) => {
      if (
        typeof e.id !== 'string' ||
        !e.id.trim() ||
        ids.has(e.id) ||
        !isArray(e.quaternion) ||
        e.quaternion.length !== 4 ||
        !Array.from(e.quaternion).every(
          (v) => Number.isSafeInteger(v) && Math.abs(v) <= 1_000_000_000,
        ) ||
        e.quaternion.every((v) => v === 0) ||
        !Number.isSafeInteger(e.probabilityNumerator) ||
        !Number.isSafeInteger(e.probabilityDenominator)
      )
        throw new RangeError('Invalid or duplicate quaternion unitary declaration');
      ids.add(e.id);
      const p = exactProbability(
        BigInt(e.probabilityNumerator),
        BigInt(e.probabilityDenominator),
        maxIntegerBits,
      );
      return { id: e.id, q: e.quaternion.map(BigInt), p };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const e of input) total = addExactProbability(total, e.p, maxIntegerBits);
  if (total.p !== total.q) throw new RangeError('Unitary ensemble weights must normalize exactly');
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        order,
        input.map((e) => [e.id, e.q.map(String), e.p.p.toString(), e.p.q.toString()]),
      ]),
    )
    .digest('hex');
  const gateDigest = createHash('sha256')
    .update(JSON.stringify([digest, eps.p.toString(), eps.q.toString()]))
    .digest('hex');
  const d = 1 << order,
    D = d * d,
    scope = 'exact-declared-one-qubit-relative-CP-sandwich' as const;
  try {
    // U=(a+ib,c+id;-c+id,a-ib)/sqrt(norm). U^⊗k outer products have
    // denominator norm^k, irrespective of the square root.
    const components = input
      .filter((e) => e.p.p !== 0n)
      .map((e) => {
        const [a, b, c, f] = e.q as [bigint, bigint, bigint, bigint];
        const norm = a * a + b * b + c * c + f * f,
          U: C[] = [
            [a, b],
            [c, f],
            [-c, f],
            [a, -b],
          ];
        const v =
          order === 1
            ? U
            : Array.from({ length: D }, (_, i) => {
                const row = Math.floor(i / d),
                  col = i % d;
                return mul(U[(row >> 1) * 2 + (col >> 1)]!, U[(row & 1) * 2 + (col & 1)]!);
              });
        return { v, p: e.p.p, q: bounded(e.p.q * BigInt(d) * norm ** BigInt(order)) };
      });
    let den = 1n;
    for (const c of components) den = lcm(den, c.q);
    const Choi = Array.from({ length: D }, () => Array<C>(D).fill(z));
    for (const c of components) {
      const scale = bounded(c.p * (den / c.q));
      for (let i = 0; i < D; i++)
        for (let j = 0; j < D; j++) {
          charge();
          const p = mul(c.v[i]!, conj(c.v[j]!)),
            old = Choi[i]![j]!;
          Choi[i]![j] = [bounded(old[0] + scale * p[0]), bounded(old[1] + scale * p[1])];
        }
    }
    if (Choi.reduce((s, row, i) => s + row[i]![0], 0n) !== den)
      throw new Error('Normalized Choi trace mismatch');
    // Haar k=1: I/4. Haar k=2: vectorized Schur blocks are
    // (P_sym⊗P_sym/3 + P_anti⊗P_anti)/4, with P=(I±SWAP)/2.
    const haarDen = order === 1 ? 4n : 48n,
      swap = (i: number) => ((i & 1) << 1) | (i >> 1);
    const haar = (i: number, j: number) => {
      if (order === 1) return i === j ? 1n : 0n;
      const a = Math.floor(i / d),
        b = i % d,
        c = Math.floor(j / d),
        f = j % d;
      const x = Number(a === c),
        y = Number(swap(a) === c),
        u = Number(b === f),
        v = Number(swap(b) === f);
      return BigInt((x + y) * (u + v) + 3 * (x - y) * (u - v));
    };
    const matrix = (upper: boolean) =>
      Array.from({ length: D }, (_, i) =>
        Array.from({ length: D }, (_, j) => {
          charge();
          const v = Choi[i]![j]!,
            h = haar(i, j) * den * (upper ? eps.q + eps.p : eps.q - eps.p),
            factor = haarDen * eps.q;
          return [
            bounded(upper ? h - v[0] * factor : v[0] * factor - h),
            bounded((upper ? -1n : 1n) * v[1] * factor),
          ] as C;
        }),
      );
    // Exact Hermitian Schur-complement PSD test, no eigenvalue tolerance.
    // A zero diagonal with any nonzero off-diagonal already violates PSD.
    function psd(A: C[][]): {
      accepted: boolean;
      reason: 'positive-semidefinite' | 'negative-diagonal' | 'zero-diagonal-nonzero-row';
      remainingSize: number;
    } {
      for (let i = 0; i < A.length; i++)
        for (let j = 0; j < i; j++) {
          charge();
          const a = A[i]![j]!,
            b = A[j]![i]!;
          if (a[0] !== b[0] || a[1] !== -b[1]) throw new Error('Non-Hermitian Choi sandwich');
        }
      let m = A;
      while (m.length) {
        let pivot = -1;
        for (let i = 0; i < m.length; i++) {
          charge();
          const p = m[i]![i]!;
          if (p[1] !== 0n) throw new Error('Non-Hermitian diagonal');
          if (p[0] < 0n)
            return { accepted: false, reason: 'negative-diagonal', remainingSize: m.length };
          if (p[0] === 0n && m[i]!.some((v) => v[0] !== 0n || v[1] !== 0n))
            return {
              accepted: false,
              reason: 'zero-diagonal-nonzero-row',
              remainingSize: m.length,
            };
          if (p[0] > 0n && pivot < 0) pivot = i;
        }
        if (pivot < 0) break;
        const p = m[pivot]![pivot]![0],
          indices = Array.from({ length: m.length }, (_, i) => i).filter((i) => i !== pivot);
        let common = 0n;
        const next = indices.map((i) =>
          indices.map((j) => {
            charge();
            const a = m[i]![j]!,
              b = mul(m[i]![pivot]!, m[pivot]![j]!);
            const v: C = [bounded(p * a[0] - b[0]), bounded(p * a[1] - b[1])];
            common = gcd(gcd(common, v[0]), v[1]);
            return v;
          }),
        );
        m =
          common > 1n
            ? next.map((row) => row.map((v) => [v[0] / common, v[1] / common] as C))
            : next;
      }
      return { accepted: true, reason: 'positive-semidefinite', remainingSize: 0 };
    }
    const lower = psd(matrix(false)),
      upper = psd(matrix(true));
    return {
      status: 'evaluated' as const,
      contextDigest: digest,
      gateDigest,
      order,
      scope,
      epsilon: { numerator: eps.p.toString(), denominator: eps.q.toString() },
      accepted: lower.accepted && upper.accepted,
      lower,
      upper,
      choiDimension: D,
      work,
    };
  } catch (error) {
    if (!(error instanceof Budget)) throw error;
    return {
      status: 'budget-exceeded' as const,
      contextDigest: digest,
      gateDigest,
      order,
      scope,
      epsilon: { numerator: eps.p.toString(), denominator: eps.q.toString() },
      accepted: null,
      lower: null,
      upper: null,
      choiDimension: D,
      work,
    };
  }
}
