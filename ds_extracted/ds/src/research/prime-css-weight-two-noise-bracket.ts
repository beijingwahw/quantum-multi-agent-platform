import {
  certifyPrimeCssWeightTwoDecoder,
  type PrimeCssWeightTwoDecoderRequest,
} from './prime-css-weight-two-decoder.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface PrimeCssWeightTwoNoiseBracketRequest extends PrimeCssWeightTwoDecoderRequest {
  readonly physicalErrorRate: { readonly numerator: string; readonly denominator: string };
  readonly maxRationalBits: number;
}
/** Exact finite homogeneous independent depolarizing bracket for the same
 * preserved-single/expanded-weight-two decoder: known weight-two failures
 * contribute the lower bound; every weight >=3 may fail for the upper. */
export function certifyPrimeCssWeightTwoNoiseBracket(input: PrimeCssWeightTwoNoiseBracketRequest) {
  const r = structuredClone(input),
    census = certifyPrimeCssWeightTwoDecoder(r);
  const scope =
    'exact-declared-homogeneous-site-depolarizing-weight-two-remainder-bracket-not-circuit-noise' as const;
  if (census.certificate === null)
    return { status: 'weight-two-census-withheld' as const, scope, certificate: null };
  const bits = r.maxRationalBits;
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 16384)
    throw new RangeError('Invalid bounded weight-two noise rational budget');
  const e = parseExactProbabilityFraction(
      r.physicalErrorRate.numerator,
      r.physicalErrorRate.denominator,
      bits,
    ),
    n = r.code.physicalQudits,
    types = r.code.prime * r.code.prime - 1;
  if (n < 2) throw new RangeError('Weight-two noise bracket requires at least two physical sites');
  const one = exactProbability(1n, 1n, bits);
  try {
    const q = exactProbability(e.q - e.p, e.q, bits);
    const mul = (a: ExactProbability, b: ExactProbability) =>
      exactProbability(a.p * b.p, a.q * b.q, bits);
    const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
    const pow = (a: ExactProbability, k: number) => {
      let v = one;
      for (let i = 0; i < k; i++) v = mul(v, a);
      return v;
    };
    const w0 = pow(q, n);
    // Use the full combined numerator to avoid treating n*e as a probability.
    const exactlyOne = exactProbability(
      BigInt(n) * e.p * q.p ** BigInt(n - 1),
      e.q * q.q ** BigInt(n - 1),
      bits,
    );
    const exactlyTwo = exactProbability(
      BigInt((n * (n - 1)) / 2) * e.p * e.p * q.p ** BigInt(n - 2),
      e.q * e.q * q.q ** BigInt(n - 2),
      bits,
    );
    const known = add(add(w0, exactlyOne), exactlyTwo);
    const remainder = exactProbability(known.q - known.p, known.q, bits);
    const lower = exactProbability(
      BigInt(census.certificate.uncorrectedWeightTwo) * e.p * e.p * q.p ** BigInt(n - 2),
      BigInt(types * types) * e.q * e.q * q.q ** BigInt(n - 2),
      bits,
    );
    const upper = add(lower, remainder);
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        codeDigest: census.certificate.codeDigest,
        decoderDigest: census.certificate.decoderDigest,
        physicalErrorRate: serializeExactProbability(e),
        exactlyTwoWeightMass: serializeExactProbability(exactlyTwo),
        higherWeightMass: serializeExactProbability(remainder),
        failureLower: serializeExactProbability(lower),
        failureUpper: serializeExactProbability(upper),
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (error) {
    if (error instanceof RangeError && error.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw error;
  }
}
