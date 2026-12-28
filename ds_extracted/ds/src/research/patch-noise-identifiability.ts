/** Structural identifiability of declared independent sub-half DEM probabilities from exact patch marginals. */
export interface PatchNoiseMechanism {
  readonly id: string;
  readonly parameterId: string;
  readonly detectorIds: readonly string[];
}
export interface NoiseIdentificationPatch {
  readonly id: string;
  readonly detectorIds: readonly string[];
}
export interface PatchNoiseIdentifiabilityRequest {
  readonly detectorIds: readonly string[];
  readonly mechanisms: readonly PatchNoiseMechanism[];
  readonly patches: readonly NoiseIdentificationPatch[];
  readonly assumption: 'independent-below-half';
  readonly maxWork: number;
  readonly maxExactColumns: number;
  readonly maxIntegerBits: number;
}
export interface PatchNoiseIdentifiabilityReport {
  readonly status: 'identifiable' | 'nonidentifiable' | 'undetermined';
  readonly parameterOrder: readonly string[];
  /** Restricted-support rows inspected (may stop early with a full-rank certificate). */
  readonly rowCount: number;
  readonly modularRank: number;
  readonly modularPrime: number;
  readonly exactRank: number | null;
  readonly rankLowerBound: number;
  readonly integerKernelWitness: readonly string[] | null;
  readonly work: number;
  readonly reason:
    'modular-full-rank' | 'exact-full-rank' | 'exact-kernel' | 'budget-or-modular-only';
}
const PRIME = 2147483647n; // 2^31−1 (a prime).
type Row = Map<number, bigint>;
class Budget extends Error {}
function unique(values: readonly string[], label: string): string[] {
  const set = new Set<string>();
  for (const s of values) {
    if (typeof s !== 'string' || !s.trim() || set.has(s))
      throw new RangeError('Invalid or duplicate ' + label);
    set.add(s);
  }
  return [...set].sort();
}
function gcd(a: bigint, b: bigint): bigint {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) {
    const c = a % b;
    a = b;
    b = c;
  }
  return a;
}
function mod(v: bigint): bigint {
  const r = v % PRIME;
  return r < 0n ? r + PRIME : r;
}
function inverse(v: bigint): bigint {
  let base = v,
    exponent = PRIME - 2n,
    r = 1n;
  while (exponent > 0n) {
    if (exponent & 1n) r = mod(r * base);
    base = mod(base * base);
    exponent >>= 1n;
  }
  return r;
}
/** arXiv:2602.19722v4 §III.2: x=-log(1−2p); each row maps the
 * tied x parameters to the sum for one nonempty restricted detector support
 * within a patch. Identifiability of all exact patch marginals is full
 * column rank over the rationals, NOT GF(2). A full modular rank certifies
 * rational full rank; modular deficiency alone does not prove a kernel.
 * The bounded exact fallback constructs and independently checks an integer
 * null vector. No finite-shot stability or unknown logical effect is inferred. */
