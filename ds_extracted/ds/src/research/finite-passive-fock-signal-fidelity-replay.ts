import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import { verifyFinitePassiveFockCumulantObstruction } from './finite-passive-fock-cumulant-obstruction-replay.js';
import type {
  FinitePassiveFockSignalFidelityRequest,
  certifyFinitePassiveFockSignalFidelity,
} from './finite-passive-fock-signal-fidelity.js';
import type { FiniteFockNormalCumulantsRequest } from './finite-fock-normal-cumulants.js';
export type FinitePassiveFockSignalFidelityReport = ReturnType<
  typeof certifyFinitePassiveFockSignalFidelity
>;
/** Independent multinomial occupation expansion of each input mode and
 * direct pairwise projected density contraction. No producer repeated
 * linear multiplication or grouped projection sum. */
export function verifyFinitePassiveFockSignalFidelity(
  input: FinitePassiveFockSignalFidelityRequest,
  claimed: FinitePassiveFockSignalFidelityReport,
  maxIndependentExpansionWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    m = r.model,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const modes = m.modeUnitary.length,
      words = 2 ** m.bits.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(modes, 1, 6) ||
      !safe(m.bits.length, 1, 4) ||
      !safe(m.maximumTotalPhotonCutoff, 1, 8) ||
      !safe(r.maximumIndependentCumulantNetworkWork, 1, 10000000) ||
      !safe(r.maximumMixtureComponentsPerWord, 1, 256) ||
      !safe(r.maximumGlobalPolynomialTerms, 1, 100000) ||
      !safe(r.maximumExpansionWork, 1, 10000000) ||
      !safe(maxIndependentExpansionWork, 1, 10000000) ||
      m.targetZero.components.length !== 1 ||
      m.targetOne.components.length !== 1
    )
      return mismatch('Invalid original finite passive pure-target fidelity model');
    const replay = verifyFinitePassiveFockCumulantObstruction(
      m,
      c.originalProof,
      r.maximumIndependentCumulantNetworkWork,
    );
    if (
      !replay.certificate ||
      Object.is(c.originalProof.certificate, null) ||
      JSON.stringify(replay) !== JSON.stringify(c.originalReplay)
    )
      return mismatch('Original finite passive source and cumulant replay differs');
    const a = boundedComplexRational(m.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      meanCap = f(r.maximumMeanTraceDistance),
      worstCap = f(r.maximumWorstInputTraceDistance);
    if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
      return mismatch('Original trace-distance cap outside unit interval');
    const cutoff = replay.certificate.verifiedTotalPhotonCutoff,
      factorial = [1n];
    for (let i = 1; i <= cutoff; i++) factorial.push(factorial[i - 1]! * BigInt(i));
    const parse = (x: FiniteFockNormalCumulantsRequest) =>
      x.components.map((s) => {
        const coeff = s.coefficients.map(a.pc),
          norm = coeff.reduce(
            (sum, v, i) =>
              a.norm(v).n === 0n ? sum : a.add(sum, a.scale(a.norm(v), factorial[i]!)),
            zero,
          );
        if (norm.n <= 0n) throw new Error('Original finite Fock normalization missing');
        return { coeff, norm, weight: f(s.weight) };
      });
    const bits = m.bits.map((b) => ({ zero: b.zero.map(parse), one: b.one.map(parse) })),
      aux = m.auxiliary.map(parse),
      target = [parse(m.targetZero)[0]!, parse(m.targetOne)[0]!],
      S = m.modeUnitary.map((row) => row.map(a.pc));
    type Term = { occupations: number[]; coef: GaussianRational };
    type Poly = Map<string, Term>;
    const metric = (occ: readonly number[]) => occ.reduce((s, n) => s * factorial[n]!, 1n),
      pow = (x: GaussianRational, n: number) => {
        let v = a.one;
        for (let i = 0; i < n; i++) v = a.cmul(v, x);
        return v;
      };
    let work = 0;
    const spend = (n = 1) => {
      work += n;
      if (work > maxIndependentExpansionWork)
        throw new Error('independent-passive-Fock-fidelity-work-withheld');
    };
    const insert = (poly: Poly, occ: number[], v: GaussianRational) => {
      spend();
      const key = occ.join(','),
        old = poly.get(key),
        value = old ? a.cadd(old.coef, v) : v;
      if (value.re.n === 0n && value.im.n === 0n) {
        poly.delete(key);
        return;
      }
      if (!old && poly.size >= r.maximumGlobalPolynomialTerms)
        throw new Error('independent-passive-Fock-fidelity-term-withheld');
      poly.set(key, { occupations: occ, coef: value });
    };
    const multinomial = (state: ReturnType<typeof parse>[number], column: number) => {
      const local: Poly = new Map();
      for (const [n, v] of state.coeff.entries()) {
        if (v.re.n === 0n && v.im.n === 0n) continue;
        const visit = (j: number, remaining: number, occ: number[]) => {
          spend();
          if (j === modes - 1) {
            const all = [...occ, remaining],
              den = metric(all);
            let value = a.cscale(v, factorial[n]! / den);
            for (let k = 0; k < modes; k++) value = a.cmul(value, pow(S[k]![column]!, all[k]!));
            insert(local, all, value);
            return;
          }
          for (let t = 0; t <= remaining; t++) visit(j + 1, remaining - t, [...occ, t]);
        };
        visit(0, n, []);
      }
      return local;
    };
    const evolve = (chosen: ReadonlyArray<ReturnType<typeof parse>[number]>) => {
      const vacant = Array<number>(modes).fill(0);
      let poly: Poly = new Map([[vacant.join(','), { occupations: vacant, coef: a.one }]]),
        inputNorm = one;
      for (const [i, state] of chosen.entries()) {
        inputNorm = a.mul(inputNorm, state.norm);
        const local = multinomial(state, i),
          next: Poly = new Map();
        for (const x of poly.values())
          for (const y of local.values()) {
            spend();
            const occ = x.occupations.map((v, k) => v + y.occupations[k]!);
            if (occ.reduce((s, n) => s + n, 0) > cutoff)
              throw new Error('Original passive output exceeded proof cutoff');
            insert(next, occ, a.cmul(x.coef, y.coef));
          }
        poly = next;
      }
      const norm = [...poly.values()].reduce((s, x) => {
        spend();
        return a.add(s, a.scale(a.norm(x.coef), metric(x.occupations)));
      }, zero);
      if (a.sub(norm, inputNorm).n !== 0n)
        throw new Error('Independent global output factorial norm differs');
      return { poly, norm };
    };
    const fidelity = (poly: Poly, norm: SignedRational, t: (typeof target)[number]) => {
      let raw = a.zero;
      const terms = [...poly.values()],
        signal = m.signalOutputMode;
      for (const x of terms)
        for (const y of terms) {
          spend();
          if (x.occupations.some((v, i) => i !== signal && v !== y.occupations[i])) continue;
          const i = x.occupations[signal]!,
            j = y.occupations[signal]!,
            u = t.coeff[i],
            v = t.coeff[j];
          if (!u || !v) continue;
          const weight =
            metric(x.occupations.filter((_, k) => k !== signal)) * factorial[i]! * factorial[j]!;
          const term = a.cmul(a.cmul(a.conj(x.coef), y.coef), a.cmul(u, a.conj(v)));
          raw = a.cadd(raw, a.cscale(term, weight));
        }
      if (raw.im.n !== 0n) throw new Error('Independent projected density overlap not real');
      const total = a.mul(norm, t.norm);
      return a.scale(raw.re, total.d, total.n);
    };
    const rows = [];
    let mean = zero,
      worst = zero;
    for (let word = 0; word < words; word++) {
      const states = [...bits.flatMap((b, i) => (word & (1 << i) ? b.one : b.zero)), ...aux],
        count = states.reduce((sum, x) => sum * BigInt(x.length), 1n);
      if (count > BigInt(r.maximumMixtureComponentsPerWord))
        return mismatch('Original mixture component cap exceeded');
      let combined = zero,
        peak = 0;
      // Enumerate tuple indices in mixed-radix order, rather than recursion.
      for (let index = 0; index < Number(count); index++) {
        let k = index,
          weight = one;
        const selected = states.map((s) => {
          spend();
          const x = s[k % s.length]!;
          k = Math.floor(k / s.length);
          weight = a.mul(weight, x.weight);
          return x;
        });
        const state = evolve(selected);
        peak = Math.max(peak, state.poly.size);
        combined = a.add(
          combined,
          a.mul(weight, fidelity(state.poly, state.norm, target[m.targetTruthTable[word]!]!)),
        );
      }
      if (combined.n < 0n || combined.n > combined.d)
        return mismatch('Independent finite signal fidelity outside probability range');
      const loss = a.sub(one, combined),
        lower = f(c.originalProof.certificate.rows[word]!.traceDistanceLowerBound);
      if (a.sub(a.mul(lower, lower), loss).n > 0n)
        return mismatch('Exact independent fidelity contradicts original lower bound');
      mean = a.add(mean, loss);
      if (a.sub(loss, worst).n > 0n) worst = loss;
      rows.push({
        word,
        mixtureComponents: Number(count),
        peakOutputTerms: peak,
        fidelity: serializeSignedRational(combined),
        infidelity: serializeSignedRational(loss),
        traceDistanceLowerBound: serializeSignedRational(loss),
        traceDistanceUpperBoundSquared: serializeSignedRational(loss),
      });
    }
    mean = a.scale(mean, 1n, BigInt(words));
    const meanMet = a.sub(mean, a.mul(meanCap, meanCap)).n <= 0n,
      worstMet = a.sub(worst, a.mul(worstCap, worstCap)).n <= 0n;
    if (
      !Object.is(p.status, 'certified-finite-passive-Fock-pure-signal-fidelity') ||
      !Object.is(
        p.scope,
        'finite-product-Fock-mixture-passive-pure-signal-target-exact-fidelity',
      ) ||
      JSON.stringify([
        c.rows,
        c.meanTraceDistanceUpperBoundSquared,
        c.worstTraceDistanceUpperBoundSquared,
        c.meanUpperCapMet,
        c.worstUpperCapMet,
        c.allDeclaredUpperCapsMet,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          rows,
          serializeSignedRational(mean),
          serializeSignedRational(worst),
          meanMet,
          worstMet,
          meanMet && worstMet,
          false,
        ])
    )
      return mismatch('Original exact finite fidelity or certified upper cap differs');
    return {
      status: 'verified-finite-passive-Fock-pure-signal-fidelity' as const,
      certificate: {
        meanTraceDistanceUpperBoundSquared: serializeSignedRational(mean),
        worstTraceDistanceUpperBoundSquared: serializeSignedRational(worst),
        allDeclaredUpperCapsMet: meanMet && worstMet,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'independent-passive-Fock-fidelity-work-withheld',
        'independent-passive-Fock-fidelity-term-withheld',
      ].includes(error.message)
    )
      return {
        status: 'independent-passive-Fock-fidelity-expansion-withheld' as const,
        certificate: null,
      };
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
