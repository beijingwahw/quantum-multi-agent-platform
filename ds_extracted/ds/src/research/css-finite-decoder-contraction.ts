import { createHash } from 'node:crypto';
export interface CssFiniteDecoderContractionRequest {
  readonly qubits: number;
  readonly checkRows: readonly string[];
  readonly stabilizerRows: readonly string[];
  readonly errorScale: number;
  readonly syndromeFaultScale: number;
  readonly theta: { readonly numerator: number; readonly denominator: number };
  readonly gamma: { readonly numerator: number; readonly denominator: number };
  readonly decoder: ReadonlyArray<{ readonly syndrome: string; readonly correction: string }>;
  readonly maxCensusStates: number;
  readonly maxPairWork: number;
}
const weight = (x: number) => {
  let w = 0;
  while (x) {
    x &= x - 1;
    w++;
  }
  return w;
};
const mask = (s: string) => Array.from(s).reduce((a, b, i) => a | (b === '1' ? 1 << i : 0), 0);
const bits = (x: number, n: number) =>
  Array.from({ length: n }, (_, i) => ((x & (1 << i)) !== 0 ? '1' : '0')).join('');
/** Finite CSS-sector diagnostic of Eq. (19), arXiv:2612.22323. Reduced
 * error weight here is modulo the stabilizer row space (different from
 * same-syndrome confinement). Exhaust all relevant error cosets and
 * bounded syndrome faults under the supplied deterministic decoder table. */
export function certifyCssFiniteDecoderContraction(input: CssFiniteDecoderContractionRequest) {
  const r = structuredClone(input),
    scope =
      'finite-CSS-sector-stabilizer-quotient-deterministic-decoder-contraction-not-single-shot-threshold' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    n = r.qubits,
    m = r.checkRows.length;
  const rowValid = (s: string, length: number) =>
    typeof s === 'string' && s.length === length && /^[01]+$/.test(s);
  if (
    !safe(n, 1, 18) ||
    !safe(m, 1, 18) ||
    r.stabilizerRows.length > 18 ||
    !safe(r.errorScale, 0, n) ||
    !safe(r.syndromeFaultScale, 0, m) ||
    !safe(r.maxCensusStates, 1, 262144) ||
    !safe(r.maxPairWork, 1, 2_000_000) ||
    !safe(r.theta.numerator, 0, 1_000_000) ||
    !safe(r.theta.denominator, 1, 1_000_000) ||
    r.theta.numerator >= r.theta.denominator ||
    !safe(r.gamma.numerator, 0, 1_000_000) ||
    !safe(r.gamma.denominator, 1, 1_000_000) ||
    r.checkRows.some((s) => !rowValid(s, n) || !s.includes('1')) ||
    r.stabilizerRows.some((s) => !rowValid(s, n) || !s.includes('1')) ||
    r.decoder.length > 2 ** m
  )
    throw new RangeError('Invalid bounded finite decoder contraction request');
  const H = r.checkRows.map(mask),
    S = r.stabilizerRows.map(mask);
  if (H.some((h) => S.some((s) => weight(h & s) % 2 !== 0)))
    throw new RangeError('Noncommuting CSS sector rows');
  if (2 ** n > r.maxCensusStates)
    return { status: 'quotient-census-budget-exhausted' as const, scope, certificate: null };
  const basis = Array<number>(n).fill(0);
  for (let v of S)
    for (let i = n - 1; i >= 0 && v !== 0; i--)
      if ((v & (1 << i)) !== 0) {
        if (basis[i] !== 0) v ^= basis[i]!;
        else {
          basis[i] = v;
          break;
        }
      }
  const canonical = (x: number) => {
    for (let i = n - 1; i >= 0; i--) if ((x & (1 << i)) !== 0 && basis[i] !== 0) x ^= basis[i]!;
    return x;
  };
  const quotient = new Map<number, { weight: number; representative: number }>();
  for (let e = 0; e < 2 ** n; e++) {
    const key = canonical(e),
      w = weight(e),
      old = quotient.get(key);
    if (!old || w < old.weight) quotient.set(key, { weight: w, representative: e });
  }
  const syndrome = (e: number) =>
      H.reduce((s, h, i) => s | (weight(h & e) % 2 !== 0 ? 1 << i : 0), 0),
    decoder = new Map<number, number>();
  for (const row of r.decoder) {
    if (
      !rowValid(row.syndrome, m) ||
      !rowValid(row.correction, n) ||
      decoder.has(mask(row.syndrome))
    )
      throw new RangeError('Invalid duplicate finite decoder row');
    decoder.set(mask(row.syndrome), mask(row.correction));
  }
  const faults = Array.from({ length: 2 ** m }, (_, i) => i).filter(
      (u) => weight(u) <= r.syndromeFaultScale,
    ),
    eligible = [...quotient.entries()].filter(([, e]) => e.weight <= r.errorScale);
  if (eligible.length * faults.length > r.maxPairWork)
    return { status: 'contraction-pair-budget-exhausted' as const, scope, certificate: null };
  const tn = BigInt(r.theta.numerator),
    td = BigInt(r.theta.denominator),
    gn = BigInt(r.gamma.numerator),
    gd = BigInt(r.gamma.denominator);
  let minGammaN = 0n,
    minGammaD = 1n,
    zeroFaultContraction = true,
    violations = 0;
  type Witness = {
    error: string;
    syndromeFault: string;
    correction: string;
    errorReducedWeight: number;
    faultWeight: number;
    residualReducedWeight: number;
  };
  let first: Witness | null = null,
    worst: Witness | null = null;
  for (const [, error] of eligible)
    for (const u of faults) {
      const measured = syndrome(error.representative) ^ u,
        correction = decoder.get(measured);
      if (correction === undefined)
        return {
          status: 'decoder-table-incomplete' as const,
          scope,
          certificate: null,
          missingSyndrome: bits(measured, m),
        };
      const residual = quotient.get(canonical(error.representative ^ correction))!.weight,
        w = weight(u),
        excess = BigInt(residual) * td - tn * BigInt(error.weight);
      const witness = {
        error: bits(error.representative, n),
        syndromeFault: bits(u, m),
        correction: bits(correction, n),
        errorReducedWeight: error.weight,
        faultWeight: w,
        residualReducedWeight: residual,
      };
      if (w === 0 && excess > 0n) zeroFaultContraction = false;
      if (w > 0 && excess > 0n && excess * minGammaD > minGammaN * td * BigInt(w)) {
        minGammaN = excess;
        minGammaD = td * BigInt(w);
        worst = witness;
      }
      if (excess * gd > gn * BigInt(w) * td) {
        violations++;
        first ??= witness;
      }
    }
  const gcd = (a: bigint, b: bigint) => {
      while (b !== 0n) {
        const t = a % b;
        a = b;
        b = t;
      }
      return a;
    },
    d = gcd(minGammaN, minGammaD);
  return {
    status:
      violations === 0
        ? ('certified-finite-contraction' as const)
        : ('contraction-violated' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            n,
            r.checkRows,
            r.stabilizerRows,
            r.decoder,
            r.errorScale,
            r.syndromeFaultScale,
            r.theta,
            r.gamma,
          ]),
        )
        .digest('hex'),
      quotientClasses: quotient.size,
      eligibleErrorCosets: eligible.length,
      syndromeFaults: faults.length,
      pairs: eligible.length * faults.length,
      zeroFaultContraction,
      finiteGammaPossible: zeroFaultContraction,
      violations,
      minGammaNumerator: (minGammaN / d).toString(),
      minGammaDenominator: (minGammaD / d).toString(),
      minimumGammaWitness: worst,
      firstViolation: first,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
