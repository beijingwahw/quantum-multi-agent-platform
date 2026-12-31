import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyExponentWeightedPrimeQuditErrorSpectrum,
  type ExponentWeightedPrimeQuditErrorSpectrumRequest,
} from './exponent-weighted-prime-qudit-error-spectrum.js';
import { verifyExponentWeightedPrimeQuditErrorSpectrum } from './exponent-weighted-prime-qudit-error-spectrum-replay.js';
export interface ExponentWeightedPrimeQuditThresholdRequest {
  readonly spectrum: ExponentWeightedPrimeQuditErrorSpectrumRequest;
  readonly maximumInputError: { readonly numerator: string; readonly denominator: string };
  readonly maxRationalBits: number;
  readonly maximumCoefficientWork: number;
}
const choose = (n: number, k: number) => {
  let q = 1n;
  for (let i = 0; i < k; i++) q = (q * BigInt(n - i)) / BigInt(i + 1);
  return q;
};
/** Exact sufficient uniform-input contraction interval certificate.
 * In odds x=epsilon/[(p-1)(1-epsilon)] compare
 * k(p-1)x A(x) -(1+(p-1)x)L(x), where A counts acceptance and
 * L counts all logical-output errors. Nonnegative Bernstein coefficients
 * and a strictly positive endpoint establish strict contraction on (0,x0]. */
export function certifyExponentWeightedPrimeQuditThreshold(
  input: ExponentWeightedPrimeQuditThresholdRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-finite-weighted-qudit-uniform-Z-contraction-interval' as const;
  if (
    !Number.isSafeInteger(r.maximumCoefficientWork) ||
    r.maximumCoefficientWork < 1 ||
    r.maximumCoefficientWork > 1000000
  )
    throw new RangeError('Invalid exact threshold polynomial budget');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    epsilon = a.pc({
      realNumerator: r.maximumInputError.numerator,
      imaginaryNumerator: 0,
      denominator: r.maximumInputError.denominator,
    }).re;
  if (epsilon.n <= 0n || epsilon.n >= epsilon.d)
    throw new RangeError('Input error interval endpoint must be strictly between zero and one');
  const proof = certifyExponentWeightedPrimeQuditErrorSpectrum(r.spectrum),
    replay = verifyExponentWeightedPrimeQuditErrorSpectrum(r.spectrum, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'weighted-threshold-spectrum-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    n = c.code.physicalInputs,
    k = c.code.logicalOutputs,
    p = c.code.prime,
    D = n + 1,
    work = ((D + 1) * (D + 2)) / 2;
  if (work > r.maximumCoefficientWork)
    return {
      status: 'weighted-threshold-coefficient-work-withheld' as const,
      scope,
      certificate: null,
    };
  try {
    const acceptance = c.spectrum.map((row) => BigInt(row.acceptedVectors)),
      logical = c.spectrum.map((row) =>
        row.perOutputLogicalErrorVectors.reduce((s, v) => s + BigInt(v), 0n),
      );
    if (acceptance[0] !== 1n || logical[0] !== 0n)
      throw new Error('Uniform zero-error acceptance invariant differs');
    const scale = BigInt(p - 1),
      coefficients = Array.from(
        { length: D + 1 },
        (_, j) =>
          BigInt(k) * scale * (acceptance[j - 1] ?? 0n) -
          (logical[j] ?? 0n) -
          scale * (logical[j - 1] ?? 0n),
      );
    const x = a.f(epsilon.n, scale * (epsilon.d - epsilon.n)),
      powers: SignedRational[] = [one];
    for (let i = 1; i <= D; i++) powers.push(a.mul(powers[i - 1]!, x));
    const bernstein = Array.from({ length: D + 1 }, (_, j) => {
      let s = zero;
      for (let i = 0; i <= j; i++)
        s = a.add(
          s,
          a.mul(a.mul(a.f(coefficients[i]!), powers[i]!), a.f(choose(j, i), choose(D, i))),
        );
      return s;
    });
    const evalPoly = (coeff: bigint[]) =>
      coeff.reduce((s, v, i) => a.add(s, a.mul(a.f(v), powers[i]!)), zero);
    const acceptOdds = evalPoly(acceptance),
      logicalOdds = evalPoly(logical),
      endpoint = evalPoly(coefficients);
    if (acceptOdds.n <= 0n) throw new Error('Exact odds acceptance must remain positive');
    let noErrorPower = one;
    const noError = a.sub(one, epsilon);
    for (let i = 0; i < n; i++) noErrorPower = a.mul(noErrorPower, noError);
    const endpointAcceptance = a.mul(acceptOdds, noErrorPower),
      endpointAverageError = a.mul(logicalOdds, a.f(acceptOdds.d, BigInt(k) * acceptOdds.n));
    if (a.sub(endpoint, bernstein[D]!).n !== 0n) throw new Error('Bernstein endpoint invariant');
    const strictContractionProved = bernstein.every((v) => v.n >= 0n) && endpoint.n > 0n;
    return {
      status: 'certified-weighted-qudit-contraction-interval-test' as const,
      scope,
      certificate: {
        spectrumProof: proof,
        independentSpectrumReplay: replay,
        maximumInputError: serializeSignedRational(epsilon),
        maximumOdds: serializeSignedRational(x),
        coefficientWork: work,
        contractionPolynomialCoefficients: coefficients.map(String),
        bernsteinCoefficients: bernstein.map(serializeSignedRational),
        strictContractionProved,
        endpointContractionViolated: endpoint.n < 0n,
        acceptanceAtMaximumInputError: serializeSignedRational(endpointAcceptance),
        conditionalAverageErrorAtMaximumInputError: serializeSignedRational(endpointAverageError),
        idealUniformZNoiseOnly: true as const,
        globalThresholdEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (error instanceof RangeError && error.message.includes('integer budget exceeded'))
      return {
        status: 'weighted-threshold-rational-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
