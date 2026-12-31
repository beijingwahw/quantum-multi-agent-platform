import { createHash } from 'node:crypto';
/** Directed finite entropy intervals for structured state families in
 * arXiv:2612.40590v1 Theorems 1–2. No arbitrary tomography reconstructed. */
export type PauliMemoryUncertaintyRequest =
  | {
      readonly contextId: string;
      readonly kind: 'pure-bipartite-qubit';
      readonly blochNumerators: readonly [number, number, number];
      readonly denominator: number;
    }
  | {
      readonly contextId: string;
      readonly kind: 'bell-diagonal';
      readonly bellNumerators: readonly [number, number, number, number];
      readonly denominator: number;
    }
  | {
      readonly contextId: string;
      readonly kind: 'generalized-ghz-distributed';
      readonly earlyNumerator: number;
      readonly denominator: number;
    };
const S = 1n << 128n,
  M = 80;
type I = readonly [bigint, bigint];
const Z: I = [0n, 0n],
  ONE: I = [S, S],
  TWO: I = [2n * S, 2n * S];
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const abs = (a: bigint) => (a < 0n ? -a : a);
const add = (a: I, b: I): I => [a[0] + b[0], a[1] + b[1]];
const sub = (a: I, b: I): I => [a[0] - b[1], a[1] - b[0]];
const scale = (a: I, k: bigint): I => [a[0] * k, a[1] * k];
const max = (a: I, b: I): I => [a[0] > b[0] ? a[0] : b[0], a[1] > b[1] ? a[1] : b[1]];
const sum = (a: readonly I[]) => a.reduce(add, Z);
const ser = (a: I) => ({
  lowerNumerator: a[0].toString(),
  upperNumerator: a[1].toString(),
  denominator: S.toString(),
});
function twiceAtanh(n: bigint, d: bigint): I {
  if (n === 0n) return Z;
  const y: I = [(n * S) / d, ceil(n * S, d)];
  const y2: I = [(y[0] * y[0]) / S, ceil(y[1] * y[1], S)];
  let power = y,
    lo = 0n,
    hi = 0n;
  for (let j = 0; j < M; j++) {
    const k = BigInt(2 * j + 1);
    lo += (2n * power[0]) / k;
    hi += ceil(2n * power[1], k);
    power = [(power[0] * y2[0]) / S, ceil(power[1] * y2[1], S)];
  }
  // 2 sum_{j>=M} y^(2j+1)/(2j+1) <= 2 y^(2M+1)/( (2M+1)(1-y²)).
  hi += ceil(2n * power[1] * S, BigInt(2 * M + 1) * (S - y2[1]));
  return [lo, hi];
}
const LN2 = twiceAtanh(1n, 3n);
function entropyTerm(p: bigint, q: bigint): I {
  if (p === 0n || p === q) return Z;
  let k = q.toString(2).length - p.toString(2).length;
  if (p << BigInt(k) > q) k--;
  const d = p << BigInt(k),
    ln = twiceAtanh(q - d, q + d);
  const lo = BigInt(k) * S + (ln[0] * S) / LN2[1],
    hi = BigInt(k) * S + ceil(ln[1] * S, LN2[0]);
  return [(p * lo) / q, ceil(p * hi, q)];
}
const binary = (p: bigint, q: bigint): I => {
  const h = add(entropyTerm(p, q), entropyTerm(q - p, q));
  return [h[0] > S ? S : h[0], h[1] > S ? S : h[1]];
};
function sqrtFloor(x: bigint) {
  if (x === 0n) return 0n;
  let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const z = (y + x / y) >> 1n;
    if (z >= y) return y;
    y = z;
  }
}
const isArray = (x: unknown): boolean => Array.isArray(x);
export function evaluatePauliMemoryUncertainty(r: PauliMemoryUncertaintyRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Number.isSafeInteger(r.denominator) ||
    r.denominator <= 0
  )
    throw new RangeError('Invalid Pauli memory state context');
  const D = BigInt(r.denominator),
    kind: unknown = r.kind;
  if (
    kind !== 'pure-bipartite-qubit' &&
    kind !== 'bell-diagonal' &&
    kind !== 'generalized-ghz-distributed'
  )
    throw new RangeError('Unsupported Pauli memory family ' + String(kind));
  let entropyA: I,
    conditionalA: I | null = null,
    entropyEach: I[],
    holevo: I[],
    pairBound: I,
    stateBound: I;
  if (r.kind === 'pure-bipartite-qubit') {
    const v = r.blochNumerators;
    if (!isArray(v) || Array.from(v).length !== 3 || !Array.from(v).every(Number.isSafeInteger))
      throw new RangeError('Invalid pure-state Bloch vector');
    const norm = Array.from(v, BigInt).reduce((s, x) => s + x * x, 0n);
    if (norm > D * D) throw new RangeError('Unphysical Bloch ball');
    const radiusLo = sqrtFloor((norm * S * S) / (D * D)),
      radiusHi = radiusLo * radiusLo * D * D === norm * S * S ? radiusLo : radiusLo + 1n;
    // h2((1+r)/2) is decreasing for r>=0.
    entropyA = [binary(S + radiusHi, 2n * S)[0], binary(S + radiusLo, 2n * S)[1]];
    conditionalA = sub(Z, entropyA);
    entropyEach = Array.from(v, (x) => binary(D + BigInt(x), 2n * D));
    holevo = [entropyA, entropyA, entropyA];
    pairBound = [(3n * (S + conditionalA[0])) / 2n, ceil(3n * (S + conditionalA[1]), 2n)];
    stateBound = sub(TWO, scale(entropyA, 2n));
  } else if (r.kind === 'bell-diagonal') {
    const v = r.bellNumerators;
    if (
      !isArray(v) ||
      Array.from(v).length !== 4 ||
      !Array.from(v).every((x) => Number.isSafeInteger(x) && x >= 0) ||
      Array.from(v, BigInt).reduce((a, b) => a + b, 0n) !== D
    )
      throw new RangeError('Bell populations must be normalized');
    const [a, b, c, d] = Array.from(v, BigInt) as [bigint, bigint, bigint, bigint];
    entropyA = ONE;
    const AB = sum([a, b, c, d].map((x) => entropyTerm(x, D)));
    conditionalA = sub(AB, ONE);
    const corr = [a - b + c - d, -a + b + c - d, a + b - c - d];
    const H = corr.map((x) => binary(D + abs(x), 2n * D));
    entropyEach = [ONE, ONE, ONE];
    holevo = H.map((h) => sub(ONE, h));
    pairBound = [(3n * AB[0]) / 2n, ceil(3n * AB[1], 2n)];
    stateBound = sub([3n * S, 3n * S], sum(holevo));
  } else {
    if (
      !Number.isSafeInteger(r.earlyNumerator) ||
      r.earlyNumerator < 0 ||
      r.earlyNumerator > r.denominator
    )
      throw new RangeError('Invalid GHZ population');
    entropyA = binary(BigInt(r.earlyNumerator), D);
    entropyEach = [ONE, ONE, entropyA];
    holevo = [Z, Z, entropyA];
    pairBound = [(3n * S) / 2n, (3n * S) / 2n];
    stateBound = TWO;
  }
  const conditional = entropyEach.map((e, i) => max(Z, sub(e, holevo[i]!)));
  const total = sum(conditional),
    strengthened = max(pairBound, stateBound);
  if (total[1] < strengthened[0])
    throw new Error('Structured entropy uncertainty bound contradiction');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    kind: r.kind,
    entropyA: ser(entropyA),
    entropyAGivenMemory: conditionalA === null ? null : ser(conditionalA),
    pauliMarginalEntropies: entropyEach.map(ser),
    holevoEntropies: holevo.map(ser),
    conditionalEntropies: conditional.map(ser),
    totalConditionalUncertainty: ser(total),
    pairwiseBound: ser(pairBound),
    stateDependentBound: ser(stateBound),
    strengthenedBound: ser(strengthened),
    boundImprovement: ser(max(Z, sub(strengthened, pairBound))),
    scope: 'structured-ideal-state-directed-entropy' as const,
  };
}
