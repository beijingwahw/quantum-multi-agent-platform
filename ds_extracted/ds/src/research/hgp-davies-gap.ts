import { createHash } from 'node:crypto';
import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
type F = { n: bigint; d: bigint };
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function f(n: bigint, d: bigint): F {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
const show = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const wt = (v: number) => {
  let w = 0;
  for (let x = v; x; x &= x - 1) w++;
  return w;
};
const arr = (x: unknown): boolean => Array.isArray(x);
export interface HgpDaviesRequest {
  readonly factorA: { readonly bits: number; readonly checks: readonly string[] };
  readonly factorB: { readonly bits: number; readonly checks: readonly string[] };
  readonly odds: { readonly numerator: number; readonly denominator: number };
  readonly maxStatesPerFactor: number;
}
/** arXiv:2612.40063v1 Corollary 2.8. Full-row-rank classical factors and
 * unit-strength HGP stabilizers. Give each classical factor an independent
 * exact heat-bath Poincare tree lower bound; combine with the theorem's
 * charged-sector floor at ell=w=2r. This is a gap lower bound, not a decoder
 * threshold or the experimentally retained lifetime of a logical qubit. */
export function certifyHgpDaviesGap(r: HgpDaviesRequest) {
  if (
    !int(r.odds.numerator, 1, 1000000) ||
    !int(r.odds.denominator, 1, 1000000) ||
    r.odds.numerator <= r.odds.denominator ||
    !int(r.maxStatesPerFactor, 2, 65536)
  )
    throw new RangeError('Invalid HGP thermal odds or reference budget');
  const A = BigInt(r.odds.numerator),
    B = BigInt(r.odds.denominator);
  function analyzeFactor(t: HgpDaviesRequest['factorA']) {
    const n = t.bits,
      m = t.checks.length;
    if (!int(n, 1, 16) || !arr(t.checks) || !int(m, 1, n) || 2 ** n > r.maxStatesPerFactor)
      throw new RangeError('Classical factor exceeds bounded finite reference');
    const rows = Array.from(t.checks, (row) => parseBinaryRow(row, n, 'HGP factor'));
    if (gf2Rank(rows) !== m)
      throw new RangeError('HGP classical factor does not have full row rank');
    const rowWeight = Math.max(...rows.map((x) => wt(Number(x))));
    const colWeight = Math.max(
      ...Array.from({ length: n }, (_, i) =>
        rows.reduce((v, x) => v + Number((x >> BigInt(i)) & 1n), 0),
      ),
    );
    const maxWeight = Math.max(rowWeight, colWeight);
    const N = 2 ** n;
    const energy = Array.from({ length: N }, (_, x) =>
      rows.reduce((v, z) => v + (oddParity(z & BigInt(x)) ? 1 : 0), 0),
    );
    const weights = energy.map((v) => A ** BigInt(m - v) * B ** BigInt(v));
    const load = weights.map((v, i) => v * BigInt(wt(i)));
    const rate = (dv: number) => {
      const a = A ** BigInt(Math.abs(dv)),
        b = B ** BigInt(Math.abs(dv));
      return dv >= 0 ? f(b, a + b) : f(a, a + b);
    };
    let gap: F | null = null,
      bottleneck: {
        state: number;
        parent: number;
        load: string;
        conductance: ReturnType<typeof show>;
      } | null = null;
    for (let i = N - 1; i > 0; i--) {
      const parent = i & (i - 1),
        dv = energy[i]! - energy[parent]!,
        q = rate(dv),
        reverse = rate(-dv);
      if (weights[parent]! * q.n * reverse.d !== weights[i]! * reverse.n * q.d)
        throw new Error('HGP factor detailed-balance invariant');
      const ratio = f(weights[parent]! * q.n, q.d * load[i]!);
      if (gap === null || cmp(ratio, gap) < 0) {
        gap = ratio;
        bottleneck = {
          state: i,
          parent,
          load: load[i]!.toString(),
          conductance: show(f(weights[parent]! * q.n, q.d)),
        };
      }
      load[parent]! += load[i]!;
    }
    if (gap === null || bottleneck === null) throw new Error('Empty HGP factor bound');
    return {
      gap,
      report: {
        bits: n,
        checks: m,
        dimension: n - m,
        maxRowWeight: rowWeight,
        maxColumnWeight: colWeight,
        maxWeight,
        states: N,
        verifiedDetailedBalanceTreeEdges: N - 1,
        treeGapLower: show(gap),
        bottleneck,
      },
    };
  }
  const a = analyzeFactor(r.factorA),
    b = analyzeFactor(r.factorB),
    maxWeight = Math.max(a.report.maxWeight, b.report.maxWeight);
  const ell = 2 * maxWeight,
    w = ell,
    qa = A ** BigInt(ell),
    qb = B ** BigInt(ell),
    exp = (ell * (w + 1)) / 2;
  const charged = f(
    qb * B ** BigInt(exp),
    (qa + qb) * BigInt(w * ell * (ell + 1)) * A ** BigInt(exp),
  );
  let bound = [charged, a.gap, b.gap].reduce((x, y) => (cmp(x, y) <= 0 ? x : y));
  const highTemperatureSufficient = (A - B) * BigInt(2 * ell * w) < B;
  if (highTemperatureSufficient && cmp(charged, bound) > 0) bound = charged;
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    physicalQubits: a.report.bits * b.report.bits + a.report.checks * b.report.checks,
    logicalQubits: a.report.dimension * b.report.dimension,
    ell,
    w,
    chargedSectorLower: show(charged),
    factorA: a.report,
    factorB: b.report,
    highTemperatureSufficient,
    quantumGapLower: show(bound),
    scope: 'full-row-rank-HGP-classical-factor-Davies-gap-lower-not-logical-lifetime' as const,
  };
}
