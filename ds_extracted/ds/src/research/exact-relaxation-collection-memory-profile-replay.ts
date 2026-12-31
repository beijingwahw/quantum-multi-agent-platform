import { createHash } from 'node:crypto';
import type {
  ExactRelaxationCollectionMemoryRequest,
  evaluateExactRelaxationCollectionMemoryProfile,
} from './exact-relaxation-collection-memory-profile.js';
type Result = ReturnType<typeof evaluateExactRelaxationCollectionMemoryProfile>;
const P = 65521;
const mod = (x: number) => ((x % P) + P) % P;
function inv(a: number) {
  let x = 1,
    e = P - 2;
  while (e) {
    if (e & 1) x = mod(x * a);
    a = mod(a * a);
    e >>= 1;
  }
  return x;
}
/** Independent modular elimination of actual scaled integer Kraus words.
 * The exact upper bound is the number of available first-column and
 * prefix/suffix support directions; modular rank is an exact lower bound. */
export function verifyExactRelaxationCollectionMemoryProfile(
  input: ExactRelaxationCollectionMemoryRequest,
  p: Result,
) {
  const r = structuredClone(input),
    c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
      D = r.inaccessibleDimension,
      d = r.portDimension,
      h = D - 1;
    if (
      !Object.is(p.status, 'certified-exact-relaxation-collection-memory-profile') ||
      !Object.is(
        p.scope,
        'finite-exact-rational-cyclic-relaxation-coherent-collection-memory-peak-Kraus-rank',
      ) ||
      !valid(D, 2, 1024) ||
      !valid(d, 2, 1024) ||
      !valid(r.resets, 1, 4096) ||
      !valid(r.maximumProfileRows, 1, 4096) ||
      r.resets > r.maximumProfileRows ||
      c.rows.length !== r.resets ||
      c.fixedRationalChannelParameter.numerator !== 1 ||
      c.fixedRationalChannelParameter.denominator !== 3 ||
      !Object.is(c.pureRelaxationPopulationBoundEstablished, true) ||
      !Object.is(c.hardwareOrRecoveryImplementationEstablished, false)
    )
      return fail('scope or bound mismatch');
    // Exact structural rank upper bound and modular rank lower bound for
    // each residue column family from actual left-multiplied T^a u.
    // The scalar weights are nonzero in F_P since only 2 and 3 divide them.
    const vectors: number[][] = [Array.from({ length: D }, (_, i) => (i === 0 || i === 1 ? 1 : 0))];
    for (let a = 1; a < D; a++) {
      const prev = vectors[a - 1]!,
        next = Array<number>(D).fill(0);
      next[0] = mod(3 * prev[0]!);
      for (let j = 1; j < D; j++) next[j === D - 1 ? 1 : j + 1] = mod((j === 1 ? 1 : 3) * prev[j]!);
      vectors.push(next);
    }
    // Full modular elimination costs cubic D, with explicit finite verifier cap.
    const workEstimate = D * D * D;
    if (workEstimate > 20000000)
      return {
        status: 'collection-memory-independent-rank-work-withheld' as const,
        certificate: null,
      };
    const echelon: Array<{ pivot: number; row: number[] }> = [],
      prefixRanks: number[] = [];
    for (const v of vectors) {
      const row = v.slice();
      for (const e of echelon) {
        const f = row[e.pivot]!;
        if (f) for (let j = 0; j < D; j++) row[j] = mod(row[j]! - f * e.row[j]!);
      }
      const pivot = row.findIndex((x) => x !== 0);
      if (pivot >= 0) {
        const scale = inv(row[pivot]!);
        for (let j = 0; j < D; j++) row[j] = mod(row[j]! * scale);
        echelon.push({ pivot, row });
      }
      prefixRanks.push(echelon.length);
    }
    if (prefixRanks.some((rank, i) => rank !== i + 1))
      return fail('modular column basis not independent');
    const cells = (m: number, b: number) => {
      let n = 0;
      for (let k = 1; k < m; k *= b) n++;
      return n;
    };
    let peak = 0;
    const saturation = d * (D * (D - 1) + 1);
    for (let ell = 0; ell < r.resets; ell++) {
      // c in [0,h-1] indexes an actual, distinct excited row of T^c.
      // Every word with Q must have that row and a prefix a <= ell-1-c.
      let rank = 1;
      for (let j = 0; j < h && j < ell; j++) rank += prefixRanks[Math.min(D - 1, ell - 1 - j)]!;
      const row = c.rows[ell]!,
        m = d * rank,
        q = Math.floor(ell / h);
      if (
        row.reset !== ell + 1 ||
        row.krausWordLength !== ell ||
        row.reducedKrausRank !== rank ||
        row.fullResetKrausRank !== m ||
        row.minimumCells !== cells(m, d) ||
        row.nonvacuumPopulationContractionNumerator !== String(5n ** BigInt(q)) ||
        row.nonvacuumPopulationContractionDenominator !== String(9n ** BigInt(q))
      )
        return fail('rank profile or contraction defect');
      peak = Math.max(peak, m);
    }
    if (
      c.maximumCoherentMemoryDimension !== peak ||
      c.minimumIdenticalPortCells !== cells(peak, d) ||
      c.minimumQubitCells !== cells(peak, 2) ||
      c.theoreticalSaturationDimension !== saturation ||
      c.saturationReached !== (peak === saturation) ||
      c.saturationByReset !== 2 * D - 1
    )
      return fail('peak constraint mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-relaxation-collection-memory-profile' as const,
      certificate: {
        artifactDigest,
        modularPrime: P,
        independentColumnBasisRank: D,
        verifiedResets: r.resets,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid memory proof');
  }
}
