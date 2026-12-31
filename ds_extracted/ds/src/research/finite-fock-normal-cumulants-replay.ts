import {
  boundedComplexRational,
  type GaussianRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import type {
  FiniteFockNormalCumulantsRequest,
  certifyFiniteFockNormalCumulants,
} from './finite-fock-normal-cumulants.js';
export type FiniteFockNormalCumulantsReport = ReturnType<typeof certifyFiniteFockNormalCumulants>;
/** Independent ladder-action moment calculation and derivative recurrence
 * from ∂M=M∂K, rather than the producer's formal logarithm series. */
export function verifyFiniteFockNormalCumulants(
  input: FiniteFockNormalCumulantsRequest,
  claimed: FiniteFockNormalCumulantsReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.components.length, 1, 32) ||
      !safe(r.maximumPhotonCutoff, 0, 16) ||
      !safe(r.maximumOrder, 1, 6) ||
      !safe(r.maxWork, 1, 10000000) ||
      !safe(maxIndependentWork, 1, 10000000) ||
      r.components.some(
        (x) => x.coefficients.length < 1 || x.coefficients.length > r.maximumPhotonCutoff + 1,
      )
    )
      return mismatch('Original bounded finite Fock mixture invalid');
    const R = r.maximumOrder,
      K = ((R + 1) * (R + 2)) / 2,
      total = r.components.reduce((s, x) => s + x.coefficients.length, 0),
      work = K * total * 3 + R * K * K + K * 4,
      independentWork = K * total * (R + 5) + K * K * 2;
    if (
      p.requiredWork !== work ||
      !Object.is(p.scope, 'finite-rational-polynomial-Fock-normal-ordered-moments-and-cumulants')
    )
      return mismatch('Original Fock moment work or scope differs');
    if (work > r.maxWork) {
      if (p.status !== 'finite-Fock-cumulant-work-withheld' || !Object.is(p.certificate, null))
        return mismatch('Original finite Fock work refusal differs');
      return { status: 'verified-original-finite-Fock-work-withheld' as const, certificate: null };
    }
    if (independentWork > maxIndependentWork)
      return {
        status: 'independent-finite-Fock-cumulant-work-withheld' as const,
        certificate: null,
      };
    if (p.status !== 'certified-finite-Fock-normal-cumulants' || Object.is(p.certificate, null))
      return mismatch('Original finite Fock cumulant evidence withheld');
    const a = boundedComplexRational(r.maxRationalBits),
      metrics = [1n];
    for (let i = 1; i <= r.maximumPhotonCutoff + R; i++) metrics.push(metrics[i - 1]! * BigInt(i));
    const components = r.components.map((x) => {
      const weight = a.pc({
          realNumerator: x.weight.numerator,
          imaginaryNumerator: 0,
          denominator: x.weight.denominator,
        }).re,
        v = x.coefficients.map(a.pc);
      const norm = v.reduce((s, c, i) => a.add(s, a.scale(a.norm(c), metrics[i]!)), a.f(0n));
      const support = v.reduce((s, c, i) => (a.norm(c).n > 0n ? i : s), 0);
      if (weight.n <= 0n || norm.n <= 0n)
        throw new Error('Original component weight or Fock norm nonpositive');
      return { weight, v, norm, support };
    });
    if (
      a.sub(
        components.reduce((s, x) => a.add(s, x.weight), a.f(0n)),
        a.f(1n),
      ).n !== 0n
    )
      return mismatch('Original Fock mixture weight normalization differs');
    const index = (p: number, q: number) => p + ':' + q,
      keys = Array.from({ length: R + 1 }, (_, d) =>
        Array.from({ length: d + 1 }, (_, p) => [p, d - p] as const),
      ).flat(),
      moments = new Map<string, GaussianRational>(),
      cumulants = new Map<string, GaussianRational>();
    for (const [p, q] of keys) {
      let value = a.zero;
      for (const c of components) {
        let local = a.zero;
        for (let n = 0; n < c.v.length; n++) {
          let k = n,
            factor = 1n;
          for (let j = 0; j < q; j++) {
            if (k === 0) {
              factor = 0n;
              break;
            }
            factor *= BigInt(k--);
          }
          if (factor === 0n) continue;
          k += p;
          if (k >= c.v.length) continue;
          local = a.cadd(local, a.cscale(a.cmul(a.conj(c.v[k]!), c.v[n]!), factor * metrics[k]!));
        }
        const normalized = a.cscale(local, c.norm.d, c.norm.n);
        value = a.cadd(value, a.cscale(normalized, c.weight.n, c.weight.d));
      }
      moments.set(index(p, q), value);
    }
    const choose = (n: number, k: number) => metrics[n]! / (metrics[k]! * metrics[n - k]!);
    cumulants.set(index(0, 0), a.zero);
    for (const [p, q] of keys) {
      if (p + q === 0) continue;
      let value = moments.get(index(p, q))!;
      if (p > 0) {
        for (let i = 0; i < p; i++)
          for (let j = 0; j <= q; j++) {
            if (i === p - 1 && j === q) continue;
            const term = a.cmul(
              cumulants.get(index(i + 1, j))!,
              moments.get(index(p - 1 - i, q - j))!,
            );
            value = a.cadd(value, a.cscale(term, -choose(p - 1, i) * choose(q, j)));
          }
      } else {
        for (let j = 0; j < q - 1; j++)
          value = a.cadd(
            value,
            a.cscale(
              a.cmul(cumulants.get(index(0, j + 1))!, moments.get(index(0, q - j - 1))!),
              -choose(q - 1, j),
            ),
          );
      }
      cumulants.set(index(p, q), value);
    }
    const table = keys.map(([p, q]) => ({
      creationOrder: p,
      annihilationOrder: q,
      moment: a.serialize(moments.get(index(p, q))!),
      cumulant: a.serialize(cumulants.get(index(p, q))!),
    }));
    const cutoff = Math.max(...components.map((x) => x.support)),
      c = p.certificate;
    if (
      JSON.stringify([c.verifiedPhotonSupport, c.componentNorms, c.table, c.hardwareExecuted]) !==
      JSON.stringify([cutoff, components.map((x) => serializeSignedRational(x.norm)), table, false])
    )
      return mismatch('Original finite Fock moments, cumulants, support or norm proof differs');
    return {
      status: 'verified-finite-Fock-normal-cumulants' as const,
      certificate: { verifiedPhotonSupport: cutoff, table, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
