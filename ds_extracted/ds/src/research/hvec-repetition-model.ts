import { createHash } from 'node:crypto';

export interface HvecPauliSite {
  readonly id: string;
  readonly i: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly denominator: number;
}
export interface HvecRepetitionRequest {
  readonly sites: readonly HvecPauliSite[];
  readonly phaseCorrection: boolean;
  readonly maxDenominatorBits: number;
}
export interface HvecCorrelatedRepetitionRequest {
  readonly siteIds: readonly string[];
  /** Complete categorical distribution; weights are exact relative masses. */
  readonly outcomes: ReadonlyArray<{ readonly pauliWord: string; readonly weight: number }>;
  readonly phaseCorrection: boolean;
  readonly maxDenominatorBits: number;
}
const safe = (n: number) => Number.isSafeInteger(n) && n >= 0;
const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return abs(a);
}
function ratio(n: bigint, d: bigint) {
  if (d <= 0n) throw new RangeError('Invalid signed H-VEC ratio denominator');
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
/** Independent heterogeneous Pauli sites, ideal syndrome extraction and
 * controlled-H conjugation, odd bit-flip repetition code.
 * arXiv:2510.05008v4 App. B/C.2. The off-diagonal interference is
 * a SIGNED map, not physical postselection or a positive logical channel.
 * x=z gives pure I/Y terms; x xor z=all-ones gives an X/Z cross-map.
 * For correctable pure Y support use identity; for its complement use
 * logical Y conjugation with the actual ancilla and optional syndrome phase.
 * The remaining X/Z cross-map exchanges logical X and Z components.
 */
export function evaluateHvecRepetition(r: HvecRepetitionRequest) {
  const n = r.sites.length;
  if (
    n < 1 ||
    n > 511 ||
    n % 2 === 0 ||
    typeof r.phaseCorrection !== 'boolean' ||
    !Number.isSafeInteger(r.maxDenominatorBits) ||
    r.maxDenominatorBits < 64 ||
    r.maxDenominatorBits > 32768 ||
    new Set(r.sites.map((s) => s.id)).size !== n
  )
    throw new RangeError('Invalid bounded odd H-VEC repetition model');
  let denominator = 1n,
    pure = [1n],
    cross = [1n],
    classical = [1n],
    phaseCharacter = 1n;
  function extend(a: bigint[], zero: bigint, one: bigint) {
    const result = new Array<bigint>(a.length + 1).fill(0n);
    for (let w = 0; w < a.length; w++) {
      result[w]! += a[w]! * zero;
      result[w + 1]! += a[w]! * one;
    }
    return result;
  }
  for (const s of r.sites) {
    if (
      typeof s.id !== 'string' ||
      !s.id.trim() ||
      ![s.i, s.x, s.y, s.z, s.denominator].every(safe) ||
      s.denominator === 0 ||
      BigInt(s.i) + BigInt(s.x) + BigInt(s.y) + BigInt(s.z) !== BigInt(s.denominator)
    )
      throw new RangeError('Invalid exact H-VEC site distribution');
    const I = BigInt(s.i),
      X = BigInt(s.x),
      Y = BigInt(s.y),
      Z = BigInt(s.z),
      D = BigInt(s.denominator);
    denominator *= D;
    if (denominator.toString(2).length > r.maxDenominatorBits)
      throw new RangeError('H-VEC rational denominator budget exceeded');
    pure = extend(pure, I, Y);
    cross = extend(cross, Z, X);
    classical = extend(classical, I + Z, X + Y);
    phaseCharacter *= D - 2n * (Y + Z);
  }
  const m = (n - 1) / 2;
  let signedIdentity = 0n,
    signedY = 0n,
    signedCross = 0n,
    correctableMass = 0n,
    remainingPureMass = 0n,
    crossMass = 0n,
    classicalBitFailure = 0n;
  for (let w = 0; w <= n; w++) {
    const k = Math.min(w, n - w),
      phase = r.phaseCorrection ? k : 0;
    const pureSign = (w + phase) % 2 === 0 ? 1n : -1n;
    const crossSign = (k + phase) % 2 === 0 ? 1n : -1n;
    if (w <= m) {
      signedIdentity += pure[w]! * pureSign;
      correctableMass += pure[w]!;
    } else {
      signedY += pure[w]! * pureSign;
      remainingPureMass += pure[w]!;
      classicalBitFailure += classical[w]!;
    }
    signedCross += cross[w]! * crossSign;
    crossMass += cross[w]!;
  }
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        sites: r.sites.map((s) => ({
          id: s.id,
          i: s.i,
          x: s.x,
          y: s.y,
          z: s.z,
          denominator: s.denominator,
        })),
        phaseCorrection: r.phaseCorrection,
        code: 'odd-bit-flip-repetition',
        assumption: 'independent-Pauli-ideal-circuit',
      }),
    )
    .digest('hex');
  return assembleHvec(
    {
      n,
      denominator,
      signedIdentity,
      signedY,
      signedCross,
      correctableMass,
      remainingPureMass,
      crossMass,
      classicalBitFailure,
      phaseCharacter,
    },
    r.phaseCorrection,
    modelDigest,
    'independent',
  );
}

