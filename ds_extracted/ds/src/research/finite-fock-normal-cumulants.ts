import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
  serializeSignedRational,
} from './bounded-complex-rational.js';
export interface FiniteFockNormalCumulantsRequest {
  /** Each vector gives polynomial coefficients in the unnormalized basis
   * (a†)^n|0>, with exact norm sum n!|c_n|². Components are normalized
   * internally, then mixed with positive normalized rational weights. */
  readonly components: ReadonlyArray<{
    readonly weight: { readonly numerator: number | string; readonly denominator: number | string };
    readonly coefficients: readonly GaussianRationalInput[];
  }>;
  readonly maximumPhotonCutoff: number;
  readonly maximumOrder: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
const factorial = (n: number) => {
  let f = 1n;
  for (let k = 2; k <= n; k++) f *= BigInt(k);
  return f;
};
/** Exact finite Fock normally-ordered moments and log-generating-function
 * cumulants; rational polynomial Fock basis avoids square-root rounding. */
export function certifyFiniteFockNormalCumulants(input: FiniteFockNormalCumulantsRequest) {
  const r = structuredClone(input),
    scope = 'finite-rational-polynomial-Fock-normal-ordered-moments-and-cumulants' as const;
  const safe = (x: number, min: number, max: number) =>
    Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.components.length, 1, 32) ||
    !safe(r.maximumPhotonCutoff, 0, 16) ||
    !safe(r.maximumOrder, 1, 6) ||
    !safe(r.maxWork, 1, 10000000) ||
    r.components.some(
      (x) => x.coefficients.length < 1 || x.coefficients.length > r.maximumPhotonCutoff + 1,
    )
  )
    throw new RangeError('Invalid finite Fock cumulant model');
  const R = r.maximumOrder,
    K = ((R + 1) * (R + 2)) / 2,
    requiredWork =
      K * r.components.reduce((s, x) => s + x.coefficients.length * 3, 0) + R * K * K + K * 4;
  if (requiredWork > r.maxWork)
    return {
      status: 'finite-Fock-cumulant-work-withheld' as const,
      scope,
      requiredWork,
      certificate: null,
    };
  const a = boundedComplexRational(r.maxRationalBits);
  const components = r.components.map((x) => {
    const weight = a.pc({
        realNumerator: x.weight.numerator,
        imaginaryNumerator: 0,
        denominator: x.weight.denominator,
      }).re,
      coefficients = x.coefficients.map(a.pc);
    let norm = a.f(0n),
      support = 0;
    for (const [i, v] of coefficients.entries()) {
      const z = a.norm(v);
      norm = a.add(norm, a.scale(z, factorial(i)));
      if (z.n > 0n) support = i;
    }
    if (weight.n <= 0n || norm.n <= 0n)
      throw new RangeError('Finite Fock mixture weights and component norms must be positive');
    return { weight, coefficients, norm, support };
  });
  if (
    a.sub(
      components.reduce((s, x) => a.add(s, x.weight), a.f(0n)),
      a.f(1n),
    ).n !== 0n
  )
    throw new RangeError('Finite Fock mixture weights must sum to one');
  const keys = Array.from({ length: R + 1 }, (_, degree) =>
      Array.from({ length: degree + 1 }, (_, p) => [p, degree - p] as const),
    ).flat(),
    key = (p: number, q: number) => p + ':' + q;
  const moments = new Map<string, GaussianRational>();
  for (const [p, q] of keys) {
    let value = a.zero;
    for (const state of components) {
      let local = a.zero;
      for (let n = q; n < state.coefficients.length; n++) {
        const k = n - q + p;
        if (k >= state.coefficients.length) continue;
        const factor = (factorial(n) / factorial(n - q)) * factorial(k);
        local = a.cadd(
          local,
          a.cscale(a.cmul(a.conj(state.coefficients[k]!), state.coefficients[n]!), factor),
        );
      }
      value = a.cadd(
        value,
        a.cscale(local, state.weight.n * state.norm.d, state.weight.d * state.norm.n),
      );
    }
    moments.set(key(p, q), value);
  }
  const normalized = new Map(
    keys
      .filter(([p, q]) => p + q > 0)
      .map(([p, q]) => [
        key(p, q),
        a.cscale(moments.get(key(p, q))!, 1n, factorial(p) * factorial(q)),
      ]),
  );
  const log = new Map(keys.map(([p, q]) => [key(p, q), a.zero]));
  let power = normalized;
  for (let k = 1; k <= R; k++) {
    for (const [id, v] of power)
      log.set(id, a.cadd(log.get(id)!, a.cscale(v, k % 2 === 1 ? 1n : -1n, BigInt(k))));
    if (k === R) break;
    const next = new Map<string, GaussianRational>();
    for (const [p, q] of keys) {
      if (p + q < k + 1) continue;
      let v = a.zero;
      for (const [i, j] of keys) {
        if (i + j === 0 || i > p || j > q) continue;
        const x = power.get(key(p - i, q - j)),
          y = normalized.get(key(i, j));
        if (x && y) v = a.cadd(v, a.cmul(x, y));
      }
      next.set(key(p, q), v);
    }
    power = next;
  }
  const table = keys.map(([p, q]) => ({
    creationOrder: p,
    annihilationOrder: q,
    moment: a.serialize(moments.get(key(p, q))!),
    cumulant: a.serialize(a.cscale(log.get(key(p, q))!, factorial(p) * factorial(q))),
  }));
  return {
    status: 'certified-finite-Fock-normal-cumulants' as const,
    scope,
    requiredWork,
    certificate: {
      verifiedPhotonSupport: Math.max(...components.map((x) => x.support)),
      componentNorms: components.map((x) => serializeSignedRational(x.norm)),
      table,
      hardwareExecuted: false as const,
    },
  };
}
