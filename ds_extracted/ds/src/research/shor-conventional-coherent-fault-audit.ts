import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  shorConventionalCoherentCircuit,
  type ShorConventionalGate,
  type ShorConventionalCoherentCircuitRequest,
} from './shor-conventional-coherent-circuit.js';
export interface ShorConventionalCoherentFaultAuditRequest extends ShorConventionalCoherentCircuitRequest {
  readonly maxFaultPatterns: number;
  readonly maxIntegerBits: number;
}
type Amp = readonly [number, number];
type State = Map<number, Amp>;
type Pauli = 'I' | 'X' | 'Y' | 'Z';
const P: readonly Pauli[] = ['I', 'X', 'Y', 'Z'];
const reference = 1 << 17;
function add(out: State, k: number, a: Amp) {
  const z = out.get(k) ?? [0, 0],
    r = z[0] + a[0],
    i = z[1] + a[1];
  if (r || i) out.set(k, [r, i]);
  else out.delete(k);
}
function apply(s: State, g: ShorConventionalGate): State {
  if (g.kind === 'prepare-zero') {
    if ([...s.keys()].some((k) => ((k >> g.qubit) & 1) !== 0))
      throw new Error('Conventional Shor preparation not on fresh zero ancilla');
    return s;
  }
  const out: State = new Map();
  for (const [k, a] of s) {
    if (g.kind === 'h') {
      const bit = 1 << g.qubit;
      add(out, k & ~bit, a);
      add(out, k | bit, k & bit ? [-a[0], -a[1]] : a);
    } else if (g.kind === 'x') add(out, k ^ (1 << g.qubit), a);
    else {
      const on =
        g.kind === 'cx'
          ? (k >> g.control) & 1
          : (k >> g.controls[0]) & 1 && (k >> g.controls[1]) & 1;
      add(out, on ? k ^ (1 << g.target) : k, a);
    }
  }
  return out;
}
function fault(s: State, q: number, p: Pauli): State {
  if (p === 'I') return s;
  const out: State = new Map(),
    bit = 1 << q;
  for (const [k, a] of s) {
    const sign = k & bit ? -1 : 1;
    if (p === 'X') add(out, k ^ bit, a);
    else if (p === 'Z') add(out, k, [sign * a[0], sign * a[1]]);
    else add(out, k ^ bit, [-sign * a[1], sign * a[0]]);
  }
  return out;
}
function fidelity(s: State, normExpected: number, b: number) {
  let norm = 0,
    energy = 0;
  const bell: State = new Map();
  for (const [k, a] of s) {
    norm += a[0] ** 2 + a[1] ** 2;
    if ((k & 1) === ((k >> 17) & 1)) add(bell, (k >> 1) & 65535, a);
  }
  for (const a of bell.values()) energy += a[0] ** 2 + a[1] ** 2;
  if (norm !== normExpected) throw new Error('Conventional Shor exact Bell norm invariant');
  return boundedComplexRational(b).f(BigInt(energy), BigInt(norm * 2));
}
/** Exact source-level conventional MF Bell audit. Use the specified
 * literal/simplified circuit and fresh ancilla preparations. Uniform
 * nonidentity Pauli products after each modeled location define the first
 * order coefficient; no claim about the authors' distinct audit population. */
export function certifyShorConventionalCoherentFaultAudit(
  input: ShorConventionalCoherentFaultAuditRequest,
) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    scope = 'exact-conventional-Shor-source-Bell-fault-audit' as const;
  if (
    !Number.isSafeInteger(r.maxFaultPatterns) ||
    r.maxFaultPatterns < 1 ||
    r.maxFaultPatterns > 1455 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid bounded conventional Shor audit');
  const program = shorConventionalCoherentCircuit(r);
  if (r.maxFaultPatterns < program.sourceFaultPatterns)
    return {
      status: 'conventional-Shor-fault-population-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b),
    norm = 2 ** (4 + program.counts.h),
    initial: State = new Map([
      [0, [1, 0]],
      [reference | 1, [1, 0]],
    ]),
    encoded = program.encoder.reduce(apply, initial);
  try {
    const logicalRows = [];
    for (let q = -1; q < 9; q++)
      for (const p of q === -1 ? (['I'] as const) : (['X', 'Y', 'Z'] as const)) {
        const s = program.recovery.reduce(apply, q < 0 ? encoded : fault(encoded, q, p)),
          f = fidelity(s, norm, b);
        if (f.n !== f.d)
          return {
            status: 'conventional-Shor-logical-channel-withheld' as const,
            scope,
            certificate: null,
          };
        logicalRows.push({
          qubit: q < 0 ? null : q,
          pauli: p,
          entanglementFidelity: serializeSignedRational(f),
        });
      }
    let state = encoded,
      count = 0,
      failures = 0,
      coefficient = A.f(0n);
    const rows = [];
    for (const [i, g] of program.recovery.entries()) {
      state = apply(state, g);
      const qubits =
          g.kind === 'cx'
            ? [g.control, g.target]
            : g.kind === 'ccx'
              ? [...g.controls, g.target]
              : [g.qubit],
        n = 4 ** qubits.length - 1;
      const patterns = [];
      let bad = 0,
        loss = A.f(0n);
      for (let k = 1; k <= n; k++) {
        const product = qubits.map((q, j) => ({ qubit: q, pauli: P[Math.floor(k / 4 ** j) % 4]! }));
        const s = product.reduce((x, e) => fault(x, e.qubit, e.pauli), state),
          f = fidelity(program.recovery.slice(i + 1).reduce(apply, s), norm, b),
          l = A.sub(A.f(1n), f);
        if (l.n > 0n) bad++;
        loss = A.add(loss, l);
        patterns.push({ fault: product, entanglementFidelity: serializeSignedRational(f) });
      }
      const mean = A.scale(loss, 1n, BigInt(n));
      coefficient = A.add(coefficient, mean);
      count += n;
      failures += bad;
      rows.push({
        operationIndex: i,
        gate: g,
        patterns,
        rawLogicalFailures: bad,
        meanSingleFaultInfidelity: serializeSignedRational(mean),
      });
    }
    return {
      status: 'certified-conventional-Shor-source-fault-audit' as const,
      scope,
      certificate: {
        counts: program.counts,
        logicalRows,
        recoveryFaultRows: rows,
        preexistingErrorPatterns: 28,
        totalFaultPatterns: count,
        rawLogicalFailureCount: failures,
        firstOrderUniformLocationFaultCoefficient: serializeSignedRational(coefficient),
        reproducesPublishedFaultPopulation: count === 1416,
        internalSingleFaultSensitivityDetected: coefficient.n > 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'conventional-Shor-fault-audit-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
