import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import {
  certifyFinitePassiveFockCumulantObstruction,
  type FinitePassiveFockCumulantObstructionRequest,
} from './finite-passive-fock-cumulant-obstruction.js';
import { verifyFinitePassiveFockCumulantObstruction } from './finite-passive-fock-cumulant-obstruction-replay.js';
import type { FiniteFockNormalCumulantsRequest } from './finite-fock-normal-cumulants.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface FinitePassiveFockSignalFidelityRequest {
  readonly model: FinitePassiveFockCumulantObstructionRequest;
  readonly maximumIndependentCumulantNetworkWork: number;
  readonly maximumMixtureComponentsPerWord: number;
  readonly maximumGlobalPolynomialTerms: number;
  readonly maximumExpansionWork: number;
  readonly maximumMeanTraceDistance: Fraction;
  readonly maximumWorstInputTraceDistance: Fraction;
}
/** Exact finite polynomial-basis optical evolution and pure-target signal
 * fidelity. For a pure target, D ≤ sqrt(1-F) and D ≥ 1-F. Jensen gives
 * a certified upper bound on mean trace distance without numerical roots. */
export function certifyFinitePassiveFockSignalFidelity(
  input: FinitePassiveFockSignalFidelityRequest,
) {
  const r = structuredClone(input),
    m = r.model,
    scope = 'finite-product-Fock-mixture-passive-pure-signal-target-exact-fidelity' as const;
  const modes = m.modeUnitary.length,
    words = 2 ** m.bits.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(modes, 1, 6) ||
    !safe(m.bits.length, 1, 4) ||
    !safe(m.maximumTotalPhotonCutoff, 1, 8) ||
    !safe(r.maximumIndependentCumulantNetworkWork, 1, 10000000) ||
    !safe(r.maximumMixtureComponentsPerWord, 1, 256) ||
    !safe(r.maximumGlobalPolynomialTerms, 1, 100000) ||
    !safe(r.maximumExpansionWork, 1, 10000000) ||
    m.targetZero.components.length !== 1 ||
    m.targetOne.components.length !== 1
  )
    throw new RangeError('Invalid bounded passive Fock pure-target fidelity model');
  const original = certifyFinitePassiveFockCumulantObstruction(m),
    originalReplay = verifyFinitePassiveFockCumulantObstruction(
      m,
      original,
      r.maximumIndependentCumulantNetworkWork,
    );
  if (!original.certificate || !originalReplay.certificate)
    return {
      status: 'passive-Fock-fidelity-original-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedComplexRational(m.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    meanCap = f(r.maximumMeanTraceDistance),
    worstCap = f(r.maximumWorstInputTraceDistance);
  if ([meanCap, worstCap].some((x) => x.n < 0n || x.n > x.d))
    throw new RangeError('Trace-distance caps outside unit interval');
  const cutoff = originalReplay.certificate.verifiedTotalPhotonCutoff,
    factorial = [1n];
  for (let i = 1; i <= cutoff; i++) factorial.push(factorial[i - 1]! * BigInt(i));
  const parse = (x: FiniteFockNormalCumulantsRequest) =>
    x.components.map((component) => {
      const coefficients = component.coefficients.map(a.pc);
      while (coefficients.length > 1 && a.norm(coefficients[coefficients.length - 1]!).n === 0n)
        coefficients.pop();
      const norm = coefficients.reduce(
        (s, v, i) => a.add(s, a.scale(a.norm(v), factorial[i]!)),
        zero,
      );
      if (norm.n <= 0n) throw new Error('Original positive validated Fock norm missing');
      return { coefficients, norm, weight: f(component.weight) };
    });
  const bits = m.bits.map((x) => ({ zero: x.zero.map(parse), one: x.one.map(parse) })),
    aux = m.auxiliary.map(parse),
    target = [parse(m.targetZero)[0]!, parse(m.targetOne)[0]!],
    S = m.modeUnitary.map((row) => row.map(a.pc));
  type Term = { occupations: number[]; coefficient: GaussianRational };
  type Poly = Map<string, Term>;
  let spent = 0;
  const spend = (amount = 1) => {
    spent += amount;
    if (spent > r.maximumExpansionWork)
      throw new Error('passive-Fock-fidelity-expansion-budget-withheld');
  };
  const add = (poly: Poly, occ: number[], value: GaussianRational) => {
    spend();
    const key = occ.join(','),
      old = poly.get(key),
      v = old ? a.cadd(old.coefficient, value) : value;
    if (v.re.n === 0n && v.im.n === 0n) {
      poly.delete(key);
      return;
    }
    if (!old && poly.size >= r.maximumGlobalPolynomialTerms)
      throw new Error('passive-Fock-fidelity-term-budget-withheld');
    poly.set(key, { occupations: occ, coefficient: v });
  };
  const multiplyLinear = (poly: Poly, column: number) => {
    const answer: Poly = new Map();
    for (const term of poly.values())
      for (let j = 0; j < modes; j++) {
        spend();
        const v = S[j]![column]!;
        if (v.re.n === 0n && v.im.n === 0n) continue;
        const occ = [...term.occupations];
        occ[j]!++;
        if (occ.reduce((s, k) => s + k, 0) > cutoff)
          throw new Error('Original passive polynomial exceeded proved total cutoff');
        add(answer, occ, a.cmul(term.coefficient, v));
      }
    return answer;
  };
  const metric = (occ: readonly number[]) => occ.reduce((f, n) => f * factorial[n]!, 1n);
  const evolve = (states: ReadonlyArray<ReturnType<typeof parse>[number]>) => {
    const vacant = Array<number>(modes).fill(0);
    let poly: Poly = new Map([[vacant.join(','), { occupations: vacant, coefficient: a.one }]]),
      expected = one;
    for (const [i, state] of states.entries()) {
      expected = a.mul(expected, state.norm);
      let power = poly;
      const next: Poly = new Map();
      for (const [n, coef] of state.coefficients.entries()) {
        for (const t of power.values()) add(next, t.occupations, a.cmul(t.coefficient, coef));
        if (n + 1 < state.coefficients.length) power = multiplyLinear(power, i);
      }
      poly = next;
    }
    const norm = [...poly.values()].reduce((s, t) => {
      spend();
      return a.add(s, a.scale(a.norm(t.coefficient), metric(t.occupations)));
    }, zero);
    if (a.sub(norm, expected).n !== 0n)
      throw new Error('Original passive global polynomial norm not preserved');
    return { poly, norm };
  };
  const fidelity = (poly: Poly, norm: SignedRational, t: (typeof target)[number]) => {
    const projection = new Map<string, { value: GaussianRational; metric: bigint }>();
    for (const term of poly.values()) {
      spend();
      const n = term.occupations[m.signalOutputMode]!,
        coef = t.coefficients[n];
      if (!coef) continue;
      const rest = term.occupations.filter((_, i) => i !== m.signalOutputMode),
        key = rest.join(','),
        amount = a.cscale(a.cmul(a.conj(coef), term.coefficient), factorial[n]!);
      const old = projection.get(key);
      projection.set(key, {
        value: old ? a.cadd(old.value, amount) : amount,
        metric: metric(rest),
      });
    }
    const raw = [...projection.values()].reduce((s, x) => {
        spend();
        return a.add(s, a.scale(a.norm(x.value), x.metric));
      }, zero),
      denom = a.mul(norm, t.norm);
    return a.scale(raw, denom.d, denom.n);
  };
  try {
    const rows = [];
    let avgInfidelity = zero,
      maxInfidelity = zero;
    for (let word = 0; word < words; word++) {
      const states = [...bits.flatMap((b, i) => (word & (1 << i) ? b.one : b.zero)), ...aux],
        count = states.reduce((s, x) => s * BigInt(x.length), 1n);
      if (count > BigInt(r.maximumMixtureComponentsPerWord))
        return {
          status: 'passive-Fock-fidelity-mixture-budget-withheld' as const,
          scope,
          certificate: null,
        };
      let combined = zero,
        peakTerms = 0;
      const visit = (
        i: number,
        chosen: Array<ReturnType<typeof parse>[number]>,
        weight: SignedRational,
      ) => {
        spend();
        if (i === states.length) {
          const state = evolve(chosen);
          peakTerms = Math.max(peakTerms, state.poly.size);
          combined = a.add(
            combined,
            a.mul(weight, fidelity(state.poly, state.norm, target[m.targetTruthTable[word]!]!)),
          );
          return;
        }
        for (const component of states[i]!)
          visit(i + 1, [...chosen, component], a.mul(weight, component.weight));
      };
      visit(0, [], one);
      if (combined.n < 0n || combined.n > combined.d)
        throw new Error('Original exact signal fidelity outside probability range');
      const loss = a.sub(one, combined),
        lower = f(original.certificate.rows[word]!.traceDistanceLowerBound);
      if (a.sub(a.mul(lower, lower), loss).n > 0n)
        throw new Error(
          'Original cumulant trace lower bound contradicts exact fidelity upper bound',
        );
      avgInfidelity = a.add(avgInfidelity, loss);
      if (a.sub(loss, maxInfidelity).n > 0n) maxInfidelity = loss;
      rows.push({
        word,
        mixtureComponents: Number(count),
        peakOutputTerms: peakTerms,
        fidelity: serializeSignedRational(combined),
        infidelity: serializeSignedRational(loss),
        traceDistanceLowerBound: serializeSignedRational(loss),
        traceDistanceUpperBoundSquared: serializeSignedRational(loss),
      });
    }
    avgInfidelity = a.scale(avgInfidelity, 1n, BigInt(words));
    const meanUpperCapMet = a.sub(avgInfidelity, a.mul(meanCap, meanCap)).n <= 0n,
      worstUpperCapMet = a.sub(maxInfidelity, a.mul(worstCap, worstCap)).n <= 0n;
    return {
      status: 'certified-finite-passive-Fock-pure-signal-fidelity' as const,
      scope,
      producerDiagnostics: { expansionWork: spent },
      certificate: {
        originalProof: original,
        originalReplay,
        rows,
        meanTraceDistanceUpperBoundSquared: serializeSignedRational(avgInfidelity),
        worstTraceDistanceUpperBoundSquared: serializeSignedRational(maxInfidelity),
        meanUpperCapMet,
        worstUpperCapMet,
        allDeclaredUpperCapsMet: meanUpperCapMet && worstUpperCapMet,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    if (
      error instanceof Error &&
      [
        'passive-Fock-fidelity-expansion-budget-withheld',
        'passive-Fock-fidelity-term-budget-withheld',
      ].includes(error.message)
    )
      return {
        status: 'passive-Fock-fidelity-expansion-withheld' as const,
        scope,
        certificate: null,
      };
    throw error;
  }
}
