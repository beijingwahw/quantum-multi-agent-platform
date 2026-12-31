import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  ChargeCovariantCanonicalKossakowskiRequest,
  certifyChargeCovariantCanonicalKossakowski,
} from './charge-covariant-canonical-kossakowski.js';
export type ChargeCovariantCanonicalKossakowskiReport = ReturnType<
  typeof certifyChargeCovariantCanonicalKossakowski
>;
type Matrix = GaussianRational[][];
/** Independently reconstruct the entire generator from its claimed
 * traceless Hamiltonian and Kossakowski basis coefficients. Verify the
 * exact dual basis, charge gap structure and instantaneous positivity.
 * This is not a claim that the full time history is CPTP. */
export function verifyChargeCovariantCanonicalKossakowski(
  input: ChargeCovariantCanonicalKossakowskiRequest,
  claimed: ChargeCovariantCanonicalKossakowskiReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.dimension,
    A = boundedComplexRational(r.maxIntegerBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d > 4 ||
    r.charges.length !== d ||
    r.charges.some((x) => !Number.isSafeInteger(x) || Math.abs(x) > 1000000) ||
    r.generatorImages.length !== d * d ||
    r.generatorImages.some((m) => m.length !== d || m.some((row) => row.length !== d))
  )
    throw new RangeError('Invalid finite charge generator replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    D = d * d - 1,
    zero = () => Array.from({ length: d }, () => Array.from({ length: d }, () => A.zero)),
    parse = (m: ChargeCovariantCanonicalKossakowskiRequest['generatorImages'][number]) => {
      if (m.length !== d || m.some((row) => row.length !== d))
        throw new RangeError('Invalid canonical matrix shape');
      return m.map((row) => row.map(A.pc));
    },
    nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    matEq = (a: Matrix, b: Matrix) => a.every((row, i) => row.every((x, j) => eq(x, b[i]![j]!))),
    add = (a: Matrix, b: Matrix) => a.map((row, i) => row.map((x, j) => A.cadd(x, b[i]![j]!))),
    scale = (a: Matrix, x: GaussianRational) => a.map((row) => row.map((y) => A.cmul(y, x))),
    mul = (a: Matrix, b: Matrix) =>
      a.map((row) =>
        Array.from({ length: d }, (_, j) =>
          row.reduce((s, x, k) => A.cadd(s, A.cmul(x, b[k]![j]!)), A.zero),
        ),
      ),
    dag = (a: Matrix) => a.map((row, i) => row.map((_, j) => A.conj(a[j]![i]!))),
    trace = (a: Matrix) => a.reduce((s, row, i) => A.cadd(s, row[i]!), A.zero);
  try {
    if (
      c.tracelessBasis.length !== D ||
      c.kossakowskiCoefficients.length !== D ||
      c.kossakowskiCoefficients.some((row) => row.length !== D)
    )
      return mismatch('Kossakowski basis dimensions differ');
    const H = parse(c.canonicalHamiltonian),
      L = r.generatorImages.map(parse),
      F = c.tracelessBasis.map((x) => parse(x.operator)),
      dual = c.tracelessBasis.map((x) => parse(x.dual)),
      C = c.kossakowskiCoefficients.map((row) => row.map(A.pc)),
      expected: Array<{ id: string; gap: number }> = [];
    for (let i = 0; i < d; i++)
      for (let j = 0; j < d; j++)
        if (i !== j) expected.push({ id: 'E' + i + ':' + j, gap: r.charges[i]! - r.charges[j]! });
    for (let i = 0; i < d - 1; i++) expected.push({ id: 'D' + i, gap: 0 });
    for (let i = 0; i < D; i++) {
      if (
        c.tracelessBasis[i]!.id !== expected[i]!.id ||
        c.tracelessBasis[i]!.gap !== expected[i]!.gap ||
        nz(trace(F[i]!)) ||
        nz(trace(dual[i]!))
      )
        return mismatch('basis identity, tracelessness or charge label differs');
      const id = expected[i]!.id;
      for (let a = 0; a < d; a++)
        for (let b = 0; b < d; b++) {
          if (nz(F[i]![a]![b]!) && r.charges[a]! - r.charges[b]! !== expected[i]!.gap)
            return mismatch('basis charge gap differs');
          let primal = A.zero,
            dualValue = A.zero;
          if (id.startsWith('E')) {
            const parts = id.slice(1).split(':').map(Number);
            if (a === parts[0] && b === parts[1]) {
              primal = A.one;
              dualValue = A.one;
            }
          } else if (a === b) {
            const k = Number(id.slice(1));
            primal = a === k ? A.one : a === d - 1 ? A.cscale(A.one, -1n) : A.zero;
            dualValue = { re: A.f(BigInt(a === k ? d - 1 : -1), BigInt(d)), im: A.f(0n) };
          }
          if (!eq(F[i]![a]![b]!, primal) || !eq(dual[i]![a]![b]!, dualValue))
            return mismatch('declared rational basis coordinates differ');
        }
      for (let j = 0; j < D; j++)
        if (!eq(trace(mul(dag(dual[i]!), F[j]!)), i === j ? A.one : A.zero))
          return mismatch('explicit dual basis biorthogonality differs');
    }
    if (
      !matEq(H, dag(H)) ||
      nz(trace(H)) ||
      C.some((row, i) => row.some((x, j) => !eq(x, A.conj(C[j]![i]!))))
    )
      return mismatch('canonical H or Kossakowski Hermiticity differs');
    // Canonical traceless splitting uniquely determined up to scalar;
    // check the full superoperator, not just its nonzero charge sectors.
    const pairs = [];
    for (let a = 0; a < D; a++)
      for (let b = 0; b < D; b++)
        if (nz(C[a]![b]!))
          pairs.push({
            F: F[a]!,
            adj: dag(F[b]!),
            product: mul(dag(F[b]!), F[a]!),
            coefficient: C[a]![b]!,
          });
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++) {
        const E = zero();
        E[j]![k] = A.one;
        let actual = scale(add(mul(H, E), scale(mul(E, H), A.cscale(A.one, -1n))), {
          re: A.f(0n),
          im: A.f(-1n),
        });
        for (const pair of pairs) {
          const term = add(
            mul(mul(pair.F, E), pair.adj),
            scale(add(mul(pair.product, E), mul(E, pair.product)), {
              re: A.f(-1n, 2n),
              im: A.f(0n),
            }),
          );
          actual = add(actual, scale(term, pair.coefficient));
        }
        if (!matEq(actual, L[j * d + k]!))
          return mismatch('canonical dissipator reconstruction disagrees with generator');
      }
    const hViolations = H.flatMap((row, i) =>
        row.flatMap((x, j) => (nz(x) && r.charges[i] !== r.charges[j] ? [[i, j]] : [])),
      ),
      cViolations = C.flatMap((row, i) =>
        row.flatMap((x, j) => (nz(x) && expected[i]!.gap !== expected[j]!.gap ? [[i, j]] : [])),
      ),
      full = [];
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++)
        for (let i = 0; i < d; i++)
          for (let a = 0; a < d; a++)
            if (
              nz(L[j * d + k]![i]![a]!) &&
              r.charges[j]! - r.charges[k]! !== r.charges[i]! - r.charges[a]!
            )
              full.push({ input: [j, k], output: [i, a] });
    // Independently quotient each positive pivot with conjugation and
    // exact rational division of real and imaginary parts.
    let M = C.map((row) => [...row]),
      positive = 0,
      psd = true;
    while (M.length) {
      const diag = M.map((row, i) => row[i]!.re);
      if (diag.some((x) => x.n < 0n)) {
        psd = false;
        break;
      }
      const k = diag.findIndex((x) => x.n > 0n);
      if (k < 0) {
        psd = M.every((row) => row.every((x) => !nz(x)));
        break;
      }
      const v = diag[k]!,
        inv = A.f(v.d, v.n),
        rest = Array.from({ length: M.length }, (_, i) => i).filter((i) => i !== k);
      positive++;
      M = rest.map((i) =>
        rest.map((j) => {
          const x = A.cmul(M[i]![k]!, A.conj(M[j]![k]!));
          return sub(M[i]![j]!, { re: A.mul(x.re, inv), im: A.mul(x.im, inv) });
        }),
      );
    }
    const covariant = full.length === 0;
    if (
      covariant !== (hViolations.length === 0 && cViolations.length === 0) ||
      !Object.is(p.status, 'certified-charge-covariant-canonical-Kossakowski') ||
      !Object.is(p.scope, 'finite-U1-charge-canonical-generator-Kossakowski') ||
      JSON.stringify([
        c.chargeCovarianceEstablished,
        c.hamiltonianChargeViolations,
        c.coefficientGapViolations,
        c.fullGeneratorChargeViolations,
        c.kossakowskiPositiveSemidefinite,
        c.positivePivotCountBeforeStop,
        c.fullPhysicalEvolutionEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([covariant, hViolations, cViolations, full, psd, positive, false, false])
    )
      return mismatch('canonical charge/positivity evidence differs');
    return {
      status: 'verified-charge-covariant-canonical-Kossakowski' as const,
      certificate: {
        chargeCovarianceEstablished: covariant,
        kossakowskiPositiveSemidefinite: psd,
        fullPhysicalEvolutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'charge-canonical-Kossakowski-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
