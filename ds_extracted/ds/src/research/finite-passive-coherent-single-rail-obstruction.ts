import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
/** Single-mode density matrix in {|0>,|1>}: rho11 = p, rho10 = alpha;
 * positivity is exactly |alpha|² ≤ p(1-p). */
export interface PassiveSingleRailDensity {
  readonly population: GaussianRationalInput;
  readonly coherence: GaussianRationalInput;
}
export interface FinitePassiveCoherentSingleRailObstructionRequest {
  readonly bits: ReadonlyArray<{
    readonly zero: readonly PassiveSingleRailDensity[];
    readonly one: readonly PassiveSingleRailDensity[];
  }>;
  readonly auxiliary: readonly PassiveSingleRailDensity[];
  readonly modeUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly signalOutputMode: number;
  readonly targetTruthTable: ReadonlyArray<0 | 1>;
  readonly maxTotalPhotonCutoff: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
/** Extend number-diagonal input audits to coherent {|0>,|1>} density
 * products. Raw number expectation contains cross terms; centered number
 * is additive. The common finite photon cutoff controls trace distance. */
export function certifyFinitePassiveCoherentSingleRailObstruction(
  input: FinitePassiveCoherentSingleRailObstructionRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-product-coherent-single-rail-passive-centered-number-obstruction' as const;
  const n = r.bits.length,
    m = r.modeUnitary.length,
    N = 2 ** n,
    safe = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !safe(n, 1, 8) ||
    !safe(m, 1, 32) ||
    !safe(r.signalOutputMode, 0, m - 1) ||
    !safe(r.maxTotalPhotonCutoff, 1, 32) ||
    !safe(r.maxWork, 1, 10000000) ||
    r.modeUnitary.some((row) => row.length !== m) ||
    r.bits.some((b) => b.zero.length < 1 || b.zero.length !== b.one.length) ||
    r.bits.reduce((s, b) => s + b.zero.length, r.auxiliary.length) !== m ||
    r.targetTruthTable.length !== N ||
    r.targetTruthTable.some((x) => !Object.is(x, 0) && !Object.is(x, 1))
  )
    throw new RangeError('Invalid finite coherent single-rail passive audit');
  const work = m * m * m + N * (m * 8 + n * n * 4);
  if (work > r.maxWork)
    return {
      status: 'coherent-single-rail-work-withheld' as const,
      scope,
      requiredWork: work,
      certificate: null,
    };
  const a = boundedComplexRational(r.maxIntegerBits),
    one = a.f(1n),
    zero = a.f(0n),
    abs = (v: SignedRational) => (v.n < 0n ? a.neg(v) : v);
  const parse = (v: PassiveSingleRailDensity) => {
    const p = a.pc(v.population),
      alpha = a.pc(v.coherence),
      s = a.norm(alpha);
    if (
      p.im.n !== 0n ||
      p.re.n < 0n ||
      a.sub(p.re, one).n > 0n ||
      a.sub(s, a.mul(p.re, a.sub(one, p.re))).n > 0n
    )
      throw new RangeError('Original single-rail density is not positive normalized');
    return { p: p.re, alpha, centered: a.sub(p.re, s), support: p.re.n > 0n ? 1 : 0 };
  };
  const bits = r.bits.map((b) => ({ zero: b.zero.map(parse), one: b.one.map(parse) })),
    aux = r.auxiliary.map(parse);
  const support = (v: ReadonlyArray<ReturnType<typeof parse>>) =>
    v.reduce((s, x) => s + x.support, 0);
  const cutoff = Math.max(
    1,
    support(aux) + bits.reduce((s, b) => s + Math.max(support(b.zero), support(b.one)), 0),
  );
  if (cutoff > r.maxTotalPhotonCutoff)
    return {
      status: 'coherent-single-rail-cutoff-withheld' as const,
      scope,
      requiredWork: work,
      certificate: null,
    };
  const S = r.modeUnitary.map((row) => row.map(a.pc));
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      const v = a.dot(S[i]!, S[j]!);
      if (v.im.n !== 0n || a.sub(v.re, i === j ? one : zero).n !== 0n)
        return {
          status: 'coherent-single-rail-unitarity-withheld' as const,
          scope,
          requiredWork: work,
          certificate: null,
        };
    }
  const row = S[r.signalOutputMode]!,
    weights = row.map(a.norm),
    ledger = [],
    centered: SignedRational[] = [];
  let summed = zero,
    worst = zero,
    faceWorst = zero;
  for (let word = 0; word < N; word++) {
    const states = [...bits.flatMap((b, i) => (word & (2 ** i) ? b.one : b.zero)), ...aux];
    const alpha = states.reduce((s, x, i) => a.cadd(s, a.cmul(row[i]!, x.alpha)), a.zero);
    const covariance = states.reduce((s, x, i) => a.add(s, a.mul(weights[i]!, x.centered)), zero),
      population = a.add(covariance, a.norm(alpha)),
      target = a.f(BigInt(r.targetTruthTable[word]!));
    // n is a bounded effect after scaling by cutoff; the projected annihilator norm is at most sqrt(cutoff).
    // Centering subtracts |alpha|², Lipschitz ≤ 4 cutoff * D from trace norm duality.
    const numberLower = a.scale(abs(a.sub(population, target)), 1n, BigInt(cutoff)),
      centeredLower = a.scale(abs(a.sub(covariance, target)), 1n, 5n * BigInt(cutoff));
    const lower = a.sub(numberLower, centeredLower).n >= 0n ? numberLower : centeredLower;
    centered.push(covariance);
    summed = a.add(summed, lower);
    if (a.sub(lower, worst).n > 0n) worst = lower;
    ledger.push({
      word,
      outputCoherence: a.serialize(alpha),
      outputNumberExpectation: serializeSignedRational(population),
      outputCenteredNumber: serializeSignedRational(covariance),
      traceDistanceLowerBound: serializeSignedRational(lower),
    });
  }
  const faces = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let word = 0; word < N; word++) {
        if (word & ((2 ** i) | (2 ** j))) continue;
        const a1 = word | (2 ** i),
          a2 = word | (2 ** j),
          both = a1 | (2 ** j);
        const actual = a.sub(
          a.add(centered[word]!, centered[both]!),
          a.add(centered[a1]!, centered[a2]!),
        );
        if (actual.n !== 0n)
          throw new Error('Original centered passive number fails exact additivity');
        const targetDelta =
          r.targetTruthTable[word]! +
          r.targetTruthTable[both]! -
          r.targetTruthTable[a1]! -
          r.targetTruthTable[a2]!;
        const lower = a.f(BigInt(Math.abs(targetDelta)), 20n * BigInt(cutoff));
        if (a.sub(lower, faceWorst).n > 0n) faceWorst = lower;
        faces.push({
          firstBit: i,
          secondBit: j,
          baseWord: word,
          targetCenteredNumberDefect: targetDelta,
          meanTraceDistanceLowerBound: serializeSignedRational(lower),
        });
      }
  return {
    status: 'certified-finite-coherent-single-rail-passive-obstruction' as const,
    scope,
    requiredWork: work,
    certificate: {
      verifiedTotalPhotonCutoff: cutoff,
      rows: ledger,
      faces,
      meanTraceDistanceLowerBound: serializeSignedRational(a.scale(summed, 1n, BigInt(N))),
      worstInputTraceDistanceLowerBound: serializeSignedRational(worst),
      networkIndependentWorstFaceMeanTraceDistanceLowerBound: serializeSignedRational(faceWorst),
      passiveUnitaryVerified: true as const,
      hardwareExecuted: false as const,
      postselectionUsed: false as const,
    },
  };
}
