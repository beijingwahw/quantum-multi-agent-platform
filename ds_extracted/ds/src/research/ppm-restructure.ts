/** Exact signed-Pauli measurement generator recombination (not rotation fusion). */
import { createHash } from 'node:crypto';
export interface SignedMeasurementPauli {
  readonly word: string;
  readonly sign: 1 | -1;
}
export interface PpmRowOperation {
  readonly target: number;
  readonly source: number;
}
export interface PpmRestructureRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly generators: readonly SignedMeasurementPauli[];
  readonly maxIterations?: number;
  readonly maxWork?: number;
}
export interface PpmRestructureReport {
  readonly modelDigest: string;
  readonly generators: readonly SignedMeasurementPauli[];
  readonly forwardRows: readonly string[];
  readonly inverseRows: readonly string[];
  readonly operations: readonly PpmRowOperation[];
  readonly originalWeight: number;
  readonly finalWeight: number;
  readonly searchWork: number;
  readonly budgetExhausted: boolean;
  readonly quantumAdvantageClaimAllowed: false;
}
const ORDER = 'XYZ',
  MAX_WORK = 5_000_000;
function weight(p: SignedMeasurementPauli) {
  return [...p.word].filter((x) => x !== 'I').length;
}
function multiply(a: SignedMeasurementPauli, b: SignedMeasurementPauli): SignedMeasurementPauli {
  let phase = 0,
    word = '';
  for (let i = 0; i < a.word.length; i++) {
    const x = a.word[i]!,
      y = b.word[i]!;
    if (x === 'I') word += y;
    else if (y === 'I') word += x;
    else if (x === y) word += 'I';
    else {
      const u = ORDER.indexOf(x),
        v = ORDER.indexOf(y);
      phase += (u + 1) % 3 === v ? 1 : 3;
      word += ORDER[3 - u - v]!;
    }
  }
  if (phase % 2) throw new RangeError('Anticommuting Pauli generators cannot be jointly measured');
  return { word, sign: a.sign * b.sign * (phase % 4 === 0 ? 1 : -1) === 1 ? 1 : -1 };
}
function signedPauli(value: unknown, n: number): value is SignedMeasurementPauli {
  if (typeof value !== 'object' || value === null) return false;
  const p = value as { word?: unknown; sign?: unknown };
  return (
    typeof p.word === 'string' &&
    p.word.length === n &&
    /^[IXYZ]+$/.test(p.word) &&
    (p.sign === 1 || p.sign === -1)
  );
}
function prepare(q: PpmRestructureRequest) {
  const k = q.generators.length,
    n = q.qubits,
    limit = q.maxIterations ?? 256,
    maxWork = q.maxWork ?? MAX_WORK;
  if (
    typeof q.contextId !== 'string' ||
    !q.contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    k < 1 ||
    k > 64 ||
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > 256 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > MAX_WORK
  )
    throw new RangeError('Invalid bounded PPM basis');
  for (const p of q.generators)
    if (!signedPauli(p, n)) throw new RangeError('Invalid signed Pauli generator');
  for (let i = 0; i < k; i++)
    for (let j = 0; j < i; j++) multiply(q.generators[i]!, q.generators[j]!);
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId: q.contextId,
        qubits: n,
        generators: q.generators.map((p) => [p.word, p.sign]),
      }),
    )
    .digest('hex');
  return { k, n, limit, maxWork, modelDigest };
}
function row(mask: bigint, k: number) {
  return Array.from({ length: k }, (_, i) => (mask & (1n << BigInt(i)) ? '1' : '0')).join('');
}
function transformRows(k: number, ops: readonly PpmRowOperation[]): bigint[] {
  const rows = Array.from({ length: k }, (_, i) => 1n << BigInt(i));
  for (const op of ops) rows[op.target] = rows[op.target]! ^ rows[op.source]!;
  return rows;
}
function apply(q: PpmRestructureRequest, ops: readonly PpmRowOperation[]) {
  const rows = q.generators.map((p) => ({ ...p }));
  for (const op of ops) rows[op.target] = multiply(rows[op.target]!, rows[op.source]!);
  return rows;
}
function validOperation(value: unknown, k: number): value is PpmRowOperation {
  if (typeof value !== 'object' || value === null) return false;
  const op = value as { target?: unknown; source?: unknown };
  return (
    typeof op.target === 'number' &&
    typeof op.source === 'number' &&
    Number.isSafeInteger(op.target) &&
    Number.isSafeInteger(op.source) &&
    op.target >= 0 &&
    op.target < k &&
    op.source >= 0 &&
    op.source < k &&
    op.target !== op.source
  );
}
function operationList(value: unknown, k: number): value is readonly PpmRowOperation[] {
  return Array.isArray(value) && Array.from(value).every((op: unknown) => validOperation(op, k));
}
function generatorList(value: unknown, n: number): value is readonly SignedMeasurementPauli[] {
  return Array.isArray(value) && Array.from(value).every((p: unknown) => signedPauli(p, n));
}
function stringList(value: unknown, k: number): value is readonly string[] {
  return (
    Array.isArray(value) &&
    Array.from(value).every(
      (s: unknown) => typeof s === 'string' && s.length === k && /^[01]+$/.test(s),
    )
  );
}
/** Check the reversible signed operator and outcome witness, without trusting the optimizer. */
export function verifyPpmRestructure(q: PpmRestructureRequest, r: PpmRestructureReport): boolean {
  const { k, n, limit, maxWork, modelDigest } = prepare(q),
    advantage: unknown = r.quantumAdvantageClaimAllowed;
  if (
    r.modelDigest !== modelDigest ||
    advantage !== false ||
    !operationList(r.operations, k) ||
    r.operations.length > limit ||
    !generatorList(r.generators, n) ||
    r.generators.length !== k ||
    !stringList(r.forwardRows, k) ||
    r.forwardRows.length !== k ||
    !stringList(r.inverseRows, k) ||
    r.inverseRows.length !== k ||
    !Number.isSafeInteger(r.searchWork) ||
    r.searchWork < 0 ||
    r.searchWork > maxWork ||
    typeof r.budgetExhausted !== 'boolean'
  )
    return false;
  const actual = apply(q, r.operations),
    fwd = transformRows(k, r.operations),
    inv = transformRows(k, [...r.operations].reverse());
  if (
    actual.some((p, i) => p.word !== r.generators[i]!.word || p.sign !== r.generators[i]!.sign) ||
    fwd.some((m, i) => row(m, k) !== r.forwardRows[i]) ||
    inv.some((m, i) => row(m, k) !== r.inverseRows[i])
  )
    return false;
  return (
    r.originalWeight === q.generators.reduce((sum, p) => sum + weight(p), 0) &&
    r.finalWeight === actual.reduce((sum, p) => sum + weight(p), 0) &&
    r.finalWeight <= r.originalWeight
  );
}
/** Given signed measurement operators, row replacement P_i <- P_i P_j is
 * reversible by applying the same operation again. The exact signs matter:
 * XX*ZZ=-YY; dropping that sign flips decoded measurement outcomes.
 * This concerns joint commuting measurement projectors and classical outcomes,
 * not replacement of non-Clifford rotations by their products. Greedy support
 * reduction is not a global optimum or a physical surgery cost estimate.
 */
