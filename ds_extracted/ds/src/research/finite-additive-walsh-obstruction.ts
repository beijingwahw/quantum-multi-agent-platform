import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
} from './bounded-complex-rational.js';
export interface FiniteAdditiveWalshObstructionRequest {
  readonly inputBits: number;
  /** Binary word index, least significant bit is x_0. */
  readonly targetResponses: ReadonlyArray<readonly GaussianRationalInput[]>;
  /** Degree 1 corresponds to independent additive preparation. Higher
   * degrees permit joint preparation features of at most that many bits. */
  readonly maximumPreparationDegree: number;
  readonly maxWords: number;
  readonly maxIntegerBits: number;
}
/** Exact orthogonal Walsh projection under uniform complete input words.
 * A fixed affine device cannot create a missing above-degree component;
 * Parseval gives the optimum MSE over all degree-bounded response tables.
 * This is a relaxed response-space optimum, not a physical implementation
 * certificate for a particular optical network or a quantum trace distance. */
export function certifyFiniteAdditiveWalshObstruction(
  input: FiniteAdditiveWalshObstructionRequest,
) {
  const r = structuredClone(input),
    n = r.inputBits,
    d = r.targetResponses[0]?.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-uniform-affine-preparation-Walsh-response-obstruction' as const;
  if (
    !safe(n, 1, 10) ||
    !safe(d, 1, 16) ||
    !safe(b, 1, 4096) ||
    !safe(r.maximumPreparationDegree, 0, n) ||
    !safe(r.maxWords, 1, 1024) ||
    r.targetResponses.length !== 2 ** n ||
    r.targetResponses.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid bounded Walsh obstruction request');
  const words = 2 ** n;
  if (words > r.maxWords)
    return { status: 'Walsh-obstruction-word-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    ser = (M: ReadonlyArray<readonly GaussianRational[]>) => M.map((row) => row.map(A.serialize)),
    degree = (x: number) => {
      let c = 0;
      while (x) {
        x &= x - 1;
        c++;
      }
      return c;
    };
  // Unnormalized transform H with H^2 = 2^n I.
  function transform(M: ReadonlyArray<readonly GaussianRational[]>) {
    const X = M.map((row) => [...row]);
    for (let bit = 1; bit < words; bit *= 2)
      for (let a = 0; a < words; a += 2 * bit)
        for (let k = 0; k < bit; k++) {
          const i = a + k,
            j = i + bit;
          for (let q = 0; q < d; q++) {
            const u = X[i]![q]!,
              v = X[j]![q]!;
            X[i]![q] = A.cadd(u, v);
            X[j]![q] = A.cadd(u, A.cscale(v, -1n));
          }
        }
    return X;
  }
  try {
    const target = r.targetResponses.map((row) => row.map(A.pc)),
      coeff = transform(target).map((row) => row.map((x) => A.cscale(x, 1n, BigInt(words)))),
      high = coeff.map((row, i) =>
        degree(i) > r.maximumPreparationDegree ? row : row.map(() => A.zero),
      ),
      low = coeff.map((row, i) =>
        degree(i) <= r.maximumPreparationDegree ? row : row.map(() => A.zero),
      ),
      energy = high.reduce((sum, row) => A.add(sum, A.normV(row)), A.f(0n)),
      projected = transform(low);
    let squared = A.f(0n);
    for (let i = 0; i < words; i++)
      for (let q = 0; q < d; q++)
        squared = A.add(squared, A.norm(A.cadd(target[i]![q]!, A.cscale(projected[i]![q]!, -1n))));
    if (
      JSON.stringify(serializeSignedRational(A.scale(squared, 1n, BigInt(words)))) !==
      JSON.stringify(serializeSignedRational(energy))
    )
      throw new Error('Walsh Parseval exact invariant');
    return {
      status: 'certified-finite-additive-Walsh-response-obstruction' as const,
      scope,
      certificate: {
        inputWords: words,
        responseDimension: d,
        maximumPreparationDegree: r.maximumPreparationDegree,
        targetWalshCoefficients: ser(coeff),
        bestDegreeBoundedResponse: ser(projected),
        missingMasks: high
          .map((row, i) => (row.some((x) => x.re.n !== 0n || x.im.n !== 0n) ? i : -1))
          .filter((i) => i >= 0),
        minimumUniformSquaredEuclideanError: serializeSignedRational(energy),
        exactTargetInDegreeBoundedResponseSpace: energy.n === 0n,
        fixedPhysicalDeviceRealizabilityEstablished: false as const,
        quantumTraceDistanceBoundEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Walsh-obstruction-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
