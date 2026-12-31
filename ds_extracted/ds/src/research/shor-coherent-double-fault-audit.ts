import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  shorDecodeFirstCoherentCircuit,
  type ShorCoherentGate,
} from './shor-decode-first-coherent-circuit.js';
export interface ShorCoherentDoubleFaultAuditRequest {
  readonly maxPairPatterns: number;
  readonly maxIntegerBits: number;
}
type Amp = readonly [number, number];
type State = Map<number, Amp>;
type Pauli = 'I' | 'X' | 'Y' | 'Z';
const P: readonly Pauli[] = ['I', 'X', 'Y', 'Z'],
  ref = 512;
function add(s: State, k: number, a: Amp) {
  const o = s.get(k) ?? [0, 0],
    re = a[0] + o[0],
    im = a[1] + o[1];
  if (re || im) s.set(k, [re, im]);
  else s.delete(k);
}
function gate(s: State, g: ShorCoherentGate) {
  const out: State = new Map();
  for (const [k, a] of s) {
    if (g.kind === 'h') {
      const b = 1 << g.qubit;
      add(out, k & ~b, a);
      add(out, k | b, k & b ? [-a[0], -a[1]] : a);
    } else {
      const on =
        g.kind === 'cx'
          ? (k >> g.control) & 1
          : ((k >> g.controls[0]) & 1) * ((k >> g.controls[1]) & 1);
      add(out, on ? k ^ (1 << g.target) : k, a);
    }
  }
  return out;
}
type Fault = ReadonlyArray<{ qubit: number; pauli: Pauli }>;
function product(s: State, f: Fault) {
  const out: State = new Map();
  for (const [k, a] of s) {
    let key = k,
      re = a[0],
      im = a[1];
    for (const { qubit, pauli } of f) {
      const bit = 1 << qubit,
        sign = key & bit ? -1 : 1;
      if (pauli === 'X') key ^= bit;
      else if (pauli === 'Z') {
        re *= sign;
        im *= sign;
      } else if (pauli === 'Y') {
        key ^= bit;
        [re, im] = [-sign * im, sign * re];
      }
    }
    add(out, key, [re, im]);
  }
  return out;
}
function variants(g: ShorCoherentGate): Fault[] {
  const qubits =
    g.kind === 'h'
      ? [g.qubit]
      : g.kind === 'cx'
        ? [g.control, g.target]
        : [...g.controls, g.target];
  return Array.from({ length: 4 ** qubits.length - 1 }, (_, i) =>
    qubits.map((qubit, j) => ({ qubit, pauli: P[Math.floor((i + 1) / 4 ** j) % 4]! })),
  );
}
function overlap(s: State) {
  let norm = 0;
  const bell: State = new Map();
  for (const [k, a] of s) {
    norm += a[0] ** 2 + a[1] ** 2;
    if ((k & 1) === ((k >> 9) & 1)) add(bell, (k >> 1) & 255, a);
  }
  if (norm !== 128) throw new Error('Double-fault Shor Bell norm invariant');
  let n = 0;
  for (const a of bell.values()) n += a[0] ** 2 + a[1] ** 2;
  return n; // fidelity n/256
}
/** Exhaust two faults on distinct recovery operations, with exact
 * Gaussian integer Choi overlap. Per-location-pair response includes a
 * hash of every indexed overlap, not an unbounded raw pattern listing. */
export function certifyShorCoherentDoubleFaultAudit(input: ShorCoherentDoubleFaultAuditRequest) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    scope = 'exact-Shor-coherent-recovery-two-distinct-location-faults' as const;
  if (
    !Number.isSafeInteger(r.maxPairPatterns) ||
    r.maxPairPatterns < 1 ||
    r.maxPairPatterns > 63729 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid bounded Shor double-fault audit');
  if (r.maxPairPatterns < 63729)
    return {
      status: 'Shor-double-fault-population-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const program = shorDecodeFirstCoherentCircuit(),
    A = boundedComplexRational(b),
    initial: State = new Map([
      [0, [1, 0]],
      [ref | 1, [1, 0]],
    ]),
    encoded = program.encoder.reduce(gate, initial),
    menus = program.recovery.map(variants),
    prefix: State[] = [];
  let state = encoded;
  for (const g of program.recovery) {
    state = gate(state, g);
    prefix.push(state);
  }
  const rows = [];
  let total = 0,
    totalFailures = 0,
    coefficient = A.f(0n);
  try {
    for (let i = 0; i < program.recovery.length; i++)
      for (let j = i + 1; j < program.recovery.length; j++) {
        const menuI = menus[i]!,
          menuJ = menus[j]!,
          n = menuI.length * menuJ.length,
          hash = createHash('sha256');
        let infidelityNumerator = 0,
          bad = 0;
        for (const [a, fi] of menuI.entries()) {
          const afterI = program.recovery.slice(i + 1, j + 1).reduce(gate, product(prefix[i]!, fi));
          for (const [z, fj] of menuJ.entries()) {
            const out = program.recovery.slice(j + 1).reduce(gate, product(afterI, fj)),
              f = overlap(out),
              loss = 256 - f;
            if (loss > 0) bad++;
            infidelityNumerator += loss;
            hash.update(JSON.stringify([a, z, f]) + '\n');
          }
        }
        const mean = A.f(BigInt(infidelityNumerator), BigInt(n * 256));
        coefficient = A.add(coefficient, mean);
        rows.push({
          firstOperation: i,
          secondOperation: j,
          patternCount: n,
          rawLogicalFailures: bad,
          patternOverlapDigest: hash.digest('hex'),
          meanDoubleFaultInfidelity: serializeSignedRational(mean),
        });
        total += n;
        totalFailures += bad;
      }
    if (total !== 63729) throw new Error('Complete double-fault population invariant');
    return {
      status: 'certified-Shor-coherent-double-fault-audit' as const,
      scope,
      certificate: {
        locationPairs: rows.length,
        totalPairPatterns: total,
        rawLogicalFailureCount: totalFailures,
        pairRows: rows,
        sumPairConditionalInfidelities: serializeSignedRational(coefficient),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-double-fault-audit-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
