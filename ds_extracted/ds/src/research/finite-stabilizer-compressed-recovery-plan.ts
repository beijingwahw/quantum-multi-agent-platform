import { createHash } from 'node:crypto';
import { compressFiniteSyndromeParities } from './finite-syndrome-parity-compression.js';
import { verifyFiniteSyndromeParityCompression } from './finite-syndrome-parity-compression-replay.js';
export interface FiniteStabilizerCompressedRecoveryRequest {
  readonly stabilizerGenerators: readonly string[];
  readonly logicalX: readonly string[];
  readonly logicalZ: readonly string[];
  readonly correctionRadius: number;
  readonly maximumEnumeratedErrors: number;
  readonly maximumParityRows: number;
  readonly maximumParityWork: number;
}
type Pauli = { x: number; z: number; phase: number };
const parity = (x: number) => {
  x ^= x >>> 16;
  x ^= x >>> 8;
  x ^= x >>> 4;
  return (0x6996 >>> (x & 15)) & 1;
};
const comm = (a: Pauli, b: Pauli) => parity((a.x & b.z) ^ (a.z & b.x));
const multiply = (a: Pauli, b: Pauli) => ({
  x: a.x ^ b.x,
  z: a.z ^ b.z,
  phase: (a.phase + b.phase + 2 * parity(a.z & b.x)) % 4,
});
const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
const identity: Pauli = { x: 0, z: 0, phase: 0 };
/** Exact finite stabilizer syndrome enumeration and signed compressed
 * check plan. Every allowed error is matched to a correction via an
 * injective linear syndrome readout; no circuit-level noise is modeled. */
