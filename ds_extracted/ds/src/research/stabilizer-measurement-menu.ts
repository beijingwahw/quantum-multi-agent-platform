import { createHash } from 'node:crypto';
export interface StabilizerMeasurementMenuRequest {
  readonly qubits: number;
  /** Exact signed coefficients in a common observable unit. Identity is a known offset. */
  readonly observable: ReadonlyArray<{ readonly pauli: string; readonly coefficient: number }>;
  /** Finite declared projective stabilizer bases (n independent commuting Hermitian generators). */
  readonly settings: ReadonlyArray<{ readonly id: string; readonly generators: readonly string[] }>;
  readonly epsilon: { readonly numerator: number; readonly denominator: number };
}
type Pauli = 'I' | 'X' | 'Y' | 'Z';
const safe = (v: number) => Number.isSafeInteger(v) && v >= 0;
const abs = (v: bigint) => (v < 0n ? -v : v);
const id = (v: string) => typeof v === 'string' && v.trim().length > 0;
const table: Record<Pauli, Record<Pauli, readonly [Pauli, number]>> = {
  I: { I: ['I', 0], X: ['X', 0], Y: ['Y', 0], Z: ['Z', 0] },
  X: { I: ['X', 0], X: ['I', 0], Y: ['Z', 1], Z: ['Y', 3] },
  Y: { I: ['Y', 0], X: ['Z', 3], Y: ['I', 0], Z: ['X', 1] },
  Z: { I: ['Z', 0], X: ['Y', 1], Y: ['X', 3], Z: ['I', 0] },
};
function multiply(a: string, b: string) {
  let word = '',
    phase = 0;
  for (let q = 0; q < a.length; q++) {
    const [p, e] = table[a[q] as Pauli][b[q] as Pauli];
    word += p;
    phase = (phase + e) % 4;
  }
  return { word, phase };
}
/** Exact ordered subgroup character basis, shared with diagonal reconstruction. */
export function buildStabilizerMeasurementSubgroup(n: number, generators: readonly string[]) {
  if (
    !safe(n) ||
    n < 1 ||
    n > 12 ||
    generators.length !== n ||
    generators.some((p) => !validWord(p, n) || p === 'I'.repeat(n))
  )
    throw new RangeError('Invalid stabilizer basis generators');
  const I = 'I'.repeat(n),
    subgroup = [{ word: I, sign: 1n }],
    members = new Set([I]);
  for (const g of generators) {
    const previous = [...subgroup];
    for (const v of previous) {
      const p = multiply(v.word, g);
      if (p.phase % 2 !== 0 || members.has(p.word))
        throw new RangeError('Stabilizer basis generators must commute and be independent');
      members.add(p.word);
      subgroup.push({ word: p.word, sign: v.sign * (p.phase === 0 ? 1n : -1n) });
    }
  }
  return subgroup;
}
export function exactWalshTransform(values: readonly bigint[]): bigint[] {
  const diag = [...values],
    N = diag.length;
  if (N < 1 || N > 4096 || (N & (N - 1)) !== 0) throw new RangeError('Invalid Walsh table length');
  for (let width = 1; width < N; width *= 2)
    for (let i = 0; i < N; i += 2 * width)
      for (let j = 0; j < width; j++) {
        const x = diag[i + j]!,
          y = diag[i + j + width]!;
        diag[i + j] = x + y;
        diag[i + j + width] = x - y;
      }
  return diag;
}
function ceil(n: bigint, d: bigint) {
  return (n + d - 1n) / d;
}
function validWord(w: unknown, n: number): w is string {
  return typeof w === 'string' && w.length === n && !/[^IXYZ]/.test(w);
}
/** Motivated by arXiv:2407.19499v3 Sec. V. For a FINITE declared
 * menu of complete stabilizer-basis measurements, compute exact diagonal
 * visibility and mean-square visibility by Pauli subgroup character
 * transforms. The explicit two-state chi-square/Pinsker lower bound
 * holds for adaptive single-copy menu use; it does not cover continuous
 * ansatz families, coherent multi-copy access, or measurement outside the menu. */
