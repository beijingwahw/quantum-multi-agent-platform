import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import { verifyQuadraticHermitianDualContainment } from './quadratic-hermitian-dual-containment-replay.js';
import type { auditMatrixProductPaperGf49Realizations } from './matrix-product-paper-gf49-realization-audit.js';
export type MatrixProductPaperGf49AuditReport = ReturnType<
  typeof auditMatrixProductPaperGf49Realizations
>;
/** Independently verify the selected explicit generator's dimensions and
 * dual containment using the printed row counts and reconstructed
 * Vandermonde generator. The all-primitive scan is a separate producer
 * observation, not an independently proved universality here. */
export function verifyMatrixProductPaperGf49RealizationAudit(
  claimed: MatrixProductPaperGf49AuditReport,
) {
  const p = structuredClone(claimed),
    c = p.certificate;
  if (!c.request || Object.is(c.dualProof, null))
    return { status: 'paper-GF49-realization-unavailable' as const, certificate: null };
  const r = c.request,
    F = createQuadraticFiniteField(r.field),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    expected = {
      G6: { n: 21, k1: 16, k2: 12, table: [42, 12, 12] },
      G7: { n: 22, k1: 17, k2: 13, table: [42, 14, 11] },
      G8: { n: 22, k1: 17, k2: 12, table: [44, 16, 11] },
    }[c.example],
    { n, k1, k2 } = expected;
  if (
    JSON.stringify(r.field) !== JSON.stringify({ prime: 7, linear: 6, constant: 3 }) ||
    r.first.dimension !== k1 ||
    r.second.dimension !== k2 ||
    r.first.evaluationPoints.length !== n ||
    r.second.evaluationPoints.length !== n ||
    r.first.evaluationPoints.some((x, i) => F.conjugate(x) !== r.second.evaluationPoints[i])
  )
    return mismatch('selected field or explicit matrix shape mismatch');
  const make = (points: readonly number[], multipliers: readonly number[], k: number) => {
      const G = Array.from({ length: k }, () => Array<number>(n).fill(0));
      for (let j = 0; j < n; j++) {
        let v = multipliers[j]!;
        for (let i = 0; i < k; i++) {
          G[i]![j] = v;
          v = F.multiply(v, points[j]!);
        }
      }
      return G;
    },
    G = [
      ...make(r.first.evaluationPoints, r.first.multipliers, k1).map((row) =>
        r.definingMatrix[0]!.flatMap((a) => row.map((x) => F.multiply(a, x))),
      ),
      ...make(r.second.evaluationPoints, r.second.multipliers, k2).map((row) =>
        r.definingMatrix[1]!.flatMap((a) => row.map((x) => F.multiply(a, x))),
      ),
    ],
    dual = verifyQuadraticHermitianDualContainment({ field: r.field, generator: G }, c.dualProof);
  if (!dual.certificate?.hermitianDualContaining)
    return { status: 'paper-GF49-Hermitian-replay-withheld' as const, certificate: null };
  const length = 2 * n,
    dimension = 2 * (k1 + k2) - length,
    lower = Math.min(2 * (n - k1 + 1), n - k2 + 1);
  if (
    dual.certificate.quantumDimension !== dimension ||
    JSON.stringify([
      c.quantumAlphabet,
      c.quantumLength,
      c.quantumDimension,
      c.standardClassicalLowerBound,
      c.tableReported,
      c.tableLengthAndDimensionMatch,
      c.quantumDistanceEstablished,
    ]) !==
      JSON.stringify([
        7,
        length,
        dimension,
        lower,
        { length: expected.table[0], dimension: expected.table[1], distance: expected.table[2] },
        length === expected.table[0] && dimension === expected.table[1],
        false,
      ])
  )
    return mismatch('explicit generator dimension or printed table comparison differs');
  return {
    status: 'verified-published-GF49-selected-generator-dimension-audit' as const,
    certificate: {
      example: c.example,
      quantumLength: length,
      quantumDimension: dimension,
      tableLengthAndDimensionMatch: false as const,
      quantumDistanceEstablished: false as const,
      allPrimitiveRealizationsIndependentlyVerified: false as const,
    },
  };
}
