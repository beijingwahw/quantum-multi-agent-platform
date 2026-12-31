import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { SpectrumRational } from './finite-spectrum-polynomial-certificate.js';
export interface FiniteSpectrumBernsteinRequest {
  readonly nodes: ReadonlyArray<{
    readonly x: SpectrumRational;
    readonly target: SpectrumRational;
  }>;
  readonly parity: 'even' | 'odd' | 'unrestricted';
  readonly tolerance: SpectrumRational;
  readonly maxDegree: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
function choose(n: number, k: number) {
  let x = 1n;
  for (let i = 1; i <= Math.min(k, n - k); i++) x = (x * BigInt(n - i + 1)) / BigInt(i);
  return x;
}
class Exhausted extends Error {}
/** Constructive norm-bounded finite-spectrum reference motivated by
 * arXiv:2612.46795v1. Piecewise-linear target values are sampled into a
 * Bernstein basis on t=(x+1)/2; positive basis weights sum to one, so
 * every candidate is uniformly bounded without a numerical norm scan.
 * Exact node errors, optional parity and budget are checked. The degree
 * is first in this family only, not an optimal QSP query cost.
 */
export function constructFiniteSpectrumBernstein(r: FiniteSpectrumBernsteinRequest) {
  if (
    !int(r.nodes.length, 2, 16) ||
    !int(r.maxDegree, 0, 128) ||
    !int(r.maxWork, 1, 2_000_000) ||
    !['even', 'odd', 'unrestricted'].includes(r.parity)
  )
    throw new RangeError('Invalid finite Bernstein construction bounds');
  const Q = boundedComplexRational(r.maxIntegerBits),
    zero = Q.f(0n),
    one = Q.f(1n),
    ser = serializeSignedRational;
  const cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  const read = (x: SpectrumRational) =>
    Q.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const abs = (x: SignedRational) => (x.n < 0n ? Q.neg(x) : x);
  const div = (a: SignedRational, b: SignedRational) => {
    if (b.n <= 0n) throw new RangeError('Nonpositive Bernstein interpolation width');
    return Q.f(a.n * b.d, a.d * b.n);
  };
  const eps = read(r.tolerance),
    nodes = r.nodes
      .map((x) => ({ x: read(x.x), target: read(x.target) }))
      .sort((a, b) => (cmp(a.x, b.x) < 0n ? -1 : cmp(a.x, b.x) > 0n ? 1 : 0));
  if (
    eps.n < 0n ||
    cmp(eps, one) > 0n ||
    nodes.some(
      (x, i) =>
        cmp(abs(x.x), one) > 0n ||
        cmp(abs(x.target), one) > 0n ||
        (i > 0 && cmp(x.x, nodes[i - 1]!.x) === 0n),
    )
  )
    throw new RangeError('Invalid ordered Bernstein spectrum');
  let work = 0;
  const spend = () => {
    if (work >= r.maxWork) throw new Exhausted();
    work++;
  };
  function target(x: SignedRational) {
    if (cmp(x, nodes[0]!.x) <= 0n) return nodes[0]!.target;
    if (cmp(x, nodes.at(-1)!.x) >= 0n) return nodes.at(-1)!.target;
    for (let j = 1; j < nodes.length; j++) {
      spend();
      const a = nodes[j - 1]!,
        b = nodes[j]!;
      if (cmp(x, b.x) <= 0n) {
        const u = div(Q.sub(x, a.x), Q.sub(b.x, a.x));
        return Q.add(Q.mul(Q.sub(one, u), a.target), Q.mul(u, b.target));
      }
    }
    throw new Error('Missing Bernstein interpolation interval');
  }
  function basisEvaluate(coeff: readonly SignedRational[], x: SignedRational) {
    const d = coeff.length - 1,
      t = Q.scale(Q.add(one, x), 1n, 2n),
      q = Q.sub(one, t),
      a = [one],
      b = [one];
    for (let k = 1; k <= d; k++) {
      spend();
      a.push(Q.mul(a[k - 1]!, t));
      b.push(Q.mul(b[k - 1]!, q));
    }
    return coeff.reduce((sum, v, k) => {
      spend();
      return Q.add(sum, Q.scale(Q.mul(v, Q.mul(a[k]!, b[d - k]!)), choose(d, k)));
    }, zero);
  }
  let best: {
    degree: number;
    coefficients: Array<ReturnType<typeof ser>>;
    normUpper: ReturnType<typeof ser>;
    maxNodeError: ReturnType<typeof ser>;
    nodeValues: Array<ReturnType<typeof ser>>;
  } | null = null;
  let bestError: SignedRational | null = null;
  try {
    for (let d = 0; d <= r.maxDegree; d++) {
      if (r.parity !== 'unrestricted' && d % 2 !== (r.parity === 'even' ? 0 : 1)) continue;
      const coeff = Array.from({ length: d + 1 }, (_, i) => {
        spend();
        const x = d === 0 ? zero : Q.f(BigInt(2 * i - d), BigInt(d)),
          y = target(x);
        if (r.parity === 'unrestricted') return y;
        const reflected = target(Q.neg(x));
        return Q.scale(r.parity === 'even' ? Q.add(y, reflected) : Q.sub(y, reflected), 1n, 2n);
      });
      const norm = coeff.reduce((a, b) => (cmp(a, abs(b)) >= 0n ? a : abs(b)), zero);
      if (cmp(norm, one) > 0n) throw new Error('Bernstein coefficient escaped unit interval');
      const evaluated = nodes.map((n) => basisEvaluate(coeff, n.x)),
        error = evaluated.reduce((s, v, i) => {
          const e = abs(Q.sub(v, nodes[i]!.target));
          return cmp(s, e) >= 0n ? s : e;
        }, zero);
      if (bestError === null || cmp(error, bestError) < 0n) {
        bestError = error;
        best = {
          degree: d,
          coefficients: coeff.map(ser),
          normUpper: ser(norm),
          maxNodeError: ser(error),
          nodeValues: evaluated.map(ser),
        };
      }
      if (cmp(error, eps) <= 0n)
        return {
          status: 'bounded-approximation-certified' as const,
          work,
          best,
          scope: 'bounded-real-bernstein-family-not-qsp-synthesis-or-optimal-query-degree' as const,
        };
    }
    return { status: 'degree-cap-no-target' as const, work, best };
  } catch (e) {
    if (!(e instanceof Exhausted)) throw e;
    return { status: 'work-budget-exhausted' as const, work, best };
  }
}