interface HvecMassLedger {
  n: number;
  denominator: bigint;
  signedIdentity: bigint;
  signedY: bigint;
  signedCross: bigint;
  correctableMass: bigint;
  remainingPureMass: bigint;
  crossMass: bigint;
  classicalBitFailure: bigint;
  phaseCharacter: bigint;
}
function assembleHvec(
  l: HvecMassLedger,
  phaseCorrection: boolean,
  modelDigest: string,
  assumption: 'independent' | 'joint',
) {
  const {
    n,
    denominator,
    signedIdentity,
    signedY,
    signedCross,
    correctableMass,
    remainingPureMass,
    crossMass,
    classicalBitFailure,
    phaseCharacter,
  } = l;
  const normalizer = signedIdentity + signedY;
  const xz = signedIdentity - signedY;
  const retained = correctableMass + remainingPureMass + crossMass;
  if (retained > denominator || abs(normalizer) > retained || abs(signedCross) > crossMass)
    throw new Error('H-VEC signed mass invariant failed');
  // Rows and columns in [I,X,Y,Z] order; entries are trace-normalized
  // Pauli-transfer coefficients for the unnormalized signed estimator.
  const matrix = [
    [normalizer, 0n, 0n, 0n],
    [0n, xz, 0n, signedCross],
    [0n, 0n, normalizer, 0n],
    [0n, signedCross, 0n, xz],
  ];
  const positive = normalizer > 0n;
  const frac = (v: bigint) => ratio(v, denominator);
  return {
    modelDigest,
    distance: n,
    phaseCorrectionApplied: phaseCorrection,
    masses: {
      correctablePureY: frac(correctableMass),
      uncorrectablePureY: frac(remainingPureMass),
      logicalCross: frac(crossMass),
      filtered: frac(denominator - retained),
      retainedUpper: frac(retained),
    },
    signedCoefficients: {
      identity: frac(signedIdentity),
      logicalYConjugation: frac(signedY),
      xzCross: frac(signedCross),
    },
    signedNormalizer: frac(normalizer),
    status: positive
      ? ('positive-signed-normalizer' as const)
      : ('nonpositive-signed-normalizer' as const),
    pauliOrder: ['I', 'X', 'Y', 'Z'] as const,
    signedTransfer: matrix.map((row) => row.map(frac)),
    normalizedTransfer: positive ? matrix.map((row) => row.map((v) => ratio(v, normalizer))) : null,
    idealSquaredSamplingScale: positive
      ? ratio(denominator * denominator, normalizer * normalizer)
      : null,
    conservativePauliXZBiasUpper: positive
      ? ratio(abs(xz - normalizer) + abs(signedCross), normalizer)
      : null,
    // The ordinary repetition comparator has no protection against general
    // logical phase parity; this is parity, not probability of any Z event.
    classical: {
      bitMajorityFailure: frac(classicalBitFailure),
      logicalPhaseParityFailure: ratio(denominator - phaseCharacter, 2n * denominator),
    },
    resources: { dataQubits: n, controlQubits: 1, controlledHadamardGates: 2 * n },
    scope:
      assumption === 'independent'
        ? ('exact-independent-code-capacity-signed-observable-map-not-physical-error-correction' as const)
        : ('exact-declared-joint-code-capacity-signed-observable-map-not-physical-error-correction' as const),
  };
}