export function evaluatePatchNoiseIdentifiability(
  request: PatchNoiseIdentifiabilityRequest,
): PatchNoiseIdentifiabilityReport {
  const { maxWork, maxExactColumns, maxIntegerBits } = request,
    assumption: unknown = request.assumption;
  if (
    assumption !== 'independent-below-half' ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 20_000_000 ||
    !Number.isSafeInteger(maxExactColumns) ||
    maxExactColumns < 0 ||
    maxExactColumns > 128 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 16384 ||
    request.detectorIds.length > 100000 ||
    request.mechanisms.length < 1 ||
    request.mechanisms.length > 16384 ||
    request.patches.length < 1 ||
    request.patches.length > 4096
  )
    throw new RangeError('Invalid bounded patch identifiability model');
  const detectorSet = new Set(unique(request.detectorIds, 'detector'));
  unique(
    request.mechanisms.map((m) => m.id),
    'mechanism',
  );
  unique(
    request.patches.map((p) => p.id),
    'patch',
  );
  const parameterOrder = [
    ...new Set(
      request.mechanisms.map((m) => {
        if (typeof m.parameterId !== 'string' || !m.parameterId.trim())
          throw new RangeError('Invalid tied parameter');
        return m.parameterId;
      }),
    ),
  ].sort();
  const paramIndex = new Map(parameterOrder.map((id, i) => [id, i]));
  const mechanisms = [...request.mechanisms]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((m) => {
      const detectorIds = unique(m.detectorIds, 'mechanism detector');
      if (detectorIds.some((d) => !detectorSet.has(d)))
        throw new RangeError('Unknown mechanism detector');
      return { column: paramIndex.get(m.parameterId)!, detectorIds };
    });
  const patches = [...request.patches]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((p) => {
      const detectorIds = unique(p.detectorIds, 'patch detector');
      if (detectorIds.length === 0 || detectorIds.some((d) => !detectorSet.has(d)))
        throw new RangeError('Invalid patch detector support');
      return new Set(detectorIds);
    });
  let work = 0,
    rowCount = 0,
    basisEntries = 0,
    exactRowEntries = 0,
    keepExact = parameterOrder.length <= maxExactColumns;
  const rows: Row[] = [],
    basis = new Map<number, Row>();
  const reserve = (n: number) => {
    if (work + n > maxWork) throw new Budget();
    work += n;
  };
  const size = (v: bigint) => {
    if ((v < 0n ? -v : v).toString(2).length > maxIntegerBits) throw new Budget();
  };
  const r = (
    status: PatchNoiseIdentifiabilityReport['status'],
    reason: PatchNoiseIdentifiabilityReport['reason'],
    exactRank: number | null = null,
    integerKernelWitness: readonly string[] | null = null,
  ): PatchNoiseIdentifiabilityReport => ({
    status,
    reason,
    parameterOrder,
    rowCount,
    modularRank: basis.size,
    modularPrime: Number(PRIME),
    exactRank,
    rankLowerBound: Math.max(basis.size, exactRank ?? 0),
    integerKernelWitness,
    work,
  });
  function reduceMod(original: Row): void {
    const v = new Map(original);
    while (v.size) {
      reserve(v.size);
      let pivot = Infinity;
      for (const i of v.keys()) pivot = Math.min(i, pivot);
      const old = basis.get(pivot),
        factor = v.get(pivot)!;
      if (!old) {
        if (basisEntries + v.size > 1_000_000) throw new Budget();
        basisEntries += v.size;
        reserve(v.size + 64);
        const inv = inverse(factor);
        for (const [k, b] of v) v.set(k, mod(b * inv));
        basis.set(pivot, v);
        return;
      }
      reserve(old.size);
      for (const [k, b] of old) {
        const next = mod((v.get(k) ?? 0n) - factor * b);
        if (next === 0n) v.delete(k);
        else v.set(k, next);
      }
    }
  }
  try {
    for (const patch of patches) {
      const groups = new Map<string, Row>();
      for (const mechanism of mechanisms) {
        reserve(1 + mechanism.detectorIds.length);
        const restricted = mechanism.detectorIds.filter((d) => patch.has(d));
        if (restricted.length === 0) continue;
        const key = JSON.stringify(restricted),
          row = groups.get(key) ?? new Map<number, bigint>();
        row.set(mechanism.column, (row.get(mechanism.column) ?? 0n) + 1n);
        groups.set(key, row);
      }
      for (const [, row] of [...groups].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
        if (rowCount === 100000) throw new Budget();
        rowCount++;
        if (keepExact) {
          exactRowEntries += row.size;
          if (exactRowEntries > 1_000_000) {
            rows.length = 0;
            keepExact = false;
          } else rows.push(row);
        }
        reduceMod(row);
        if (basis.size === parameterOrder.length)
          return r('identifiable', 'modular-full-rank', parameterOrder.length);
      }
    }
    if (!keepExact) return r('undetermined', 'budget-or-modular-only');
    const n = parameterOrder.length,
      pivots = new Map<number, bigint[]>();
    for (const row of rows) {
      let v = Array.from({ length: n }, (_, i) => row.get(i) ?? 0n);
      for (const x of v) size(x);
      for (const [pivot, b] of [...pivots].sort(([a], [b]) => a - b)) {
        if (v[pivot] === 0n) continue;
        reserve(n * 2);
        const a = v[pivot]!,
          c = b[pivot]!;
        v = v.map((x, i) => c * x - a * b[i]!);
        let common = 0n;
        for (const x of v) {
          size(x);
          common = gcd(common, x);
        }
        if (common > 1n) v = v.map((x) => x / common);
      }
      const pivot = v.findIndex((x) => x !== 0n);
      if (pivot >= 0) pivots.set(pivot, v);
    }
    if (pivots.size === n) return r('identifiable', 'exact-full-rank', n);
    const free = parameterOrder.findIndex((_, i) => !pivots.has(i));
    let witness: bigint[] = Array.from({ length: n }, (_, i) => (i === free ? 1n : 0n));
    for (const [pivot, b] of [...pivots].sort(([a], [c]) => c - a)) {
      reserve(n * 2);
      let total = 0n;
      for (let i = pivot + 1; i < n; i++) total += b[i]! * witness[i]!;
      witness = witness.map((x) => x * b[pivot]!);
      witness[pivot] = -total;
      let common = 0n;
      for (const x of witness) {
        size(x);
        common = gcd(common, x);
      }
      if (common > 1n) witness = witness.map((x) => x / common);
    }
    if (!witness.some((x) => x !== 0n)) throw new Error('Zero kernel witness invariant');
    for (const row of rows) {
      reserve(row.size);
      let v = 0n;
      for (const [i, b] of row) v += b * witness[i]!;
      if (v !== 0n) throw new Error('Invalid integer kernel witness');
    }
    return r('nonidentifiable', 'exact-kernel', pivots.size, witness.map(String));
  } catch (e) {
    if (e instanceof Budget) return r('undetermined', 'budget-or-modular-only');
    throw e;
  }
}
