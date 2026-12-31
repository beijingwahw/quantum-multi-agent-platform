import { verifyCssLocatedErasureUnknownError } from './css-located-erasure-unknown-error-guarantee-replay.js';
import type {
  CssLocatedErasureBlockGuaranteeRequest,
  certifyCssLocatedErasureBlockGuarantee,
} from './css-located-erasure-block-guarantee.js';
export type CssLocatedErasureBlockGuaranteeReport = ReturnType<
  typeof certifyCssLocatedErasureBlockGuarantee
>;
/** Independently reconstruct the factorization using boolean-array row rank
 * and replay each original sequentially budgeted local region population. */
export function verifyCssLocatedErasureBlockGuarantee(
  input: CssLocatedErasureBlockGuaranteeRequest,
  claimed: CssLocatedErasureBlockGuaranteeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (
    !safe(n, 1, 128) ||
    g.xChecks.length > 128 ||
    g.zChecks.length > 128 ||
    !safe(g.maximumRegions, 1, 100000) ||
    !safe(g.maximumRankWork, 1, 50000000) ||
    !safe(g.maximumUnknownErrors, 0, 10) ||
    !safe(r.maximumDecompositionWork, 1, 100000000) ||
    !safe(r.blocks.length, 1, 128) ||
    new Set(r.blocks.map((x) => x.id)).size !== r.blocks.length ||
    r.blocks.some((b) => !b.id || !b.qubits.length || b.qubits.some((q) => !safe(q, 0, n - 1))) ||
    new Set(g.locatedErasures).size !== g.locatedErasures.length ||
    g.locatedErasures.some((q) => !safe(q, 0, n - 1))
  )
    throw new RangeError('Invalid bounded CSS block replay');
  const partition = r.blocks.flatMap((b) => b.qubits);
  if (partition.length !== n || new Set(partition).size !== n)
    throw new RangeError('Invalid CSS block coordinate partition');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const parse = (s: string) => {
    if (typeof s !== 'string' || s.length !== n || /[^01]/.test(s))
      throw new RangeError('Invalid CSS block replay check');
    return Array.from(s, (x) => x === '1');
  };
  const X = g.xChecks.map(parse),
    Z = g.zChecks.map(parse);
  if (X.some((x) => Z.some((z) => x.reduce((odd, v, i) => odd !== (v && z[i]!), false))))
    throw new RangeError('Noncommuting CSS block replay');
  const rank = (items: readonly boolean[][]) => {
    const rows = items.map((x) => [...x]),
      width = items[0]?.length ?? 0;
    let pivot = 0;
    for (let i = 0; i < width; i++) {
      const at = rows.findIndex((x, j) => j >= pivot && x[i]);
      if (at < 0) continue;
      [rows[at], rows[pivot]] = [rows[pivot]!, rows[at]!];
      for (let j = pivot + 1; j < rows.length; j++)
        if (rows[j]![i])
          for (let c = i; c < width; c++) rows[j]![c] = rows[j]![c] !== rows[pivot]![c];
      pivot++;
    }
    return pivot;
  };
  const rx = rank(X),
    rz = rank(Z),
    encoded = n - rx - rz;
  if (encoded <= 0) throw new RangeError('CSS block replay requires logical qubits');
  const work =
    BigInt(n) *
    BigInt(r.blocks.length) *
    BigInt(1 + X.length * (X.length + 1) + Z.length * (Z.length + 1));
  if (work > BigInt(r.maximumDecompositionWork))
    return {
      status: 'independent-css-block-decomposition-work-withheld' as const,
      certificate: null,
    };
  const local = r.blocks.map((b) => {
    const sites = [...b.qubits].sort((a, b) => a - b),
      set = new Set(sites);
    const project = (row: readonly boolean[]) => row.map((v, i) => v && set.has(i));
    if (
      X.some((x) => rank([...X, project(x)]) !== rx) ||
      Z.some((z) => rank([...Z, project(z)]) !== rz)
    )
      return null;
    const lx = X.map((x) => sites.map((q) => x[q]!)),
      lz = Z.map((z) => sites.map((q) => z[q]!)),
      encoded = sites.length - rank(lx) - rank(lz);
    return {
      id: b.id,
      sites,
      encoded,
      xChecks: lx.map((row) => row.map((v) => (v ? '1' : '0')).join('')),
      zChecks: lz.map((row) => row.map((v) => (v ? '1' : '0')).join('')),
      locatedErasures: sites.flatMap((q, i) => (g.locatedErasures.includes(q) ? [i] : [])),
    };
  });
  if (local.some((x) => x === null) || local.reduce((a, x) => a + x!.encoded, 0) !== encoded)
    return mismatch('independent stabilizer row-space factorization differs');
  const c = p.certificate;
  if (
    !Object.is(
      p.scope,
      'verified-direct-sum-css-geometry-mixed-error-guarantee-not-decoder-performance',
    ) ||
    !Object.is(c.hardwareExecuted, false) ||
    c.encodedQubits !== encoded ||
    c.rankWorkProxy !== String(work) ||
    !c.rows.length ||
    c.rows.length > local.length
  )
    return mismatch('block certificate scope or population differs');
  let regionBudget = g.maximumRegions,
    workBudget = g.maximumRankWork,
    counterexampleBlock: string | null = null;
  for (const [i, row] of c.rows.entries()) {
    const b = local[i]!;
    if (
      row.id !== b.id ||
      JSON.stringify(row.qubits) !== JSON.stringify(b.sites) ||
      row.encodedQubits !== b.encoded
    )
      return mismatch('independent block identity or quotient rank differs');
    const request = {
      qubits: b.sites.length,
      xChecks: b.xChecks,
      zChecks: b.zChecks,
      locatedErasures: b.locatedErasures,
      maximumUnknownErrors: g.maximumUnknownErrors,
      maximumRegions: Math.max(1, regionBudget),
      maximumRankWork: Math.max(1, workBudget),
    };
    if (JSON.stringify(request) !== JSON.stringify(row.localRequest))
      return mismatch('original sequential local request budget differs');
    if (!b.encoded) {
      if (row.proof !== null)
        return mismatch('zero-logical block unexpectedly has proof population');
      continue;
    }
    if (regionBudget <= 0 || workBudget <= 0 || !row.proof)
      return mismatch('missing bounded encoded-block certificate');
    const v = verifyCssLocatedErasureUnknownError(request, row.proof);
    if (!v.certificate) return mismatch('independent local rank region census differs');
    regionBudget -= Number(v.certificate.requiredRegions);
    workBudget -= Number(
      BigInt(v.certificate.requiredRegions) * BigInt(v.certificate.rankWorkPerRegion),
    );
    if (v.status === 'verified-css-located-erasure-counterexample-region') {
      counterexampleBlock = b.id;
      if (i !== c.rows.length - 1) return mismatch('extra blocks after counterexample');
      break;
    }
  }
  if (
    (counterexampleBlock === null && c.rows.length !== local.length) ||
    c.counterexampleBlock !== counterexampleBlock ||
    c.regionsCharged !== g.maximumRegions - regionBudget ||
    c.regionWorkCharged !== g.maximumRankWork - workBudget ||
    p.status !==
      (counterexampleBlock === null
        ? 'certified-css-located-erasure-block-guarantee'
        : 'certified-css-located-erasure-block-counterexample')
  )
    return mismatch('global block result or aggregate declared budget differs');
  return {
    status:
      counterexampleBlock === null
        ? ('verified-css-located-erasure-block-guarantee' as const)
        : ('verified-css-located-erasure-block-counterexample' as const),
    certificate: {
      encodedQubits: encoded,
      regionsCharged: c.regionsCharged,
      regionWorkCharged: c.regionWorkCharged,
      counterexampleBlock,
      hardwareExecuted: false as const,
    },
  };
}
