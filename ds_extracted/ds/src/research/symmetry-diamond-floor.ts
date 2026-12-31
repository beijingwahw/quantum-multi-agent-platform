import { createHash } from 'node:crypto';
import {
  rationalPiTrigIntervals,
  TRIG_INTERVAL_SCALE as S,
} from '../utils/rational-trig-interval.js';

export interface DiagonalPhaseTerm {
  readonly support: readonly number[];
  /** Phase in multiples of pi/phaseDenominator, acting when all listed bits are 1. */
  readonly phaseNumerator: number;
}
export type SymmetryRestrictedTarget =
  | {
      readonly kind: 'diagonal-phase-polynomial';
      readonly qubits: number;
      readonly phaseDenominator: number;
      readonly terms: readonly DiagonalPhaseTerm[];
    }
  | {
      readonly kind: 'charge-preserving-monomial';
      readonly qubits: number;
      readonly phaseDenominator: number;
      readonly permutation: readonly number[];
      readonly basisPhaseNumerators: readonly number[];
    };
const isArray = (v: unknown): boolean => Array.isArray(v);
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const integer = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
function binomialTable(n: number): bigint[][] {
  const rows: bigint[][] = [[1n]];
  for (let i = 1; i <= n; i++)
    rows.push(
      Array.from(
        { length: i + 1 },
        (_, k) => (rows[i - 1]![k - 1] ?? 0n) + (rows[i - 1]![k] ?? 0n),
      ),
    );
  return rows;
}
function mod(x: bigint, d: bigint): bigint {
  return ((x % d) + d) % d;
}
function principal(x: bigint, d: bigint): bigint {
  const v = mod(x, 2n * d);
  return v > d ? v - 2n * d : v;
}
function abs(x: bigint): bigint {
  return x < 0n ? -x : x;
}
function weight(x: number): number {
  let k = 0;
  while (x) {
    k += x & 1;
    x >>>= 1;
  }
  return k;
}
function hash(x: unknown): string {
  return createHash('sha256').update(JSON.stringify(x)).digest('hex');
}
function proveTarget(target: SymmetryRestrictedTarget) {
  const kind: unknown = target.kind;
  if (kind !== 'diagonal-phase-polynomial' && kind !== 'charge-preserving-monomial')
    throw new RangeError('Unknown symmetry target kind');
  const { qubits: n, phaseDenominator: d } = target;
  if (!integer(n, 2, 128) || !integer(d, 1, 1_000_000_000_000))
    throw new RangeError('Invalid bounded exact phase target');
  const den = BigInt(d),
    binom = binomialTable(n),
    sector = Array.from({ length: n + 1 }, () => 0n);
  const choose = (a: number, b: number) => (a < 0 || b < 0 || b > a ? 0n : binom[a]![b]!);
  let diagonal = true,
    identityDigest: string;
  if (target.kind === 'diagonal-phase-polynomial') {
    if (!isArray(target.terms) || target.terms.length > 4096)
      throw new RangeError('Invalid bounded phase polynomial');
    for (const term of target.terms) {
      if (
        !hasObject(term) ||
        !isArray(term.support) ||
        term.support.length > n ||
        new Set(term.support).size !== term.support.length ||
        Array.from(term.support).some((i) => !integer(i, 0, n - 1)) ||
        !Number.isSafeInteger(term.phaseNumerator)
      )
        throw new RangeError('Invalid phase support or numerator');
      const k = term.support.length,
        phase = BigInt(term.phaseNumerator);
      for (let q = k; q <= n; q++) sector[q] = sector[q]! + phase * choose(n - k, q - k);
    }
    identityDigest = hash({
      kind: target.kind,
      qubits: n,
      phaseDenominator: d,
      terms: target.terms.map((t) => ({
        support: [...t.support].sort((a, b) => a - b),
        phaseNumerator: t.phaseNumerator,
      })),
    });
  } else {
    if (n > 12) throw new RangeError('Explicit monomial target exceeds bounded basis size');
    const size = 2 ** n;
    if (
      !isArray(target.permutation) ||
      target.permutation.length !== size ||
      new Set(target.permutation).size !== size ||
      !isArray(target.basisPhaseNumerators) ||
      target.basisPhaseNumerators.length !== size
    )
      throw new RangeError('Invalid explicit monomial dimensions');
    for (let i = 0; i < size; i++) {
      const to = target.permutation[i]!,
        phase = target.basisPhaseNumerators[i]!;
      if (!integer(to, 0, size - 1) || weight(to) !== weight(i) || !Number.isSafeInteger(phase))
        throw new RangeError('Invalid phase or non-charge-preserving permutation');
      if (to !== i) diagonal = false;
      sector[weight(i)] = sector[weight(i)]! + BigInt(phase);
    }
    // det(P diag(phases)): each even-length cycle contributes one sign flip
    // in its own charge subspace, in addition to all basis phases.
    const seen = new Set<number>();
    for (let i = 0; i < size; i++) {
      if (seen.has(i)) continue;
      let j = i,
        len = 0;
      while (!seen.has(j)) {
        seen.add(j);
        len++;
        j = target.permutation[j]!;
      }
      if (len % 2 === 0) sector[weight(i)] = sector[weight(i)]! + den;
    }
    identityDigest = hash({
      kind: target.kind,
      qubits: n,
      phaseDenominator: d,
      permutation: [...target.permutation],
      basisPhaseNumerators: [...target.basisPhaseNumerators],
    });
  }
  return { n, den, sector, choose, diagonal, identityDigest };
}
/** arXiv:2612.39981v1 Theorem 2.1, Proposition 3.1, Theorems 4.1–4.2.
 * Compute exact sector determinant phases for declared diagonal polynomial
 * or monomial charge-preserving targets without evaluating complex det
 * numerically. Krawtchouk violations are necessary obstructions for k-local
 * multi-pulse U(1) unitaries, not sufficient tests at smaller k. Report
 * theorem's exact symbolic floor at k=n-1 (with the n=2 exchange exception),
 * numerical values are display approximations. No ancillas, no single-pulse
 * or hardware gate-count claims; mixtures are classically randomized.
 */