/** Exact categorical correlated model: the same H-VEC phase/syndrome
 * transfer is applied to each complete Pauli word, without factorization.
 * A joint word with incompatible branch syndromes is filtered, whereas
 * logical X/Z cross terms need not vanish even with equal site marginals. */
export function evaluateHvecCorrelatedRepetition(r: HvecCorrelatedRepetitionRequest) {
  const n = r.siteIds.length;
  if (
    n < 1 ||
    n > 511 ||
    n % 2 === 0 ||
    new Set(r.siteIds).size !== n ||
    r.siteIds.some((id) => typeof id !== 'string' || !id.trim()) ||
    r.outcomes.length < 1 ||
    r.outcomes.length * n > 2_000_000 ||
    typeof r.phaseCorrection !== 'boolean' ||
    !Number.isSafeInteger(r.maxDenominatorBits) ||
    r.maxDenominatorBits < 64 ||
    r.maxDenominatorBits > 32768
  )
    throw new RangeError('Invalid bounded correlated H-VEC model');
  const outcomes = [...r.outcomes].sort((a, b) =>
    a.pauliWord < b.pauliWord ? -1 : a.pauliWord > b.pauliWord ? 1 : 0,
  );
  const seen = new Set<string>();
  const ledger: HvecMassLedger = {
    n,
    denominator: 0n,
    signedIdentity: 0n,
    signedY: 0n,
    signedCross: 0n,
    correctableMass: 0n,
    remainingPureMass: 0n,
    crossMass: 0n,
    classicalBitFailure: 0n,
    phaseCharacter: 0n,
  };
  const marginals = Array.from({ length: n }, () => ({ I: 0n, X: 0n, Y: 0n, Z: 0n }));
  for (const o of outcomes) {
    if (
      typeof o.pauliWord !== 'string' ||
      o.pauliWord.length !== n ||
      /[^IXYZ]/.test(o.pauliWord) ||
      !safe(o.weight) ||
      seen.has(o.pauliWord)
    )
      throw new RangeError('Invalid or duplicate correlated Pauli outcome');
    seen.add(o.pauliWord);
    const w = BigInt(o.weight);
    ledger.denominator += w;
    let i = 0,
      x = 0,
      y = 0,
      z = 0;
    for (const [j, v] of Array.from(o.pauliWord).entries()) {
      if (v === 'I') i++;
      else if (v === 'X') x++;
      else if (v === 'Y') y++;
      else z++;
      marginals[j]![v as 'I' | 'X' | 'Y' | 'Z'] += w;
    }
    if (x + y > n / 2) ledger.classicalBitFailure += w;
    ledger.phaseCharacter += (y + z) % 2 === 0 ? w : -w;
    if (i + y === n) {
      const k = Math.min(y, n - y),
        sign = (y + (r.phaseCorrection ? k : 0)) % 2 === 0 ? 1n : -1n;
      if (y < n / 2) {
        ledger.correctableMass += w;
        ledger.signedIdentity += sign * w;
      } else {
        ledger.remainingPureMass += w;
        ledger.signedY += sign * w;
      }
    } else if (x + z === n) {
      const k = Math.min(x, n - x),
        sign = (k + (r.phaseCorrection ? k : 0)) % 2 === 0 ? 1n : -1n;
      ledger.crossMass += w;
      ledger.signedCross += sign * w;
    }
  }
  if (ledger.denominator === 0n || ledger.denominator.toString(2).length > r.maxDenominatorBits)
    throw new RangeError('Invalid correlated H-VEC total weight or rational budget');
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        siteIds: r.siteIds,
        outcomes: outcomes.map((o) => ({ pauliWord: o.pauliWord, weight: o.weight })),
        phaseCorrection: r.phaseCorrection,
        code: 'odd-bit-flip-repetition',
        assumption: 'declared-joint-Pauli-ideal-circuit',
      }),
    )
    .digest('hex');
  return {
    ...assembleHvec(ledger, r.phaseCorrection, modelDigest, 'joint'),
    siteMarginals: marginals.map((m, i) => ({
      id: r.siteIds[i]!,
      i: ratio(m.I, ledger.denominator),
      x: ratio(m.X, ledger.denominator),
      y: ratio(m.Y, ledger.denominator),
      z: ratio(m.Z, ledger.denominator),
    })),
  };
}
