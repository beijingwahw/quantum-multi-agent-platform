import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type {
  FiniteAdditiveWalshObstructionRequest,
  certifyFiniteAdditiveWalshObstruction,
} from './finite-additive-walsh-obstruction.js';
export type FiniteAdditiveWalshObstructionReport = ReturnType<
  typeof certifyFiniteAdditiveWalshObstruction
>;
/** Independent recursive Fourier basis replay. Reconstruct every target
 * from the claimed complete spectrum, delete above-degree components,
 * reconstruct the projected table and recompute its exact squared residual. */
export function verifyFiniteAdditiveWalshObstruction(
  input: FiniteAdditiveWalshObstructionRequest,
  claimed: FiniteAdditiveWalshObstructionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.inputBits,
    d = r.targetResponses[0]?.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 10) ||
    !safe(d, 1, 16) ||
    !safe(b, 1, 4096) ||
    !safe(r.maximumPreparationDegree, 0, n) ||
    !safe(r.maxWords, 1, 1024) ||
    r.targetResponses.length !== 2 ** n ||
    r.targetResponses.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid bounded Walsh obstruction replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    words = 2 ** n,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    same = (a: GaussianRational, x: GaussianRational) =>
      a.re.n === x.re.n && a.re.d === x.re.d && a.im.n === x.im.n && a.im.d === x.im.d,
    degree = (k: number) => k.toString(2).split('1').length - 1;
  if (
    words > r.maxWords ||
    c.inputWords !== words ||
    c.responseDimension !== d ||
    c.maximumPreparationDegree !== r.maximumPreparationDegree ||
    c.targetWalshCoefficients.length !== words ||
    c.bestDegreeBoundedResponse.length !== words ||
    c.targetWalshCoefficients.some((row) => row.length !== d) ||
    c.bestDegreeBoundedResponse.some((row) => row.length !== d)
  )
    return mismatch('complete coefficient/response population differs');
  // Recursive evaluation at a binary sign assignment; shared subproblems
  // form an inverse butterfly with the high bit peeled off first.
  function synthesize(coords: readonly GaussianRational[]): GaussianRational[] {
    if (coords.length === 1) return [coords[0]!];
    const h = coords.length / 2,
      lo = synthesize(coords.slice(0, h)),
      hi = synthesize(coords.slice(h));
    return [
      ...lo.map((x, i) => A.cadd(x, hi[i]!)),
      ...lo.map((x, i) => A.cadd(x, A.cscale(hi[i]!, -1n))),
    ];
  }
  try {
    const coeff = c.targetWalshCoefficients.map((row) => row.map(A.pc)),
      target = r.targetResponses.map((row) => row.map(A.pc)),
      projected = c.bestDegreeBoundedResponse.map((row) => row.map(A.pc)),
      missing: number[] = [];
    let energy = A.f(0n),
      actual = A.f(0n);
    for (let q = 0; q < d; q++) {
      const all = coeff.map((row) => row[q]!),
        low = all.map((x, k) => (degree(k) <= r.maximumPreparationDegree ? x : A.zero)),
        y = synthesize(all),
        z = synthesize(low);
      for (let i = 0; i < words; i++) {
        if (!same(y[i]!, target[i]![q]!) || !same(z[i]!, projected[i]![q]!))
          return mismatch('inverse Walsh target or projection differs');
        actual = A.add(actual, A.norm(A.cadd(y[i]!, A.cscale(z[i]!, -1n))));
      }
    }
    for (const [k, row] of coeff.entries())
      if (degree(k) > r.maximumPreparationDegree) {
        const e = A.normV(row);
        energy = A.add(energy, e);
        if (e.n !== 0n) missing.push(k);
      }
    const exact = serializeSignedRational(energy);
    if (
      JSON.stringify(serializeSignedRational(A.scale(actual, 1n, BigInt(words)))) !==
        JSON.stringify(exact) ||
      JSON.stringify([
        c.missingMasks,
        c.minimumUniformSquaredEuclideanError,
        c.exactTargetInDegreeBoundedResponseSpace,
        c.fixedPhysicalDeviceRealizabilityEstablished,
        c.quantumTraceDistanceBoundEstablished,
      ]) !== JSON.stringify([missing, exact, energy.n === 0n, false, false])
    )
      return mismatch('Parseval lower bound or response-space scope differs');
    return {
      status: 'verified-finite-additive-Walsh-response-obstruction' as const,
      certificate: {
        missingMasks: missing,
        minimumUniformSquaredEuclideanError: exact,
        exactTargetInDegreeBoundedResponseSpace: energy.n === 0n,
        quantumTraceDistanceBoundEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Walsh-obstruction-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
