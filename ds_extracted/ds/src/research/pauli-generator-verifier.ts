/** Exact fixed-grid sparse Pauli generator propagation for rational and Clifford+T rotations.
 * Inspired by arXiv:2612.13462v1, theorem IV.1 and eqs 11–17.
 */
import { createHash } from 'node:crypto';
export interface RationalPauliRotation {
  /** R_P(theta)=exp(-i theta P/2); this describes its conjugation exactly. */
  readonly pauli: string;
  readonly cosineNumerator: number;
  readonly sineNumerator: number;
  readonly denominator: number;
}
export interface CliffordTPauliRotation {
  readonly pauli: string;
  /** theta is this integer times pi/4 in R_P(theta). */
  readonly eighthTurns: number;
}
export type PauliVerificationRotation = RationalPauliRotation | CliffordTPauliRotation;
export interface PauliGeneratorVerificationRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly reference: readonly PauliVerificationRotation[];
  readonly candidate: readonly PauliVerificationRotation[];
  readonly toleranceNumerator: number;
  readonly toleranceDenominator: number;
  readonly maxTerms?: number;
  readonly maxWork?: number;
}
export interface PauliGeneratorMismatch {
  readonly generator: string;
  /** Exact interval for half the generator mismatch, denominator shared by report. */
  readonly lowerNumerator: string;
  readonly upperNumerator: string;
  readonly referenceErrorGridUnits: string;
  readonly candidateErrorGridUnits: string;
  readonly referenceTerms: number;
  readonly candidateTerms: number;
}
export interface PauliGeneratorVerificationReport {
  readonly modelDigest: string;
  readonly status: 'accepted' | 'rejected' | 'inconclusive';
  readonly reason: 'complete-bounds' | 'early-rejection' | 'budget-exhausted';
  readonly lowerNumerator: string;
  readonly upperNumerator: string;
  readonly denominator: string;
  readonly generators: readonly PauliGeneratorMismatch[];
  readonly generatorCount: number;
  readonly workUnits: number;
  readonly quantumAdvantageClaimAllowed: false;
}
const GRID = 1n << 60n,
  DEN = 4n * GRID * GRID;
const MAX_WORK = 2_000_000,
  MAX_TERMS = 4096;
type Coefficients = Map<string, bigint>;
interface Rotation {
  pauli: string;
  c: bigint;
  s: bigint;
  d: bigint;
  irrational: boolean;
  identity: string;
}
interface Propagated {
  coefficients: Coefficients;
  error: bigint;
}
class WorkExhausted extends Error {}
function abs(x: bigint) {
  return x < 0n ? -x : x;
}
function min(a: bigint, b: bigint) {
  return a < b ? a : b;
}
function max(a: bigint, b: bigint) {
  return a > b ? a : b;
}
function sqrtFloor(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}
function plus(map: Coefficients, key: string, value: bigint) {
  if (value !== 0n) map.set(key, (map.get(key) ?? 0n) + value);
}
// P Q = i^phase * product. Only odd phases branch.
const ORDER = 'XYZ';
function multiply(p: string, q: string): { product: string; phase: number } {
  let phase = 0,
    product = '';
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!,
      b = q[i]!;
    if (a === 'I') product += b;
    else if (b === 'I') product += a;
    else if (a === b) product += 'I';
    else {
      const ai = ORDER.indexOf(a),
        bi = ORDER.indexOf(b);
      phase += (ai + 1) % 3 === bi ? 1 : 3;
      product += ORDER[3 - ai - bi]!;
    }
  }
  return { product, phase: phase % 4 };
}
function prepareRotation(r: PauliVerificationRotation, n: number): Rotation {
  if (typeof r.pauli !== 'string' || r.pauli.length !== n || !/^[IXYZ]+$/.test(r.pauli))
    throw new RangeError('Invalid Pauli rotation axis');
  if ('eighthTurns' in r) {
    if (!Number.isSafeInteger(r.eighthTurns))
      throw new RangeError('Invalid Clifford+T eighth-turn count');
    const k = ((r.eighthTurns % 8) + 8) % 8,
      irrational = k % 2 === 1;
    // sqrt(1/2) bracket on the exact integer grid: [root,root+1]/GRID.
    const root = sqrtFloor((GRID * GRID) / 2n);
    const c = [GRID, root, 0n, -root, -GRID, -root, 0n, root][k]!;
    const sn = [0n, root, GRID, root, 0n, -root, -GRID, -root][k]!;
    return { pauli: r.pauli, c, s: sn, d: GRID, irrational, identity: 'eighth-turn:' + String(k) };
  }
  if (
    !Number.isSafeInteger(r.cosineNumerator) ||
    !Number.isSafeInteger(r.sineNumerator) ||
    !Number.isSafeInteger(r.denominator) ||
    r.denominator <= 0
  )
    throw new RangeError('Invalid rational Pauli rotation');
  const c = BigInt(r.cosineNumerator),
    s = BigInt(r.sineNumerator),
    d = BigInt(r.denominator);
  if (c * c + s * s !== d * d)
    throw new RangeError('Rational rotation does not have exact unit norm');
  return { pauli: r.pauli, c, s, d, irrational: false, identity: `rational:${c}:${s}:${d}` };
}
function generator(n: number, index: number): string {
  const q = Math.floor(index / 2);
  return 'I'.repeat(q) + (index % 2 === 0 ? 'X' : 'Z') + 'I'.repeat(n - q - 1);
}
function propagate(
  g: string,
  circuit: readonly Rotation[],
  maxTerms: number,
  tick: () => void,
): Propagated {
  let coefficients: Coefficients = new Map([[g, GRID]]),
    error = 0n;
  for (let k = circuit.length - 1; k >= 0; k--) {
    const r = circuit[k]!,
      next: Coefficients = new Map();
    for (const [word, amplitude] of coefficients) {
      tick();
      const { product, phase } = multiply(r.pauli, word);
      if (phase % 2 === 0) plus(next, word, amplitude * r.d);
      else {
        if (r.irrational) error += 2n * ((abs(amplitude) + GRID - 1n) / GRID);
        // Two coefficient factors differ from exact sqrt(1/2) by <1/GRID.
        plus(next, word, amplitude * r.c);
        // R† Q R = cos(theta)Q + i sin(theta) P Q.
        plus(next, product, amplitude * r.s * (phase === 1 ? -1n : 1n));
      }
    }
    const rounded: Coefficients = new Map();
    for (const [word, n] of next) {
      tick();
      const q = n / r.d;
      if (n % r.d !== 0n) error += 1n; // per-coordinate error < one grid unit
      if (q !== 0n) rounded.set(word, q);
    }
    if (rounded.size > maxTerms) {
      const ordered = [...rounded].sort(([ka, a], [kb, b]) =>
        abs(a) > abs(b) ? -1 : abs(a) < abs(b) ? 1 : ka < kb ? -1 : ka > kb ? 1 : 0,
      );
      for (const [key, value] of ordered.slice(maxTerms)) {
        error += abs(value); // L1 upper bound on the discarded L2 norm
        rounded.delete(key);
      }
    }
    coefficients = rounded;
  }
  return { coefficients, error };
}
/** Each propagation step uses exact integer arithmetic; rounding and truncation
 * are charged conservatively to an L2 error radius by the L1 triangle bound.
 * No transcendental floating point estimates or unconstrained external solver
 * claims are used to accept. Scope is unitary Pauli-product rotations with
 * rational conjugation coefficients or integer eighth-turns (Clifford+T).
 * Irrational sqrt(1/2) coefficients have exact integer-grid error brackets.
 */
