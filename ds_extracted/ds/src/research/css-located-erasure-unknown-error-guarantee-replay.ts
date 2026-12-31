import { createHash } from 'node:crypto';
import type {
  CssLocatedErasureUnknownErrorRequest,
  certifyCssLocatedErasureUnknownError,
  CssLocatedErasureCounterexample,
} from './css-located-erasure-unknown-error-guarantee.js';
export type CssLocatedErasureUnknownErrorReport = ReturnType<
  typeof certifyCssLocatedErasureUnknownError
>;
/** Independent explicit-array rank projection and iterative lexicographic
 * combination replay for the fixed-erasure mixed-error guarantee. */
export function verifyCssLocatedErasureUnknownError(
  input: CssLocatedErasureUnknownErrorRequest,
  claimed: CssLocatedErasureUnknownErrorReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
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
    throw new RangeError('Invalid bounded CSS located erasure replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const all = Array.from({ length: n }, (_, i) => i),
    E = [...r.locatedErasures].sort((a, b) => a - b),
    outside = all.filter((i) => !E.includes(i)),
    m = Math.min(2 * r.maximumUnknownErrors, outside.length);
  const parse = (s: string) => {
    if (typeof s !== 'string' || s.length !== n || /[^01]/.test(s))
      throw new RangeError('Invalid CSS replay check row');
    return Array.from(s, (x) => x === '1');
  };
  const X = r.xChecks.map(parse),
    Z = r.zChecks.map(parse);
  if (X.some((x) => Z.some((z) => x.reduce((odd, v, i) => odd !== (v && z[i]!), false))))
    throw new RangeError('Noncommuting CSS replay model');
  const rank = (rows: readonly boolean[][], columns: readonly number[]) => {
    const copy = rows.map((row) => columns.map((i) => row[i]!));
    let pivot = 0;
    for (let c = 0; c < columns.length; c++) {
      const at = copy.findIndex((row, i) => i >= pivot && row[c]);
      if (at < 0) continue;
      [copy[at], copy[pivot]] = [copy[pivot]!, copy[at]!];
      for (let i = pivot + 1; i < copy.length; i++)
        if (copy[i]![c])
          for (let j = c; j < columns.length; j++) copy[i]![j] = copy[i]![j] !== copy[pivot]![j];
      pivot++;
    }
    return pivot;
  };
  const rx = rank(X, all),
    rz = rank(Z, all),
    k = n - rx - rz;
  if (k <= 0) throw new RangeError('CSS replay requires logical qubits');
  let required = 1n;
  for (let j = 0; j < m; j++) required = (required * BigInt(outside.length - j)) / BigInt(j + 1);
  const perRegion = BigInt(1 + n * (1 + 2 * (X.length + Z.length)));
  if (required > BigInt(r.maximumRegions) || required * perRegion > BigInt(r.maximumRankWork))
    return {
      status: 'independent-css-located-erasure-region-census-withheld' as const,
      certificate: null,
    };
  const indices = Array.from({ length: m }, (_, i) => i);
  let count = 0,
    counterexample: CssLocatedErasureCounterexample | null = null;
  for (;;) {
    const sites = indices.map((i) => outside[i]!),
      region = new Set([...E, ...sites]),
      inside = all.filter((i) => region.has(i)),
      complement = all.filter((i) => !region.has(i));
    const logicalX = inside.length - rank(Z, inside) - rx + rank(X, complement),
      logicalZ = inside.length - rank(X, inside) - rz + rank(Z, complement);
    count++;
    if (logicalX || logicalZ) {
      counterexample = { unknownDifferenceSites: sites, logicalX, logicalZ };
      break;
    }
    let i = m - 1;
    while (i >= 0 && indices[i] === outside.length - m + i) i--;
    if (i < 0) break;
    indices[i] = indices[i]! + 1;
    for (let j = i + 1; j < m; j++) indices[j] = indices[j - 1]! + 1;
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([n, r.xChecks, r.zChecks, E, r.maximumUnknownErrors]))
    .digest('hex');
  const expected = {
    encodedQubits: k,
    maximumUnknownErrors: r.maximumUnknownErrors,
    locatedErasures: E,
    requiredRegions: String(required),
    regionsVisited: count,
    rankWorkPerRegion: String(perRegion),
    counterexample,
    hardwareExecuted: false,
  };
  const status =
    counterexample === null
      ? 'certified-css-located-erasure-unknown-error-guarantee'
      : 'certified-css-located-erasure-counterexample-region';
  if (
    p.status !== status ||
    p.modelDigest !== digest ||
    !Object.is(
      p.scope,
      'fixed-known-erasure-plus-bounded-unknown-error-code-guarantee-not-decoder-performance',
    ) ||
    JSON.stringify(p.certificate) !== JSON.stringify(expected)
  )
    return mismatch('independent rank-region census or witness differs');
  return {
    status:
      counterexample === null
        ? ('verified-css-located-erasure-unknown-error-guarantee' as const)
        : ('verified-css-located-erasure-counterexample-region' as const),
    certificate: { ...expected, modelDigest: digest },
  };
}
