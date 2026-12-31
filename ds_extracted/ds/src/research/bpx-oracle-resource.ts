/** Exact integer accounting of the explicit BPX oracles, arXiv:2612.45847v1
 * Theorem 5.1/5.3, Tables 3/4. Rotations count as one abstract gate;
 * native routing, synthesis, QSVT phase design and state preparation are
 * not established by these formulas. */
type Pair = readonly [bigint, bigint];
const add = (a: Pair, b: Pair): Pair => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Pair, n: bigint): Pair => [a[0] * n, a[1] * n];
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const bits = (n: bigint) => (n <= 1n ? 0n : BigInt((n - 1n).toString(2).length));
const pop = (n: bigint) => BigInt([...n.toString(2)].filter((c) => c === '1').length);
const show = (a: Pair) => ({ cnot: a[0].toString(), oneQubit: a[1].toString() });
const bound = (n: number, min = 1, max = 1_000_000) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
function beta(s: bigint): Pair {
  if ((s & (s - 1n)) === 0n) return [0n, bits(s)];
  const b = BigInt(s.toString(2).length - 1),
    w = pop(s);
  let v = 0n,
    t = s;
  while ((t & 1n) === 0n) {
    v++;
    t >>= 1n;
  }
  return [b - v + 2n * w - 4n, 2n * b - v + 7n * w - 10n];
}
function chi(n: bigint): Pair {
  if (n < 1n) throw new RangeError('Invalid controlled gate width');
  return n === 1n ? [1n, 0n] : [12n * n - 18n, 18n * n - 27n + 2n * max(n - 3n, 0n)];
}
// Sum of zeros over fixed-width representations of 1,...,d-1,
// via complete binary cycles, not an O(d) loop.
function zeroSum(d: bigint, q: bigint) {
  let ones = 0n;
  for (let j = 0n; j < q; j++) {
    const half = 1n << j,
      period = 2n * half;
    ones += (d / period) * half + max((d % period) - half, 0n);
  }
  return (d - 1n) * q - ones;
}
function calculate(dimension: number, levels: number) {
  if (!bound(dimension) || !bound(levels, 2))
    throw new RangeError('Invalid BPX dimension or levels');
  const d = BigInt(dimension),
    L = BigInt(levels),
    qd = bits(d),
    qL = bits(L),
    rL = L - 1n - qL;
  const omega = pop(L - 1n),
    w = max(L - 2n, d >= 2n ? 1n : 0n),
    u = (d >= 3n ? 1n : 0n) + (d >= 5n ? 1n : 0n);
  const W = max(rL + w, u);
  const decoder: Pair = [8n * rL + qL - omega, 9n * rL + omega];
  const difference: Pair = [19n * L - 25n, 27n * L - 31n];
  const edge: Pair = [L - 1n, 2n * (L - 1n)];
  const interpolation: Pair = mul([19n * L - 18n, 24n * L - 24n], d - 1n);
  const level = add(add(add(mul(decoder, 2n), difference), add(edge, interpolation)), beta(L));
  let routing: Pair = [0n, 0n];
  if (d === 2n) routing = [8n * L, 9n * L];
  else if (d > 2n)
    routing = add(mul(add([8n * L, 9n * L], mul(chi(qd), 2n)), d - 1n), [0n, 2n * zeroSum(d, qd)]);
  const gradient = add(add(beta(d), level), mul(routing, 2n));
  const gram = add(add(mul(beta(d), 2n), mul(level, 2n)), mul(routing, 2n));
  const a = 1n + (d - 1n) * (L - 1n);
  const nG = d * L + qd + qL + a + W,
    nB = d * L + qd + 2n * qL + 2n * a + W;
  const flag = add(chi(a), [0n, 2n * a + 1n]);
  const direct: Pair =
    d === 1n
      ? [15n * L - 6n, 18n * L - 2n]
      : add(
          add(
            [d * (15n * L - 6n), d * (18n * L - 9n) + 7n + 2n * (zeroSum(d, qd) + qd)],
            mul(chi(qd + 1n), 2n * d),
          ),
          mul(beta(d), 2n),
        );
  const directWidth = d === 1n ? 2n * L + 2n : (d + 1n) * L + qd + 3n;
  return {
    d,
    L,
    qd,
    qL,
    W,
    decoder,
    difference,
    edge,
    interpolation,
    level,
    routing,
    gradient,
    gram,
    gramReuse: add(gram, flag),
    direct,
    directWidth,
    nG,
    nB,
    nReuse: nB - (a - 1n),
    normalizationSquared: 4n * d * L,
  };
}
export function bpxOracleResourceLedger(dimension: number, levels: number) {
  const c = calculate(dimension, levels);
  return {
    dimension,
    levels,
    directionBits: c.qd.toString(),
    levelBits: c.qL.toString(),
    workspaceQubits: c.W.toString(),
    gradient: { width: c.nG.toString(), ...show(c.gradient) },
    gram: { width: c.nB.toString(), ...show(c.gram) },
    gramAncillaReuse: { width: c.nReuse.toString(), ...show(c.gramReuse) },
    direct: { width: c.directWidth.toString(), ...show(c.direct) },
    comparisonScope: 'equal-data-register-width-not-identical-discretization' as const,
    components: {
      decoder: show(c.decoder),
      difference: show(c.difference),
      edgeCopy: show(c.edge),
      interpolation: show(c.interpolation),
      level: show(c.level),
      routing: show(c.routing),
    },
    gramNormalization: c.normalizationSquared.toString(),
    gradientNormalizationSquared: c.normalizationSquared.toString(),
    scope: 'published-abstract-oracle-gate-count-not-compiled-hardware-cost' as const,
  };
}
export interface BpxExecutionRequest {
  readonly dimension: number;
  readonly levels: number;
  readonly oracle: 'gradient' | 'gram' | 'gram-ancilla-reuse' | 'direct';
  /** Includes inverse and adjoint oracle invocations. */
  readonly queries: number;
  readonly projectorPhases: number;
  readonly phaseCost: { readonly cnot: number; readonly oneQubit: number };
  readonly rhsCalls: number;
  readonly rhsCost: { readonly cnot: number; readonly oneQubit: number };
  /** All other coherent overhead, including projections, amplification reflections, etc. */
  readonly overhead: { readonly cnot: number; readonly oneQubit: number };
  /** Certified lower bound, supplied by caller, for one whole attempt. */
  readonly successLower: { readonly numerator: number; readonly denominator: number };
}
function gatePair(x: { cnot: number; oneQubit: number }): Pair {
  if (!bound(x.cnot, 0, 1_000_000_000) || !bound(x.oneQubit, 0, 1_000_000_000))
    throw new RangeError('Invalid BPX declared gate count');
  return [BigInt(x.cnot), BigInt(x.oneQubit)];
}
function fraction(n: bigint, d: bigint) {
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: (n / a).toString(), denominator: (d / a).toString() };
}
export function evaluateBpxExecutionCost(r: BpxExecutionRequest) {
  const c = calculate(r.dimension, r.levels);
  if (
    !['gradient', 'gram', 'gram-ancilla-reuse', 'direct'].includes(r.oracle) ||
    !bound(r.queries, 1, 1_000_000_000) ||
    !bound(r.projectorPhases, 1, 1_000_000_000) ||
    !bound(r.rhsCalls, 1, 1_000_000_000) ||
    !bound(r.successLower.numerator) ||
    !bound(r.successLower.denominator) ||
    r.successLower.numerator > r.successLower.denominator
  )
    throw new RangeError('Invalid BPX declared execution contract');
  const oracle =
    r.oracle === 'gradient'
      ? c.gradient
      : r.oracle === 'gram'
        ? c.gram
        : r.oracle === 'direct'
          ? c.direct
          : c.gramReuse;
  const attempt = add(
    add(mul(oracle, BigInt(r.queries)), mul(gatePair(r.phaseCost), BigInt(r.projectorPhases))),
    add(mul(gatePair(r.rhsCost), BigInt(r.rhsCalls)), gatePair(r.overhead)),
  );
  const n = BigInt(r.successLower.numerator),
    d = BigInt(r.successLower.denominator);
  return {
    perAttempt: show(attempt),
    attemptsExpectedUpper: fraction(d, n),
    independentRestartExpectedCostUpper: {
      cnot: fraction(attempt[0] * d, n),
      oneQubit: fraction(attempt[1] * d, n),
    },
    scope: 'conditional-declared-query-and-success-cost-not-QSVT-synthesis-proof' as const,
  };
}