export function verifyPauliGeneratorCircuits(
  request: PauliGeneratorVerificationRequest,
): PauliGeneratorVerificationReport {
  const { contextId, qubits, reference, candidate, toleranceNumerator, toleranceDenominator } =
    request;
  const maxTerms = request.maxTerms ?? MAX_TERMS,
    maxWork = request.maxWork ?? MAX_WORK;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(qubits) ||
    qubits < 1 ||
    qubits > 128 ||
    reference.length > 8192 ||
    candidate.length > 8192 ||
    !Number.isSafeInteger(toleranceNumerator) ||
    toleranceNumerator < 0 ||
    !Number.isSafeInteger(toleranceDenominator) ||
    toleranceDenominator <= 0 ||
    toleranceNumerator > toleranceDenominator ||
    !Number.isSafeInteger(maxTerms) ||
    maxTerms < 1 ||
    maxTerms > MAX_TERMS ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > MAX_WORK
  )
    throw new RangeError('Invalid bounded Pauli generator verification request');
  const u = reference.map((r) => prepareRotation(r, qubits)),
    v = candidate.map((r) => prepareRotation(r, qubits));
  const normalized = (c: readonly Rotation[]) => c.map((r) => [r.pauli, r.identity]);
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({ contextId, qubits, reference: normalized(u), candidate: normalized(v) }),
    )
    .digest('hex');
  const tolNum = BigInt(toleranceNumerator),
    tolDen = BigInt(toleranceDenominator);
  let workUnits = 0,
    lower = 0n,
    upper = 0n;
  const generators: PauliGeneratorMismatch[] = [];
  function tick() {
    if (++workUnits > maxWork) throw new WorkExhausted();
  }
  function report(
    status: PauliGeneratorVerificationReport['status'],
    reason: PauliGeneratorVerificationReport['reason'],
    complete: boolean,
  ): PauliGeneratorVerificationReport {
    return {
      modelDigest,
      status,
      reason,
      lowerNumerator: lower.toString(),
      upperNumerator: (complete ? min(DEN, upper) : DEN).toString(),
      denominator: DEN.toString(),
      generators,
      generatorCount: 2 * qubits,
      workUnits,
      quantumAdvantageClaimAllowed: false,
    };
  }
  try {
    for (let j = 0; j < 2 * qubits; j++) {
      const g = generator(qubits, j),
        a = propagate(g, u, maxTerms, tick),
        b = propagate(g, v, maxTerms, tick);
      let square = 0n;
      for (const [word, x] of a.coefficients) {
        tick();
        const d = x - (b.coefficients.get(word) ?? 0n);
        square += d * d;
      }
      for (const [word, y] of b.coefficients)
        if (!a.coefficients.has(word)) {
          tick();
          square += y * y;
        }
      const floor = sqrtFloor(square),
        ceiling = floor * floor === square ? floor : floor + 1n;
      const delta = a.error + b.error;
      const l = max(0n, floor - delta),
        h = min(2n * GRID, ceiling + delta);
      const lo = l * l,
        hi = h * h;
      if (lo > hi) throw new Error('Propagation error bound is inconsistent');
      lower = max(lower, lo);
      upper += hi;
      generators.push({
        generator: g,
        lowerNumerator: lo.toString(),
        upperNumerator: hi.toString(),
        referenceErrorGridUnits: a.error.toString(),
        candidateErrorGridUnits: b.error.toString(),
        referenceTerms: a.coefficients.size,
        candidateTerms: b.coefficients.size,
      });
      if (lower * tolDen > tolNum * DEN)
        return report('rejected', 'early-rejection', generators.length === 2 * qubits);
    }
  } catch (err) {
    if (err instanceof WorkExhausted) return report('inconclusive', 'budget-exhausted', false);
    throw err;
  }
  return report(
    min(DEN, upper) * tolDen <= tolNum * DEN ? 'accepted' : 'inconclusive',
    'complete-bounds',
    true,
  );
}