export function evaluateSymmetryDistance(target: SymmetryRestrictedTarget, maxLocality: number) {
  const { n, den, sector, choose, diagonal, identityDigest } = proveTarget(target);
  if (!integer(maxLocality, 1, n - 1)) throw new RangeError('Invalid local symmetry budget');
  function krawtchouk(m: number, q: number): bigint {
    let sum = 0n;
    for (let r = 0; r <= m; r++)
      sum += (r % 2 === 0 ? 1n : -1n) * choose(q, r) * choose(n - q, m - r);
    return sum;
  }
  const laws = [];
  for (let m = maxLocality + 1; m <= n; m++) {
    const phase = principal(
      sector.reduce((sum, v, q) => sum + v * krawtchouk(m, q), 0n),
      den,
    );
    laws.push({ order: m, phaseNumerator: phase.toString(), satisfied: phase === 0n });
  }
  const phi = principal(
    sector.reduce((sum, v, q) => sum + (q % 2 === 0 ? v : -v), 0n),
    den,
  );
  if (laws.at(-1)?.phaseNumerator !== phi.toString())
    throw new Error('Alternating sector invariant mismatch');
  const dim = 1n << BigInt(n),
    phaseDenominator = den * dim,
    alphaNumerator = abs(phi),
    betaNumerator = 2n * den - alphaNumerator;
  const alpha = (Math.PI * Number(alphaNumerator)) / Number(phaseDenominator),
    beta = (Math.PI * Number(betaNumerator)) / Number(phaseDenominator);
  const swapException = n === 2 && !diagonal,
    attainable = maxLocality === n - 1 && !swapException;
  let coherent = 2 * Math.sin(alpha),
    mixed = 2 * Math.sin(alpha) * Math.sin(beta);
  if (swapException) {
    coherent = 2;
    mixed = 2;
  }
  const coherenceScope = swapException
    ? 'exact-monomial-two-qubit-exchange'
    : attainable
      ? 'exact-multipulse-locality-n-minus-one'
      : 'lower-bound-only';
  const necessary = laws.every((l) => l.satisfied);
  const membership =
    swapException || !necessary
      ? ('excluded' as const)
      : attainable
        ? ('reachable-declared-multipulse-group' as const)
        : ('necessary-laws-only' as const);
  const sign = phi < 0n ? -1n : 1n;
  function correctedInvariant(even: bigint, odd: bigint): bigint {
    const numerator = sector.reduce((total, phase, q) => {
      const sign = q % 2 === 0 ? 1n : -1n;
      return total + sign * (phase * dim + choose(n, q) * (q % 2 === 0 ? even : odd));
    }, 0n);
    return principal(numerator, phaseDenominator);
  }
  const trigA = rationalPiTrigIntervals(alphaNumerator, phaseDenominator),
    trigB = rationalPiTrigIntervals(betaNumerator, phaseDenominator),
    sumTrig = rationalPiTrigIntervals(alphaNumerator + betaNumerator, phaseDenominator);
  function enclosure(lower: bigint, upper: bigint, d: bigint) {
    return {
      lowerNumerator: lower.toString(),
      upperNumerator: upper.toString(),
      denominator: d.toString(),
    };
  }
  const coherentEnclosure = swapException
    ? enclosure(2n, 2n, 1n)
    : enclosure(2n * trigA.sin.lower, 2n * trigA.sin.upper, S);
  const mixedEnclosure = swapException
    ? enclosure(2n, 2n, 1n)
    : enclosure(
        2n * trigA.sin.lower * trigB.sin.lower,
        2n * trigA.sin.upper * trigB.sin.upper,
        S * S,
      );
  const pLo = {
    numerator: (trigA.sin.lower * trigB.cos.lower).toString(),
    denominator: (S * sumTrig.sin.upper).toString(),
  };
  const pHiN = trigA.sin.upper * trigB.cos.upper,
    pHiD = S * sumTrig.sin.lower;
  if (pHiD <= 0n) throw new Error('Positive chord denominator was not separated from zero');
  const pHi =
    2n * pHiN > pHiD
      ? { numerator: '1', denominator: '2' }
      : { numerator: pHiN.toString(), denominator: pHiD.toString() };
  const chord = attainable
    ? {
        phaseDenominator: phaseDenominator.toString(),
        firstEvenPhaseNumerator: (-phi).toString(),
        firstOddPhaseNumerator: phi.toString(),
        secondEvenPhaseNumerator: (sign * betaNumerator).toString(),
        secondOddPhaseNumerator: (-sign * betaNumerator).toString(),
        secondProbabilityApprox:
          alphaNumerator === 0n ? 0 : (Math.sin(alpha) * Math.cos(beta)) / Math.sin(alpha + beta),
        secondProbabilityEnclosure: { lower: pLo, upper: pHi },
        bothAlternatingInvariantsZero:
          correctedInvariant(-phi, phi) === 0n &&
          correctedInvariant(sign * betaNumerator, -sign * betaNumerator) === 0n,
      }
    : null;
  let centralTrinomial = 0n;
  for (let r = 0; r <= Math.floor(n / 2); r++) centralTrinomial += choose(n, r) * choose(n - r, r);
  return {
    targetDigest: identityDigest,
    qubits: n,
    maxLocality,
    dimension: dim.toString(),
    sectorDimensions: sector.map((_, q) => choose(n, q).toString()),
    sectorDeterminantPhaseNumerators: sector.map((v) => principal(v, den).toString()),
    phaseDenominator: den.toString(),
    chiPrincipalPhaseNumerator: phi.toString(),
    necessaryKrawtchoukLaws: laws,
    membership,
    symbolicFloor: swapException
      ? {
          formula: 'constant-two' as const,
          alphaNumerator: null,
          betaNumerator: null,
          denominator: null,
        }
      : {
          formula: 'coherent-2sin-alpha-mixed-2sin-alpha-sin-beta' as const,
          alphaNumerator: alphaNumerator.toString(),
          betaNumerator: betaNumerator.toString(),
          denominator: phaseDenominator.toString(),
        },
    coherentDiamondFloorApprox: coherent,
    mixedUnitaryDiamondFloorApprox: mixed,
    coherentDiamondFloorEnclosure: coherentEnclosure,
    mixedUnitaryDiamondFloorEnclosure: mixedEnclosure,
    floorScope: coherenceScope,
    chordMixture: chord,
    singlePulseCodimensionLowerBound: (centralTrinomial - 1n).toString(),
    singlePulseScope: 'codimension-inside-determinant-kernel-not-reachability' as const,
    scope: 'ancilla-free-declared-symmetric-multi-pulse-not-physical-circuit' as const,
  };
}

