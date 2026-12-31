import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import { verifyQuadraticGrsMatrixProductEqualityWitness } from './quadratic-grs-matrix-product-equality-witness-replay.js';
import { verifyQuadraticHermitianDualContainment } from './quadratic-hermitian-dual-containment-replay.js';
import type { certifyMatrixProductPaperG4QuantumBracket } from './matrix-product-paper-g4-quantum-bracket.js';
import type { QuadraticGrsConstituent } from './quadratic-grs-matrix-product-equality-criterion.js';
export type MatrixProductPaperG4QuantumBracketReport = ReturnType<
  typeof certifyMatrixProductPaperG4QuantumBracket
>;
/** Independently reproduce Eq. (5.4) under the explicit primitive relation
 * u²=u+3 over F5. Cross-check all 625 products against a direct coefficient
 * formula, interpolate constituent generator coefficients, reconstruct the
 * 34-coordinate word and check a nonzero Hermitian pairing. This establishes
 * the actual bound for this realization, not a claim about other editions. */
export function verifyMatrixProductPaperG4QuantumBracket(
  claimed: MatrixProductPaperG4QuantumBracketReport,
) {
  const p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    r = c.request,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (JSON.stringify(r.field) !== JSON.stringify({ prime: 5, linear: 4, constant: 2 }))
    return mismatch('unexpected explicit GF(25) primitive polynomial');
  const mod = (x: number) => ((x % 5) + 5) % 5,
    add = (a: number, b: number) =>
      mod((a % 5) + (b % 5)) + 5 * mod(Math.floor(a / 5) + Math.floor(b / 5)),
    neg = (a: number) => mod(-(a % 5)) + 5 * mod(-Math.floor(a / 5)),
    mul = (a: number, b: number) => {
      const x = a % 5,
        y = Math.floor(a / 5),
        s = b % 5,
        t = Math.floor(b / 5);
      return mod(x * s + 3 * y * t) + 5 * mod(x * t + y * s + y * t);
    },
    pow = (a: number, e: number) => {
      let x = a,
        v = 1;
      while (e > 0) {
        if (e % 2 === 1) v = mul(v, x);
        x = mul(x, x);
        e = Math.floor(e / 2);
      }
      return v;
    },
    inv = (a: number) => {
      if (a === 0) throw new RangeError('Zero inverse');
      return pow(a, 23);
    },
    F = createQuadraticFiniteField(r.field);
  for (let a = 0; a < 25; a++)
    for (let b = 0; b < 25; b++)
      if (mul(a, b) !== F.multiply(a, b) || add(a, b) !== F.add(a, b))
        return mismatch('independent field multiplication/addition mismatch');
  const powers = Array.from({ length: 24 }, (_, i) => pow(5, i));
  if (new Set(powers).size !== 24) return mismatch('primitive element order mismatch');
  const points = [...powers.slice(0, 15), powers[17]!, powers[18]!],
    second = points.map((x) => pow(x, 5)),
    multipliers = [0, 20, 5, 2, 19, 5, 19, 15, 7, 13, 11, 4, 16, 22, 7, 14]
      .map((i) => powers[i]!)
      .concat(3),
    A = [
      [1, powers[2]!],
      [1, powers[10]!],
    ];
  if (
    JSON.stringify([r.first, r.second, r.definingMatrix]) !==
    JSON.stringify([
      { evaluationPoints: points, multipliers: Array<number>(17).fill(1), dimension: 12 },
      { evaluationPoints: second, multipliers, dimension: 8 },
      A,
    ])
  )
    return mismatch('independent Eq. (5.4) exponent reconstruction mismatch');
  const cl = verifyQuadraticGrsMatrixProductEqualityWitness(r, c.criterion),
    G = c.criterion.certificate.productGenerator;
  if (!cl.certificate)
    return { status: 'paper-G4-classical-witness-replay-withheld' as const, certificate: null };
  const dual = verifyQuadraticHermitianDualContainment(
    { field: r.field, generator: G },
    c.dualContainment,
  );
  if (!dual.certificate?.hermitianDualContaining || dual.certificate.quantumDimension === null)
    return { status: 'paper-G4-Hermitian-replay-withheld' as const, certificate: null };
  const w = c.criterion.certificate.equalityWitness;
  if (!w) return mismatch('missing weight-ten witness');
  function coefficients(g: QuadraticGrsConstituent, word: readonly number[]) {
    const k = g.dimension,
      points = g.evaluationPoints.slice(0, k),
      coeff = Array<number>(k).fill(0);
    for (let i = 0; i < k; i++) {
      let poly = [1],
        den = 1;
      for (let j = 0; j < k; j++)
        if (i !== j) {
          const root = points[j]!,
            next = Array<number>(poly.length + 1).fill(0);
          for (const [t, a] of poly.entries()) {
            next[t] = add(next[t]!, mul(a, neg(root)));
            next[t + 1] = add(next[t + 1]!, a);
          }
          poly = next;
          den = mul(den, add(points[i]!, neg(root)));
        }
      const scale = mul(mul(word[i]!, inv(g.multipliers[i]!)), inv(den));
      for (let j = 0; j < k; j++) coeff[j] = add(coeff[j]!, mul(poly[j]!, scale));
    }
    return coeff;
  }
  const firstCoeff = coefficients(r.first, w.first),
    secondCoeff = coefficients(r.second, w.second),
    coef = [...firstCoeff, ...secondCoeff],
    directGenerator = [
      ...Array.from({ length: 12 }, (_, i) =>
        A[0]!.flatMap((a) => points.map((x) => mul(a, pow(x, i)))),
      ),
      ...Array.from({ length: 8 }, (_, i) =>
        A[1]!.flatMap((a) => second.map((x, j) => mul(a, mul(pow(x, i), multipliers[j]!)))),
      ),
    ],
    directWord = Array.from({ length: 34 }, (_, j) =>
      coef.reduce((z, v, i) => add(z, mul(v, directGenerator[i]![j]!)), 0),
    ),
    pairings = directGenerator.map((row) =>
      row.reduce((s, v, j) => add(s, mul(directWord[j]!, pow(v, 5))), 0),
    ),
    nondualIndex = pairings.findIndex((v) => v !== 0),
    distance = directWord.filter((v) => v !== 0).length;
  if (
    JSON.stringify(directGenerator) !== JSON.stringify(G) ||
    JSON.stringify(directWord) !== JSON.stringify(w.product) ||
    distance !== cl.certificate.exactClassicalDistance ||
    nondualIndex < 0 ||
    JSON.stringify(c.logicalWitness) !== JSON.stringify(directWord) ||
    c.quantumDistanceLowerBound !== distance ||
    c.quantumDistanceUpperBound !== distance ||
    c.exactQuantumDistance !== distance ||
    c.quantumDimension !== dual.certificate.quantumDimension
  )
    return mismatch('direct generator combination or nondual witness disagrees');
  return {
    status: 'verified-published-G4-explicit-quantum-distance' as const,
    certificate: {
      field: r.field,
      quantumAlphabet: 5,
      length: 34,
      quantumDimension: dual.certificate.quantumDimension,
      exactQuantumDistance: distance,
      pureToQuantumDistance: true as const,
      generatorCoefficients: coef,
      logicalWitness: directWord,
      supportIndices: directWord.map((x, i) => (x === 0 ? -1 : i)).filter((x) => x >= 0),
      nonzeroHermitianPairing: {
        generatorRow: nondualIndex,
        fieldElement: pairings[nondualIndex]!,
      },
      fieldOperationPairsCrosschecked: 625,
      claimedTableDistanceReproduced: distance === 12,
    },
  };
}