export interface PauliCompilerCandidate {
  readonly id: string;
  readonly rotations: readonly PauliVerificationRotation[];
}
export interface PauliCompilerSelectionRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly reference: readonly PauliVerificationRotation[];
  readonly candidates: readonly PauliCompilerCandidate[];
  readonly toleranceNumerator: number;
  readonly toleranceDenominator: number;
  readonly maxTerms?: number;
  /** Total verifier work shared across all candidates, not a per-candidate cap. */
  readonly maxWork?: number;
}
export interface PauliCompilerCandidateDecision {
  readonly id: string;
  readonly rotationCount: number;
  readonly verification: PauliGeneratorVerificationReport | null;
  readonly reason: 'verified' | 'not-within-tolerance' | 'inconclusive' | 'budget-exhausted';
}
export interface PauliCompilerSelectionReport {
  readonly selectedCandidateId: string | null;
  readonly referenceRotationCount: number;
  readonly selectedRotationCount: number;
  readonly candidates: readonly PauliCompilerCandidateDecision[];
  readonly workUnits: number;
  readonly quantumAdvantageClaimAllowed: false;
}
/** Verification-guided selection, minimizing the actual supplied rotation count
 * only. Keep the exact reference if no strictly smaller candidate is certified
 * inside tolerance. All candidates share a deterministic total work cap;
 * missing evidence is not a promotion decision. */
export function selectVerifiedPauliCompilerCandidate(
  q: PauliCompilerSelectionRequest,
): PauliCompilerSelectionReport {
  const budget = q.maxWork ?? MAX_WORK;
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > MAX_WORK || q.candidates.length > 64)
    throw new RangeError('Invalid compiler candidate work budget');
  const ids = new Set<string>();
  for (const item of q.candidates) {
    if (typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id))
      throw new RangeError('Invalid or duplicate compiler candidate ID');
    ids.add(item.id);
  }
  // Validate even an empty candidate set through the same compiler model checks.
  const base = {
    contextId: q.contextId,
    qubits: q.qubits,
    reference: q.reference,
    toleranceNumerator: q.toleranceNumerator,
    toleranceDenominator: q.toleranceDenominator,
    ...(q.maxTerms === undefined ? {} : { maxTerms: q.maxTerms }),
  };
  if (q.candidates.length === 0)
    verifyPauliGeneratorCircuits({ ...base, candidate: [], maxWork: 1 });
  let workUnits = 0,
    selectedCandidateId: string | null = null,
    selectedRotationCount = q.reference.length;
  const candidates: PauliCompilerCandidateDecision[] = [];
  for (const item of q.candidates) {
    const remaining = budget - workUnits,
      rotationCount = item.rotations.length;
    if (remaining <= 0) {
      candidates.push({
        id: item.id,
        rotationCount,
        verification: null,
        reason: 'budget-exhausted',
      });
      continue;
    }
    const verification = verifyPauliGeneratorCircuits({
      ...base,
      candidate: item.rotations,
      maxWork: remaining,
    });
    workUnits += Math.min(remaining, verification.workUnits);
    const reason =
      verification.status === 'accepted'
        ? 'verified'
        : verification.status === 'rejected'
          ? 'not-within-tolerance'
          : verification.reason === 'budget-exhausted'
            ? 'budget-exhausted'
            : 'inconclusive';
    candidates.push({ id: item.id, rotationCount, verification, reason });
    if (verification.status === 'accepted' && rotationCount < selectedRotationCount) {
      selectedCandidateId = item.id;
      selectedRotationCount = rotationCount;
    }
  }
  return {
    selectedCandidateId,
    referenceRotationCount: q.reference.length,
    selectedRotationCount,
    candidates,
    workUnits,
    quantumAdvantageClaimAllowed: false,
  };
}