/** Apply the directed theorem-floor enclosure to a rational error budget.
 * Passing a necessary-only lower bound never certifies implementability. */
export function compareSymmetryErrorBudget(
  target: SymmetryRestrictedTarget,
  maxLocality: number,
  mode: 'coherent' | 'mixed-unitary',
  budgetNumerator: number,
  budgetDenominator: number,
) {
  const declared: unknown = mode;
  if (
    (declared !== 'coherent' && declared !== 'mixed-unitary') ||
    !integer(budgetDenominator, 1, 1_000_000_000_000) ||
    !integer(budgetNumerator, 0, 2 * budgetDenominator)
  )
    throw new RangeError('Invalid rational diamond budget');
  const r = evaluateSymmetryDistance(target, maxLocality),
    interval =
      mode === 'coherent' ? r.coherentDiamondFloorEnclosure : r.mixedUnitaryDiamondFloorEnclosure;
  const budget = BigInt(budgetNumerator) * BigInt(interval.denominator),
    d = BigInt(budgetDenominator);
  const lower = BigInt(interval.lowerNumerator) * d,
    upper = BigInt(interval.upperNumerator) * d;
  return {
    targetDigest: r.targetDigest,
    mode,
    budgetNumerator,
    budgetDenominator,
    floorScope: r.floorScope,
    interval,
    verdict:
      lower > budget
        ? ('impossible-under-declared-symmetry-class' as const)
        : upper <= budget
          ? r.floorScope === 'lower-bound-only'
            ? ('necessary-bound-does-not-rule-out' as const)
            : ('theorem-optimum-within-budget' as const)
          : ('enclosure-inconclusive' as const),
  };
}
