import { createHash } from 'node:crypto';
import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
export interface CssLocatedErasureCounterexample {
  readonly unknownDifferenceSites: readonly number[];
  readonly logicalX: number;
  readonly logicalZ: number;
}
export interface CssLocatedErasureUnknownErrorRequest {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
  readonly locatedErasures: readonly number[];
  readonly maximumUnknownErrors: number;
  readonly maximumRegions: number;
  readonly maximumRankWork: number;
}
/** Exact finite support-region census for a fixed erasure set E and up to t
 * unknown errors. Every possible error difference is supported on E union
 * at most 2t other sites; maximal regions suffice by monotonicity. */
export function certifyCssLocatedErasureUnknownError(input: CssLocatedErasureUnknownErrorRequest) {
  const r = structuredClone(input),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.xChecks.length > 128 ||
    r.zChecks.length > 128 ||
    !safe(r.maximumUnknownErrors, 0, 10) ||
    !safe(r.maximumRegions, 1, 100000) ||
    !safe(r.maximumRankWork, 1, 50000000) ||
    new Set(r.locatedErasures).size !== r.locatedErasures.length ||
    r.locatedErasures.some((q) => !safe(q, 0, n - 1))
  )
    throw new RangeError('Invalid bounded CSS located erasure model');
  const X = r.xChecks.map((x) => parseBinaryRow(x, n, 'X check')),
    Z = r.zChecks.map((z) => parseBinaryRow(z, n, 'Z check'));
  if (X.some((x) => Z.some((z) => oddParity(x & z))))
    throw new RangeError('Noncommuting CSS located erasure model');
  const rx = gf2Rank(X),
    rz = gf2Rank(Z),
    k = n - rx - rz;
  if (k <= 0) throw new RangeError('CSS located erasure model requires logical qubits');
  const E = new Set(r.locatedErasures),
    outside = Array.from({ length: n }, (_, i) => i).filter((i) => !E.has(i)),
    m = Math.min(2 * r.maximumUnknownErrors, outside.length);
  let total = 1n;
  for (let i = 1; i <= m; i++) total = (total * BigInt(outside.length - i + 1)) / BigInt(i);
  const perRegion = BigInt(1 + n * (1 + 2 * (X.length + Z.length)));
  const scope =
    'fixed-known-erasure-plus-bounded-unknown-error-code-guarantee-not-decoder-performance' as const;
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify([
        n,
        r.xChecks,
        r.zChecks,
        [...E].sort((a, b) => a - b),
        r.maximumUnknownErrors,
      ]),
    )
    .digest('hex');
  if (total > BigInt(r.maximumRegions) || total * perRegion > BigInt(r.maximumRankWork))
    return {
      status: 'css-located-erasure-region-census-withheld' as const,
      modelDigest,
      requiredRegions: String(total),
      scope,
      certificate: null,
    };
  const base = [...E].reduce((mask, q) => mask | (1n << BigInt(q)), 0n),
    all = (1n << BigInt(n)) - 1n;
  let visited = 0;
  const holder: { counter: CssLocatedErasureCounterexample | null } = { counter: null };
  function visit(start: number, sites: number[], mask: bigint): boolean {
    if (sites.length === m) {
      visited++;
      const complement = all ^ mask,
        size = E.size + m;
      const logicalX =
        size - gf2Rank(Z.map((x) => x & mask)) - rx + gf2Rank(X.map((x) => x & complement));
      const logicalZ =
        size - gf2Rank(X.map((x) => x & mask)) - rz + gf2Rank(Z.map((x) => x & complement));
      if (!safe(logicalX, 0, k) || !safe(logicalZ, 0, k))
        throw new Error('CSS located erasure rank invariant');
      if (logicalX || logicalZ) {
        holder.counter = { unknownDifferenceSites: [...sites], logicalX, logicalZ };
        return false;
      }
      return true;
    }
    for (let i = start; i <= outside.length - (m - sites.length); i++) {
      const q = outside[i]!;
      if (!visit(i + 1, [...sites, q], mask | (1n << BigInt(q)))) return false;
    }
    return true;
  }
  const complete = visit(0, [], base);
  return {
    status: complete
      ? ('certified-css-located-erasure-unknown-error-guarantee' as const)
      : ('certified-css-located-erasure-counterexample-region' as const),
    modelDigest,
    scope,
    certificate: {
      encodedQubits: k,
      maximumUnknownErrors: r.maximumUnknownErrors,
      locatedErasures: [...E].sort((a, b) => a - b),
      requiredRegions: String(total),
      regionsVisited: visited,
      rankWorkPerRegion: String(perRegion),
      counterexample: holder.counter,
      hardwareExecuted: false as const,
    },
  };
}
