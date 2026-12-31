/** Exact stabilizer-code Knill–Laflamme gate for a combined error list.
 * arXiv:2612.45463v1 Eq. (1): old/new cross terms are essential; coherent
 * Pauli sums must remain single operators. Scope is exact Gaussian-rational
 * coefficients and a signed independent stabilizer basis, not general codes. */
import { createHash } from 'node:crypto';
import { oddParity } from './binary-linear.js';
import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
export interface KlPauliTerm {
  readonly word: string;
  readonly coefficient: GaussianRationalInput;
}
export interface KlError {
  readonly id: string;
  readonly terms: readonly KlPauliTerm[];
}
export interface KlStabilizer {
  readonly word: string;
  readonly sign: 1 | -1;
}
export interface KlPauliSpanRequest {
  readonly qubits: number;
  readonly stabilizers: readonly KlStabilizer[];
  readonly oldErrors: readonly KlError[];
  readonly newErrors: readonly KlError[];
  readonly maxTerms: number;
  readonly maxRationalBits: number;
}
/** p denotes i^p X^x Z^z, with Y=iXZ. */
interface Pauli {
  readonly x: bigint;
  readonly z: bigint;
  readonly p: number;
}
const multiply = (a: Pauli, b: Pauli): Pauli => ({
  x: a.x ^ b.x,
  z: a.z ^ b.z,
  p: (a.p + b.p + (oddParity(a.z & b.x) ? 2 : 0)) % 4,
});
const anti = (a: Pauli, b: Pauli) => oddParity((a.x & b.z) ^ (a.z & b.x));
function pauli(word: string, n: number, sign: 1 | -1 = 1): Pauli {
  if (typeof word !== 'string' || word.length !== n || /[^IXYZ]/.test(word))
    throw new RangeError('Invalid KL Pauli word');
  let x = 0n,
    z = 0n,
    p = sign === -1 ? 2 : 0;
  for (const [i, c] of [...word].entries()) {
    const b = 1n << BigInt(i);
    if (c === 'X' || c === 'Y') x |= b;
    if (c === 'Z' || c === 'Y') z |= b;
    if (c === 'Y') p++;
  }
  return { x, z, p: p % 4 };
}
export function certifyKlPauliSpan(request: KlPauliSpanRequest) {
  const n = request.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    request.stabilizers.length > n ||
    request.oldErrors.length + request.newErrors.length > 128 ||
    !Number.isSafeInteger(request.maxTerms) ||
    request.maxTerms < 0 ||
    request.maxTerms > 200000
  )
    throw new RangeError('Invalid bounded KL model');
  const c = boundedComplexRational(request.maxRationalBits);
  const stabilizers = request.stabilizers.map((s) => {
    const sign: unknown = s.sign;
    if (sign !== 1 && sign !== -1) throw new RangeError('Invalid stabilizer sign');
    return pauli(s.word, n, sign);
  });
  for (const [i, a] of stabilizers.entries())
    if (stabilizers.slice(i + 1).some((b) => anti(a, b)))
      throw new RangeError('Noncommuting stabilizer basis');
  const mask = (a: Pauli) => a.x | (a.z << BigInt(n));
  const pivots = new Map<number, Pauli>();
  // Pivot rows retain their actual signed phase. Reducing a commuting word
  // by these stabilizers preserves its action on the codespace.
  for (const g of stabilizers) {
    let v = g;
    for (const [bit, b] of [...pivots.entries()].sort((a, b) => b[0] - a[0]))
      if ((mask(v) & (1n << BigInt(bit))) !== 0n) v = multiply(v, b);
    if (mask(v) === 0n) throw new RangeError('Dependent stabilizer basis');
    pivots.set(mask(v).toString(2).length - 1, v);
  }
  const basis = [...pivots.entries()].sort((a, b) => b[0] - a[0]);
  const ids = new Set<string>();
  const errors = [...request.oldErrors, ...request.newErrors].map((e) => {
    if (
      typeof e.id !== 'string' ||
      !e.id.trim() ||
      ids.has(e.id) ||
      e.terms.length < 1 ||
      e.terms.length > 64
    )
      throw new RangeError('Invalid KL error identity or Pauli expansion');
    ids.add(e.id);
    return {
      id: e.id,
      terms: e.terms.map((t) => ({ p: pauli(t.word, n), c: c.pc(t.coefficient) })),
    };
  });
  if (errors.length === 0) throw new RangeError('Empty KL error set');
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify([
        'stabilizer-kl-gaussian-rational-v1',
        n,
        request.stabilizers,
        request.oldErrors.length,
        errors.map((e) => [
          e.id,
          e.terms.map((t) => [t.p.x.toString(), t.p.z.toString(), t.p.p, c.serialize(t.c)]),
        ]),
      ]),
    )
    .digest('hex');
  const phases = [
    c.one,
    { re: c.zero.re, im: c.one.re },
    c.cscale(c.one, -1n),
    { re: c.zero.re, im: c.neg(c.one.re) },
  ];
  let work = 0,
    pairs = 0;
  for (const [i, a] of errors.entries())
    for (const b of errors.slice(i)) {
      const coeffs = new Map<bigint, GaussianRational>();
      for (const x of a.terms)
        for (const y of b.terms) {
          if (work === request.maxTerms)
            return {
              status: 'budget-exhausted' as const,
              modelDigest,
              work,
              pairs,
              logicalQubits: n - stabilizers.length,
            };
          work++;
          let p = multiply(x.p, y.p);
          if (stabilizers.some((s) => anti(p, s))) continue; // maps outside codespace
          for (const [bit, row] of basis)
            if ((mask(p) & (1n << BigInt(bit))) !== 0n) p = multiply(p, row);
          const k = mask(p);
          const z = c.cmul(c.cmul(c.conj(x.c), y.c), phases[p.p]!);
          coeffs.set(k, c.cadd(coeffs.get(k) ?? c.zero, z));
        }
      pairs++;
      for (const [logical, v] of coeffs)
        if (logical !== 0n && (v.re.n !== 0n || v.im.n !== 0n))
          return {
            status: 'not-correctable' as const,
            modelDigest,
            work,
            pairs,
            logicalQubits: n - stabilizers.length,
            witness: {
              left: a.id,
              right: b.id,
              logicalCoset: logical.toString(16),
              coefficient: c.serialize(v),
            },
          };
    }
  return {
    status: 'correctable-on-declared-span' as const,
    modelDigest,
    work,
    pairs,
    logicalQubits: n - stabilizers.length,
  };
}