export function certifyStabilizerMeasurementMenu(r: StabilizerMeasurementMenuRequest) {
  const n = r.qubits,
    e = r.epsilon;
  if (
    !safe(n) ||
    n < 1 ||
    n > 12 ||
    r.observable.length < 1 ||
    r.observable.length > 4096 ||
    r.settings.length < 1 ||
    r.settings.length * n * 2 ** n > 2_000_000 ||
    !safe(e.numerator) ||
    !safe(e.denominator) ||
    e.numerator === 0 ||
    e.denominator === 0
  )
    throw new RangeError('Invalid bounded stabilizer measurement menu');
  const N = 2 ** n,
    I = 'I'.repeat(n),
    terms = new Map<string, bigint>();
  let offset = 0n;
  const seen = new Set<string>();
  for (const t of r.observable) {
    if (!validWord(t.pauli, n) || !Number.isSafeInteger(t.coefficient) || seen.has(t.pauli))
      throw new RangeError('Invalid or duplicate observable term');
    seen.add(t.pauli);
    const c = BigInt(t.coefficient);
    if (t.pauli === I) offset = c;
    else if (c !== 0n) terms.set(t.pauli, c);
  }
  const sumSq = [...terms.values()].reduce((a, b) => a + b * b, 0n);
  const l1 = [...terms.values()].reduce((a, b) => a + abs(b), 0n);
  const seenSettings = new Set<string>(),
    union = new Set<string>();
  let delta = 0n,
    maxMeanSq = 0n;
  const reports = [];
  for (const setting of r.settings) {
    if (
      !id(setting.id) ||
      seenSettings.has(setting.id) ||
      setting.generators.length !== n ||
      setting.generators.some((p) => !validWord(p, n) || p === I)
    )
      throw new RangeError('Invalid stabilizer basis identity/generators');
    seenSettings.add(setting.id);
    const subgroup = buildStabilizerMeasurementSubgroup(n, setting.generators);
    const diag = new Array<bigint>(N).fill(0n);
    let visible = 0,
      meanSq = 0n;
    for (const [mask, v] of subgroup.entries()) {
      const c = terms.get(v.word);
      if (c !== undefined) {
        diag[mask] = c * v.sign;
        meanSq += c * c;
        visible++;
        union.add(v.word);
      }
    }
    const spectrum = exactWalshTransform(diag);
    let peak = 0n,
      observedSq = 0n;
    for (const d of spectrum) {
      if (abs(d) > peak) peak = abs(d);
      observedSq += d * d;
    }
    if (observedSq !== BigInt(N) * meanSq)
      throw new Error('Stabilizer character Parseval invariant failed');
    if (peak * peak > delta) delta = peak * peak;
    if (meanSq > maxMeanSq) maxMeanSq = meanSq;
    reports.push({
      id: setting.id,
      visibleTerms: visible,
      maxAbsDiagonal: peak.toString(),
      meanSquareDiagonal: meanSq.toString(),
    });
  }
  const invisible = [...terms]
    .filter(([w]) => !union.has(w))
    .sort((a, b) =>
      abs(a[1]) > abs(b[1]) ? -1 : abs(a[1]) < abs(b[1]) ? 1 : a[0] < b[0] ? -1 : 1,
    );
  const epsN = BigInt(e.numerator),
    epsD = BigInt(e.denominator);
  const impossible = invisible.find(([, c]) => abs(c) * epsD > epsN);
  // rho_±=(I±a H0)/D with a=2epsilon/sum h². Require a||H0||<=1/2 by L1.
  // Each basis P±(b)=(1±a d_b)/D: per-step KL <= chi² <= 8a² mean(d_b²).
  // Adaptive chain rule + Pinsker gives TV² <= 4T a² Smax. Success >=2/3 => TV>=1/3.
  const aN = 2n * epsN,
    aD = epsD * sumSq;
  const admitted = sumSq > 0n && 2n * aN * l1 <= aD;
  const status =
    sumSq === 0n
      ? ('constant-known' as const)
      : impossible
        ? ('invisible-observable-witness' as const)
        : admitted && maxMeanSq > 0n
          ? ('finite-menu-copy-lower-bound' as const)
          : ('perturbation-not-admitted' as const);
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    qubits: n,
    identityOffset: offset.toString(),
    tracelessHilbertSchmidtSquaredPerDimension: sumSq.toString(),
    normUpper: l1.toString(),
    deltaMenu: delta.toString(),
    maxMeanSquareDiagonal: maxMeanSq.toString(),
    settings: reports,
    invisibleTerms: invisible.map(([w, c]) => ({ pauli: w, coefficient: c.toString() })),
    status,
    impossibleWitness: impossible
      ? {
          pauli: impossible[0],
          coefficient: impossible[1].toString(),
          states: '(I±P)/2^n' as const,
        }
      : null,
    perturbation: admitted ? { numerator: aN.toString(), denominator: aD.toString() } : null,
    copiesLowerBound:
      status === 'constant-known'
        ? '0'
        : status === 'finite-menu-copy-lower-bound'
          ? ceil(aD * aD, 36n * aN * aN * maxMeanSq).toString()
          : null,
    peakOnlyCopiesLowerBound:
      status === 'finite-menu-copy-lower-bound'
        ? ceil(aD * aD, 36n * aN * aN * delta).toString()
        : null,
    scope:
      'finite-declared-stabilizer-menu-adaptive-single-copy-only-not-unrestricted-ansatz' as const,
  };
}