export function restructureCommutingPpm(q: PpmRestructureRequest): PpmRestructureReport {
  const { k, n, limit, maxWork, modelDigest } = prepare(q),
    generators = q.generators.map((p) => ({ ...p })),
    operations: PpmRowOperation[] = [];
  let searchWork = 0;
  function best() {
    const cost = k * (k - 1) * n;
    if (searchWork + cost > maxWork) return null;
    searchWork += cost;
    let gain = 0,
      target = -1,
      source = -1;
    for (let i = 0; i < k; i++)
      for (let j = 0; j < k; j++)
        if (i !== j) {
          const g = weight(generators[i]!) - weight(multiply(generators[i]!, generators[j]!));
          if (g > gain) {
            gain = g;
            target = i;
            source = j;
          }
        }
    return { target, source, gain };
  }
  let next = best();
  while (next !== null && next.gain > 0 && operations.length < limit) {
    generators[next.target] = multiply(generators[next.target]!, generators[next.source]!);
    operations.push({ target: next.target, source: next.source });
    next = best();
  }
  const result: PpmRestructureReport = {
    modelDigest,
    generators,
    operations,
    forwardRows: transformRows(k, operations).map((m) => row(m, k)),
    inverseRows: transformRows(k, [...operations].reverse()).map((m) => row(m, k)),
    originalWeight: q.generators.reduce((sum, p) => sum + weight(p), 0),
    finalWeight: generators.reduce((sum, p) => sum + weight(p), 0),
    searchWork,
    budgetExhausted: next === null || next.gain > 0,
    quantumAdvantageClaimAllowed: false,
  };
  if (!verifyPpmRestructure(q, result)) throw new Error('PPM restructure witness mismatch');
  return result;
}
function vector(p: SignedMeasurementPauli): bigint {
  let value = 0n;
  for (let i = 0; i < p.word.length; i++) {
    const c = p.word[i]!;
    if (c === 'X' || c === 'Y') value |= 1n << BigInt(i);
    if (c === 'Z' || c === 'Y') value |= 1n << BigInt(i + p.word.length);
  }
  return value;
}
/** Exact signed dependency consistency by elimination, including identity rows.
 * For commuting Paulis, a character assignment is physically admissible iff
 * the assigned outcomes respect every signed identity relation in the group.
 */
function consistent(
  generators: readonly SignedMeasurementPauli[],
  outcomes: ReadonlyArray<1 | -1>,
): boolean {
  const pivots = new Map<number, { p: SignedMeasurementPauli; v: bigint; outcome: 1 | -1 }>();
  for (let i = 0; i < generators.length; i++) {
    let p = generators[i]!,
      v = vector(p),
      outcome = outcomes[i]!;
    while (v !== 0n) {
      const pivot = v.toString(2).length - 1,
        previous = pivots.get(pivot);
      if (!previous) {
        pivots.set(pivot, { p, v, outcome });
        break;
      }
      p = multiply(p, previous.p);
      v ^= previous.v;
      outcome = outcome === previous.outcome ? 1 : -1;
    }
    if (v === 0n && p.sign !== outcome) return false;
  }
  return true;
}
/** Convert physically consistent outcomes of the signed transformed generators
 * back to originals. The inverse parity map is independent of the state. */
export function decodePpmOriginalOutcomes(
  q: PpmRestructureRequest,
  r: PpmRestructureReport,
  outcomes: ReadonlyArray<1 | -1>,
): ReadonlyArray<1 | -1> {
  if (
    !verifyPpmRestructure(q, r) ||
    outcomes.length !== q.generators.length ||
    Array.from(outcomes).some((x: unknown) => x !== 1 && x !== -1) ||
    !consistent(r.generators, outcomes)
  )
    throw new RangeError('Invalid or inconsistent PPM outcome decode witness');
  const decoded = r.inverseRows.map((bits) =>
    [...bits].reduce<number>((p, b, i) => (b === '1' ? p * outcomes[i]! : p), 1) === 1 ? 1 : -1,
  );
  if (!consistent(q.generators, decoded)) throw new Error('PPM inverse outcome relation violated');
  return decoded;
}
