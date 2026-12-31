import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyFiniteFrohlichPolaronLlpOperatorRank } from './finite-frohlich-polaron-llp-operator-rank-replay.js';
import type {
  FiniteFrohlichPolaronLlpExactCompressionRequest,
  compileFiniteFrohlichPolaronLlpExactCompression,
} from './finite-frohlich-polaron-llp-exact-compression.js';
export type FiniteFrohlichPolaronLlpExactCompressionReport = ReturnType<
  typeof compileFiniteFrohlichPolaronLlpExactCompression
>;
/** Validate local factor structure and contract the materialized compressed
 * tensor train in reverse virtual order for every finite physical matrix
 * coordinate. Compare its digest to the independently audited original. */
export function verifyFiniteFrohlichPolaronLlpExactCompression(
  input: FiniteFrohlichPolaronLlpExactCompressionRequest,
  claimed: FiniteFrohlichPolaronLlpExactCompressionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.rankRequest.denseRequest.mpoRequest,
    A = boundedComplexRational(m.maxIntegerBits);
  if (
    [r.maximumDenseScalarSlots, r.maximumSparseEntries].some(
      (x) => !Number.isSafeInteger(x) || x < 1 || x > 1000000,
    )
  )
    throw new RangeError('Invalid finite exact compression replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyFiniteFrohlichPolaronLlpOperatorRank(r.rankRequest, r.rankProof),
    audit = r.rankRequest.denseProof.certificate;
  if (!v.certificate || !audit) return mismatch('operator rank and dense proof withheld');
  const sizes = m.localOccupationCutoffs.map((x) => x + 1),
    rank = [1, ...v.certificate.cuts.map((x) => Math.max(1, x.exactOperatorSchmidtRank)), 1];
  let dense = 0,
    sparse = 0,
    size = 1;
  if (c.factors.length !== sizes.length || JSON.stringify(c.ranks) !== JSON.stringify(rank))
    return mismatch('rank profile differs');
  try {
    const sites = [];
    for (const [i, site] of c.factors.entries()) {
      const n = sizes[i]!,
        left = rank[i]!,
        right = rank[i + 1]!,
        seen = new Set<string>(),
        entries = [];
      if (
        site.site !== i ||
        site.localOccupationCutoff !== n - 1 ||
        site.leftBondDimension !== left ||
        site.rightBondDimension !== right
      )
        return mismatch('local factor dimensions differ');
      dense += left * right * n * n;
      size *= n;
      for (const e of site.entries) {
        if (
          !Number.isInteger(e.from) ||
          e.from < 0 ||
          e.from >= left ||
          !Number.isInteger(e.to) ||
          e.to < 0 ||
          e.to >= right ||
          !Number.isInteger(e.inputOccupation) ||
          e.inputOccupation < 0 ||
          e.inputOccupation >= n ||
          !Number.isInteger(e.outputOccupation) ||
          e.outputOccupation < 0 ||
          e.outputOccupation >= n
        )
          return mismatch('local factor coordinate outside dimension');
        const key = JSON.stringify([e.from, e.to, e.inputOccupation, e.outputOccupation]),
          value = A.pc(e.coefficient);
        if (seen.has(key) || (!value.re.n && !value.im.n))
          return mismatch('duplicate or zero sparse entry');
        seen.add(key);
        entries.push({ ...e, value });
        sparse++;
      }
      sites.push(entries);
    }
    if (
      dense > r.maximumDenseScalarSlots ||
      sparse > r.maximumSparseEntries ||
      dense !== c.denseOperatorScalarSlots ||
      sparse !== c.totalNonzeroLocalEntries ||
      size !== audit.fockBasisDimension
    )
      return mismatch('materialized factor resource census differs');
    if (
      !Object.is(p.status, 'compiled-finite-Frohlich-LLP-exact-compression') ||
      !Object.is(p.scope, 'finite-Frohlich-LLP-exact-operator-compression') ||
      JSON.stringify([
        c.independentRankReplay,
        c.basis,
        c.stateApproximationPerformed,
        c.hardwareExecuted,
      ]) !== JSON.stringify([v, 'unnormalized-boson-Fock-factorial-metric', false, false])
    )
      return mismatch('rank proof or operator scope differs');
    const strides: number[] = [];
    let s = 1;
    for (const n of sizes) {
      strides.push(s);
      s *= n;
    }
    const hash = createHash('sha256');
    for (let x = 0; x < size; x++)
      for (let y = 0; y < size; y++) {
        let vec = [A.one];
        for (let i = sites.length - 1; i >= 0; i--) {
          const a = Math.floor(x / strides[i]!) % sizes[i]!,
            b = Math.floor(y / strides[i]!) % sizes[i]!,
            next = Array.from({ length: rank[i]! }, () => A.zero);
          for (const e of sites[i]!)
            if (e.inputOccupation === a && e.outputOccupation === b)
              next[e.from] = A.cadd(next[e.from]!, A.cmul(e.value, vec[e.to]!));
          vec = next;
        }
        hash.update(JSON.stringify([x, y, A.serialize(vec[0]!)]) + '\n');
      }
    const digest = hash.digest('hex');
    if (digest !== audit.orderedMatrixElementDigest)
      return mismatch('compressed contraction differs from audited original operator');
    return {
      status: 'verified-finite-Frohlich-LLP-exact-compression' as const,
      certificate: {
        ranks: rank,
        denseOperatorScalarSlots: dense,
        totalNonzeroLocalEntries: sparse,
        orderedMatrixElementDigest: digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-exact-compression-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
