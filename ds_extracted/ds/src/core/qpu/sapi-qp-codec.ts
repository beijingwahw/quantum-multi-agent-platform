import { createHash } from 'node:crypto';
import { BackendError } from '../../utils/errors.js';

export interface SapiQpTopology {
  readonly solverName: string;
  readonly graphId: string;
  readonly numVariables: number;
  /** Solver-returned order, unlike a canonical sorted graph digest. */
  readonly orderedQubits: readonly number[];
  readonly orderedCouplers: ReadonlyArray<readonly [number, number]>;
}
export interface SapiQpEncodingRequest {
  readonly topology: SapiQpTopology;
  readonly logicalToPhysical: readonly number[];
  readonly linear: readonly number[];
  readonly quadratic: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly coefficient: number;
  }>;
}
const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
const id = (x: string) => typeof x === 'string' && x.trim().length > 0 && x.length <= 256;
const dense = (a: readonly unknown[], max: number) => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const key = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);
function binary64(values: readonly number[]) {
  const b = Buffer.alloc(values.length * 8);
  values.forEach((v, i) => b.writeDoubleLE(v, i * 8));
  return b.toString('base64');
}
/** Official SAPI qp wire format; input topology is an explicit declared
 * solver graph, not fetched or authenticated here. Inactive h slots are
 * NaN on the binary wire, while active zero coefficients remain real zeros. */
export function encodeSapiQpIsing(r: SapiQpEncodingRequest) {
  const t = r.topology;
  if (
    !id(t.solverName) ||
    !id(t.graphId) ||
    !safe(t.numVariables) ||
    t.numVariables < 1 ||
    t.numVariables > 65536 ||
    !dense(t.orderedQubits, 65536) ||
    !dense(t.orderedCouplers, 262144) ||
    !dense(r.logicalToPhysical, 65536) ||
    !dense(r.linear, 65536) ||
    r.linear.length < 1 ||
    r.linear.length !== r.logicalToPhysical.length ||
    !dense(r.quadratic, 262144)
  )
    throw new BackendError('Invalid bounded SAPI qp topology or logical model');
  const Q = new Set<number>();
  for (const q of t.orderedQubits) {
    if (!safe(q) || q >= t.numVariables || Q.has(q))
      throw new BackendError('Invalid or duplicate ordered physical qubit');
    Q.add(q);
  }
  const E = new Set<string>();
  for (const e of t.orderedCouplers) {
    if (
      !dense(e, 2) ||
      Array.from(e).length !== 2 ||
      e[0] === e[1] ||
      !Q.has(e[0]) ||
      !Q.has(e[1]) ||
      E.has(key(...e))
    )
      throw new BackendError('Invalid or duplicate ordered physical coupler');
    E.add(key(...e));
  }
  const h = new Map<number, number>();
  for (const [i, q] of r.logicalToPhysical.entries()) {
    if (!Q.has(q) || h.has(q) || !Number.isFinite(r.linear[i]))
      throw new BackendError('Invalid or aliased logical-to-physical mapping or bias');
    h.set(q, r.linear[i]!);
  }
  const j = new Map<string, number>();
  for (const e of r.quadratic) {
    if (
      !safe(e.left) ||
      !safe(e.right) ||
      e.left >= e.right ||
      e.right >= r.linear.length ||
      !Number.isFinite(e.coefficient)
    )
      throw new BackendError('Invalid logical coupling');
    const k = key(r.logicalToPhysical[e.left]!, r.logicalToPhysical[e.right]!);
    if (j.has(k)) throw new BackendError('Duplicate logical coupling');
    if (e.coefficient !== 0 && !E.has(k))
      throw new BackendError('Logical coupling is not represented on declared working graph');
    j.set(k, e.coefficient);
  }
  const linear = t.orderedQubits.map((q) => h.get(q) ?? Number.NaN);
  const quadratic = t.orderedCouplers
    .filter(([a, b]) => h.has(a) && h.has(b))
    .map(([a, b]) => j.get(key(a, b)) ?? 0);
  return {
    topologyDigest: createHash('sha256').update(JSON.stringify(t)).digest('hex'),
    solver: { name: t.solverName, version: { graph_id: t.graphId } },
    data: { format: 'qp' as const, lin: binary64(linear), quad: binary64(quadratic), offset: 0 },
  };
}
function buffer(value: unknown, label: string, maxBytes: number) {
  if (
    typeof value !== 'string' ||
    value.length > 4 * Math.ceil(maxBytes / 3) ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value) ||
    value.length % 4 !== 0
  )
    throw new BackendError('Malformed SAPI qp ' + label + ' base64');
  const b = Buffer.from(value, 'base64');
  if (b.length > maxBytes || b.toString('base64') !== value)
    throw new BackendError('Noncanonical or oversized SAPI qp ' + label);
  return b;
}
/** The public REST example and Ocean decoder place the first active spin
 * in the high bit of each byte; rows are separately byte-padded. Signed
 * little-endian integers identify actual physical variables and counts.
 * Do not expand missing spins into plausible logical outcomes. */