export function compileFiniteStabilizerCompressedRecovery(
  input: FiniteStabilizerCompressedRecoveryRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-stabilizer-ideal-correctable-error-enumeration-signed-parity-measurement-and-lookup-recovery' as const,
    n = r.stabilizerGenerators[0]?.length ?? 0,
    k = r.logicalX.length,
    s = r.stabilizerGenerators.length;
  if (
    !valid(n, 3, 16) ||
    !valid(k, 1, Math.min(8, n - 1)) ||
    r.logicalZ.length !== k ||
    s !== n - k ||
    !valid(r.correctionRadius, 1, Math.min(3, n)) ||
    !valid(r.maximumEnumeratedErrors, 1, 1000000) ||
    !valid(r.maximumParityRows, 0, s) ||
    !valid(r.maximumParityWork, 1, 100000000)
  )
    throw new RangeError('Invalid finite stabilizer correction dimensions');
  const parse = (text: string): Pauli => {
    if (typeof text !== 'string' || text.length !== n || !/^[IXYZ]+$/.test(text))
      throw new RangeError('Invalid positive Pauli generator');
    let x = 0,
      z = 0,
      phase = 0;
    for (let i = 0; i < n; i++) {
      const c = text[i]!;
      if (c === 'X' || c === 'Y') x |= 1 << i;
      if (c === 'Z' || c === 'Y') z |= 1 << i;
      if (c === 'Y') phase = (phase + 1) % 4;
    }
    return { x, z, phase };
  };
  const asText = (p: Pauli) => {
    let text = '',
      ys = 0;
    for (let i = 0; i < n; i++) {
      const x = +!!(p.x & (1 << i)),
        z = +!!(p.z & (1 << i));
      if (x && z) ys++;
      text += 'IXZY'[x + 2 * z]!;
    }
    const relative = (p.phase - (ys % 4) + 4) % 4;
    if (relative % 2 !== 0) throw new Error('Non-Hermitian product');
    return { pauli: text, sign: relative === 0 ? 1 : -1 };
  };
  const S = r.stabilizerGenerators.map(parse),
    X = r.logicalX.map(parse),
    Z = r.logicalZ.map(parse);
  const rank = (rows: Pauli[]) => {
    const pivots = new Map<bigint, bigint>();
    for (const a of rows) {
      let v = BigInt(a.x) | (BigInt(a.z) << BigInt(n));
      while (v) {
        const b = 1n << BigInt(v.toString(2).length - 1),
          old = pivots.get(b);
        if (old === undefined) {
          pivots.set(b, v);
          break;
        }
        v ^= old;
      }
    }
    return pivots.size;
  };
  if (
    rank(S) !== s ||
    S.some((a) => S.some((b) => comm(a, b) !== 0)) ||
    [...X, ...Z].some((a) => S.some((b) => comm(a, b) !== 0)) ||
    X.some(
      (a, i) => X.some((b) => comm(a, b) !== 0) || Z.some((b, j) => comm(a, b) !== +(i === j)),
    ) ||
    Z.some((a) => Z.some((b) => comm(a, b) !== 0)) ||
    rank([...S, ...X, ...Z]) !== n + k
  )
    throw new RangeError('Stabilizer or logical frame not independent symplectic basis');
  const rows = new Map<
    number,
    { syndrome: number; logical: number; correction: string; allowedErrorCount: number }
  >();
  let enumerated = 0;
  const ledger: {
    collision: {
      syndrome: number;
      first: string;
      second: string;
      firstLogical: number;
      secondLogical: number;
    } | null;
  } = { collision: null };
  const record = (p: Pauli) => {
    if (++enumerated > r.maximumEnumeratedErrors) return false;
    const syndrome = S.reduce((a, q, i) => a + comm(p, q) * 2 ** i, 0),
      logical = [...X, ...Z].reduce((a, q, i) => a + comm(p, q) * 2 ** i, 0),
      text = asText(p).pauli,
      old = rows.get(syndrome);
    if (old && old.logical !== logical) {
      ledger.collision = {
        syndrome,
        first: old.correction,
        second: text,
        firstLogical: old.logical,
        secondLogical: logical,
      };
      return false;
    }
    if (old) old.allowedErrorCount++;
    else rows.set(syndrome, { syndrome, logical, correction: text, allowedErrorCount: 1 });
    return true;
  };
  const visit = (start: number, left: number, p: Pauli): boolean => {
    if (left === 0) return record(p);
    for (let i = start; i <= n - left; i++)
      for (const q of [
        { x: 1 << i, z: 0, phase: 0 },
        { x: 0, z: 1 << i, phase: 0 },
        { x: 1 << i, z: 1 << i, phase: 1 },
      ])
        if (!visit(i + 1, left - 1, multiply(p, q))) return false;
    return true;
  };
  for (let w = 0; w <= r.correctionRadius; w++)
    if (!visit(0, w, identity)) {
      if (ledger.collision !== null)
        return {
          status: 'finite-stabilizer-correction-radius-logical-alias-withheld' as const,
          scope,
          certificate: { collision: ledger.collision, enumeratedErrors: enumerated },
        };
      return {
        status: 'finite-stabilizer-recovery-error-census-withheld' as const,
        scope,
        certificate: null,
      };
    }
  const syndromes = [...rows.values()].sort((a, b) => a.syndrome - b.syndrome),
    compressionInput = {
      syndromeBits: s,
      allowedSyndromes: syndromes.map((x) => x.syndrome),
      maximumParityRows: r.maximumParityRows,
      maximumWork: r.maximumParityWork,
    },
    compression = compressFiniteSyndromeParities(compressionInput),
    replay = verifyFiniteSyndromeParityCompression(compressionInput, compression);
  if (!compression.certificate || !replay.certificate?.allDeclaredSyndromesSeparated)
    return {
      status: 'finite-stabilizer-parity-compression-not-established' as const,
      scope,
      certificate: null,
    };
  const measurements = compression.certificate.selectedParityMasks.map((mask) => {
    const indices = Array.from({ length: s }, (_, i) => i).filter((i) => (mask & (1 << i)) !== 0),
      p = indices.reduce((a, i) => multiply(a, S[i]!), identity);
    return { parityMask: mask, generatorIndices: indices, ...asText(p) };
  });
  const signatures = new Map(
    compression.certificate.signatures.map((x) => [x.syndrome, x.signature]),
  );
  const payload = {
    n,
    k,
    stabilizerRank: s,
    correctionRadius: r.correctionRadius,
    enumeratedErrors: enumerated,
    logicalAliasAbsentOnCompleteDeclaredRadius: true as const,
    compressionInput,
    compression,
    compressionReplay: replay,
    measurements,
    lookup: syndromes.map((x) => ({ ...x, compressedSyndrome: signatures.get(x.syndrome)! })),
    idealRecoveryForDeclaredPauliRadiusEstablished: true as const,
    actualMinimumDistanceEstablished: false as const,
    circuitLevelFaultToleranceOrHardwareEstablished: false as const,
  };
  return {
    status: 'certified-finite-stabilizer-compressed-recovery-plan' as const,
    scope,
    certificate: {
      ...payload,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex'),
    },
  };
}
