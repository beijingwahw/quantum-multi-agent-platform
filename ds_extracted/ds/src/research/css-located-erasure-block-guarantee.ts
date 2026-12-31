import { parseBinaryRow, gf2Rank, oddParity } from './binary-linear.js';
import {
  certifyCssLocatedErasureUnknownError,
  type CssLocatedErasureUnknownErrorRequest,
} from './css-located-erasure-unknown-error-guarantee.js';
export interface CssLocatedErasureBlockGuaranteeRequest {
  readonly geometry: CssLocatedErasureUnknownErrorRequest;
  readonly blocks: ReadonlyArray<{ readonly id: string; readonly qubits: readonly number[] }>;
  readonly maximumDecompositionWork: number;
}
export interface CssLocatedErasureBlockRow {
  readonly id: string;
  readonly qubits: readonly number[];
  readonly encodedQubits: number;
  readonly localRequest: CssLocatedErasureUnknownErrorRequest;
  readonly proof: ReturnType<typeof certifyCssLocatedErasureUnknownError> | null;
}
/** Exact declared direct-sum factorization of both stabilizer row spaces.
 * A nontrivial global logical then has a nontrivial sector in some block,
 * so all unknown errors may be concentrated within one block. */
export function certifyCssLocatedErasureBlockGuarantee(
  input: CssLocatedErasureBlockGuaranteeRequest,
) {
  const r = structuredClone(input),
    g = r.geometry,
    n = g.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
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
    throw new RangeError('Invalid bounded CSS direct-sum loss model');
  const partition = r.blocks.flatMap((x) => x.qubits);
  if (partition.length !== n || new Set(partition).size !== n)
    throw new RangeError('CSS block partition must cover each coordinate exactly once');
  const X = g.xChecks.map((x) => parseBinaryRow(x, n, 'X check')),
    Z = g.zChecks.map((z) => parseBinaryRow(z, n, 'Z check'));
  if (X.some((x) => Z.some((z) => oddParity(x & z))))
    throw new RangeError('Noncommuting CSS block model');
  const rx = gf2Rank(X),
    rz = gf2Rank(Z),
    encoded = n - rx - rz;
  if (encoded <= 0) throw new RangeError('CSS block loss model requires logical qubits');
  const units =
    BigInt(n) *
    BigInt(r.blocks.length) *
    BigInt(1 + X.length * (X.length + 1) + Z.length * (Z.length + 1));
  const scope =
    'verified-direct-sum-css-geometry-mixed-error-guarantee-not-decoder-performance' as const;
  const withheld = (reason: string) => ({
    status: 'css-located-erasure-block-guarantee-withheld' as const,
    reason,
    scope,
    certificate: null,
  });
  if (units > BigInt(r.maximumDecompositionWork))
    return withheld('declared direct-sum rank-work proxy exceeds cap');
  const local = r.blocks.map((b) => {
    const sites = [...b.qubits].sort((a, b) => a - b),
      mask = sites.reduce((a, i) => a | (1n << BigInt(i)), 0n);
    const xv = X.map((x) => x & mask),
      zv = Z.map((z) => z & mask);
    if (xv.some((x) => gf2Rank([...X, x]) !== rx) || zv.some((z) => gf2Rank([...Z, z]) !== rz))
      return null;
    const project = (x: bigint) =>
      sites.map((q) => (((x >> BigInt(q)) & 1n) === 0n ? '0' : '1')).join('');
    const xChecks = xv.map(project),
      zChecks = zv.map(project),
      k = sites.length - gf2Rank(xv) - gf2Rank(zv);
    if (k < 0) throw new Error('Invalid CSS direct-sum block rank');
    return {
      id: b.id,
      sites,
      xChecks,
      zChecks,
      k,
      locatedErasures: sites.flatMap((q, i) => (g.locatedErasures.includes(q) ? [i] : [])),
    };
  });
  if (local.some((x) => x === null))
    return withheld('declared block partition does not factor both stabilizer row spaces');
  if (local.reduce((s, x) => s + x!.k, 0) !== encoded)
    throw new Error('CSS direct-sum encoded dimension invariant');
  let regionBudget = g.maximumRegions,
    workBudget = g.maximumRankWork;
  const rows: CssLocatedErasureBlockRow[] = [];
  for (const x of local) {
    if (x === null) throw new Error('Missing validated block');
    const request = {
      qubits: x.sites.length,
      xChecks: x.xChecks,
      zChecks: x.zChecks,
      locatedErasures: x.locatedErasures,
      maximumUnknownErrors: g.maximumUnknownErrors,
      maximumRegions: Math.max(1, regionBudget),
      maximumRankWork: Math.max(1, workBudget),
    };
    if (x.k === 0) {
      rows.push({
        id: x.id,
        qubits: x.sites,
        encodedQubits: 0,
        localRequest: request,
        proof: null,
      });
      continue;
    }
    if (regionBudget <= 0 || workBudget <= 0)
      return withheld('declared complete region/work budget exhausted');
    const proof = certifyCssLocatedErasureUnknownError(request);
    if (!proof.certificate) return withheld('local region census withheld');
    regionBudget -= Number(proof.certificate.requiredRegions);
    workBudget -= Number(
      BigInt(proof.certificate.requiredRegions) * BigInt(proof.certificate.rankWorkPerRegion),
    );
    rows.push({ id: x.id, qubits: x.sites, encodedQubits: x.k, localRequest: request, proof });
    if (proof.status === 'certified-css-located-erasure-counterexample-region')
      return {
        status: 'certified-css-located-erasure-block-counterexample' as const,
        scope,
        certificate: {
          encodedQubits: encoded,
          rows,
          rankWorkProxy: String(units),
          regionsCharged: g.maximumRegions - regionBudget,
          regionWorkCharged: g.maximumRankWork - workBudget,
          counterexampleBlock: x.id,
          hardwareExecuted: false as const,
        },
      };
  }
  return {
    status: 'certified-css-located-erasure-block-guarantee' as const,
    scope,
    certificate: {
      encodedQubits: encoded,
      rows,
      rankWorkProxy: String(units),
      regionsCharged: g.maximumRegions - regionBudget,
      regionWorkCharged: g.maximumRankWork - workBudget,
      counterexampleBlock: null,
      hardwareExecuted: false as const,
    },
  };
}
