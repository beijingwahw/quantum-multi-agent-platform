import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExponentWeightedPrimeQuditErrorSpectrum } from './exponent-weighted-prime-qudit-error-spectrum-replay.js';
import type {
  ExponentWeightedPrimeQuditThresholdRequest,
  certifyExponentWeightedPrimeQuditThreshold,
} from './exponent-weighted-prime-qudit-threshold-bracket.js';
export type ExponentWeightedPrimeQuditThresholdReport = ReturnType<
  typeof certifyExponentWeightedPrimeQuditThreshold
>;
/** Independently compute transformed coefficients of
 * (1+y)^D F(x0*y/(1+y)), divide by binomial(D,j), and evaluate original
 * endpoint directly in epsilon-space from complete weight counts. */
export function verifyExponentWeightedPrimeQuditThreshold(
  input: ExponentWeightedPrimeQuditThresholdRequest,
  claimed: ExponentWeightedPrimeQuditThresholdReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    if (
      !Number.isSafeInteger(r.maximumCoefficientWork) ||
      r.maximumCoefficientWork < 1 ||
      r.maximumCoefficientWork > 1000000
    )
      return mismatch('Invalid original threshold coefficient work cap');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      epsilon = a.pc({
        realNumerator: r.maximumInputError.numerator,
        imaginaryNumerator: 0,
        denominator: r.maximumInputError.denominator,
      }).re;
    if (epsilon.n <= 0n || epsilon.n >= epsilon.d)
      return mismatch('Invalid original interval endpoint');
    const v = verifyExponentWeightedPrimeQuditErrorSpectrum(r.spectrum, c.spectrumProof),
      spec = c.spectrumProof.certificate;
    if (
      !v.certificate ||
      Object.is(spec, null) ||
      JSON.stringify(v) !== JSON.stringify(c.independentSpectrumReplay)
    )
      return mismatch('Original complete weighted spectrum withheld');
    const n = spec.code.physicalInputs,
      k = spec.code.logicalOutputs,
      prime = spec.code.prime,
      D = n + 1,
      work = ((D + 1) * (D + 2)) / 2;
    if (work > r.maximumCoefficientWork)
      return mismatch('Original threshold coefficient population exceeds cap');
    const scale = BigInt(prime - 1),
      accept = spec.spectrum.map((row) => BigInt(row.acceptedVectors)),
      logical = spec.spectrum.map((row) =>
        row.perOutputLogicalErrorVectors.reduce((s, x) => s + BigInt(x), 0n),
      );
    if (accept[0] !== 1n || logical[0] !== 0n)
      return mismatch('Original zero-error acceptance invariant differs');
    const coefficients = Array<bigint>(D + 1).fill(0n);
    for (let i = 0; i <= n; i++) {
      coefficients[i] = coefficients[i]! - logical[i]!;
      coefficients[i + 1] = coefficients[i + 1]! + scale * (BigInt(k) * accept[i]! - logical[i]!);
    }
    const odds = a.f(epsilon.n, scale * (epsilon.d - epsilon.n));
    const binom: bigint[][] = [[1n]];
    for (let i = 1; i <= D; i++)
      binom.push(
        Array.from(
          { length: i + 1 },
          (_, j) => (binom[i - 1]![j - 1] ?? 0n) + (binom[i - 1]![j] ?? 0n),
        ),
      );
    const transformed = Array<SignedRational>(D + 1).fill(zero);
    let power = one;
    for (let i = 0; i <= D; i++) {
      const source = a.mul(a.f(coefficients[i]!), power);
      for (let j = i; j <= D; j++)
        transformed[j] = a.add(transformed[j]!, a.mul(source, a.f(binom[D - i]![j - i]!)));
      if (i < D) power = a.mul(power, odds);
    }
    const bernstein = transformed.map((x, j) => a.mul(x, a.f(1n, binom[D]![j])));
    const noError = a.sub(one, epsilon),
      nonzeroError = a.f(epsilon.n, epsilon.d * scale),
      noErrorPowers = [one],
      nonzeroPowers = [one];
    for (let i = 1; i <= n; i++) {
      noErrorPowers.push(a.mul(noErrorPowers[i - 1]!, noError));
      nonzeroPowers.push(a.mul(nonzeroPowers[i - 1]!, nonzeroError));
    }
    let acceptance = zero,
      errorMass = zero;
    for (let w = 0; w <= n; w++) {
      const x = a.mul(noErrorPowers[n - w]!, nonzeroPowers[w]!);
      acceptance = a.add(acceptance, a.mul(a.f(accept[w]!), x));
      errorMass = a.add(errorMass, a.mul(a.f(logical[w]!), x));
    }
    if (acceptance.n <= 0n) return mismatch('Exact endpoint acceptance must be positive');
    const average = a.mul(errorMass, a.f(acceptance.d, BigInt(k) * acceptance.n));
    const endpointBelow = a.sub(average, epsilon).n < 0n,
      endpointAbove = a.sub(average, epsilon).n > 0n,
      endpoint = bernstein[D]!;
    if (endpointBelow !== endpoint.n > 0n || endpointAbove !== endpoint.n < 0n)
      return mismatch('Independent epsilon endpoint and polynomial sign differ');
    const expected = [
      serializeSignedRational(epsilon),
      serializeSignedRational(odds),
      work,
      coefficients.map(String),
      bernstein.map(serializeSignedRational),
      bernstein.every((x) => x.n >= 0n) && endpointBelow,
      endpointAbove,
      serializeSignedRational(acceptance),
      serializeSignedRational(average),
      true,
      false,
      false,
    ];
    if (
      !Object.is(p.status, 'certified-weighted-qudit-contraction-interval-test') ||
      !Object.is(p.scope, 'exact-finite-weighted-qudit-uniform-Z-contraction-interval') ||
      JSON.stringify([
        c.maximumInputError,
        c.maximumOdds,
        c.coefficientWork,
        c.contractionPolynomialCoefficients,
        c.bernsteinCoefficients,
        c.strictContractionProved,
        c.endpointContractionViolated,
        c.acceptanceAtMaximumInputError,
        c.conditionalAverageErrorAtMaximumInputError,
        c.idealUniformZNoiseOnly,
        c.globalThresholdEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify(expected)
    )
      return mismatch('Independent transformed Bernstein or endpoint evidence differs');
    return {
      status: 'verified-weighted-qudit-contraction-interval-test' as const,
      certificate: {
        strictContractionProved: c.strictContractionProved,
        endpointContractionViolated: c.endpointContractionViolated,
        maximumInputError: c.maximumInputError,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