export function decodeSapiQpIsingAnswer(
  raw: unknown,
  logicalToPhysical: readonly number[],
  numVariables: number,
) {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw) ||
    !safe(numVariables) ||
    numVariables < 1 ||
    numVariables > 65536 ||
    !dense(logicalToPhysical, 65536) ||
    logicalToPhysical.length < 1
  )
    throw new BackendError('Invalid SAPI qp answer context');
  const a = raw as Record<string, unknown>;
  if (a.format !== 'qp' || a.num_variables !== numVariables)
    throw new BackendError('Unexpected SAPI qp format or physical variable universe');
  const logical = new Map<number, number>();
  for (const [i, v] of logicalToPhysical.entries()) {
    if (!safe(v) || v >= numVariables || logical.has(v))
      throw new BackendError('Invalid declared logical mapping');
    logical.set(v, i);
  }
  const active = buffer(a.active_variables, 'active variables', logical.size * 4);
  if (active.length !== logical.size * 4)
    throw new BackendError('Missing or unexpected active physical variable');
  const order: number[] = [],
    seen = new Set<number>();
  for (let i = 0; i < active.length; i += 4) {
    const v = active.readInt32LE(i),
      j = logical.get(v);
    if (j === undefined || seen.has(v))
      throw new BackendError('Unexpected or duplicate active physical variable');
    seen.add(v);
    order.push(j);
  }
  const energiesBuf = buffer(a.energies, 'energies', 8_000_000);
  if (energiesBuf.length === 0 || energiesBuf.length % 8 !== 0)
    throw new BackendError('Invalid SAPI energy array');
  const rows = energiesBuf.length / 8,
    width = Math.ceil(logical.size / 8);
  if (rows * logical.size > 8_000_000)
    throw new BackendError('SAPI qp decoded sample budget exceeded');
  const packed = buffer(a.solutions, 'solutions', rows * width);
  if (packed.length !== rows * width)
    throw new BackendError('SAPI qp bit-packed rows do not match declared sample count');
  const counts =
    a.num_occurrences === undefined ? null : buffer(a.num_occurrences, 'occurrences', rows * 4);
  if (counts !== null && counts.length !== rows * 4)
    throw new BackendError('SAPI qp occurrence count dimension mismatch');
  const offset = a.offset ?? 0;
  if (typeof offset !== 'number' || !Number.isFinite(offset))
    throw new BackendError('Malformed SAPI qp offset');
  const solutions: number[][] = [],
    energies: number[] = [],
    occurrences: number[] = [];
  for (let i = 0; i < rows; i++) {
    const energy = energiesBuf.readDoubleLE(i * 8) + offset,
      count = counts?.readInt32LE(i * 4) ?? 1;
    if (!Number.isFinite(energy) || count <= 0)
      throw new BackendError('Invalid SAPI qp sample energy or occurrence count');
    const row = new Array<number>(logical.size);
    for (let j = 0; j < order.length; j++) {
      const bit = (packed[i * width + Math.floor(j / 8)]! >>> (7 - (j % 8))) & 1;
      row[order[j]!] = bit * 2 - 1;
    }
    solutions.push(row);
    energies.push(energy);
    occurrences.push(count);
  }
  return { solutions, energies, occurrences };
}
