import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  shorDecodeFirstCoherentCircuit,
  type ShorCoherentGate,
} from './shor-decode-first-coherent-circuit.js';
export interface ShorDecodeFirstCoherentFaultAuditRequest {
  readonly maxFaultPatterns: number;
  readonly maxIntegerBits: number;
}
type State = { re: Int32Array; im: Int32Array };
const size = 1024,
  ref = 1 << 9;
const clone = (s: State): State => ({ re: s.re.slice(), im: s.im.slice() });
const paulis = ['I', 'X', 'Y', 'Z'] as const;
type Pauli = (typeof paulis)[number];
function gate(s: State, g: ShorCoherentGate) {
  if (g.kind === 'h') {
    const mask = 1 << g.qubit;
    for (let i = 0; i < size; i++)
      if ((i & mask) === 0) {
        const j = i | mask,
          a = s.re[i]!,
          b = s.re[j]!,
          c = s.im[i]!,
          d = s.im[j]!;
        s.re[i] = a + b;
        s.re[j] = a - b;
        s.im[i] = c + d;
        s.im[j] = c - d;
      }
  } else {
    const mask = 1 << g.target,
      controls = g.kind === 'cx' ? 1 << g.control : (1 << g.controls[0]) | (1 << g.controls[1]);
    for (let i = 0; i < size; i++)
      if ((i & mask) === 0 && (i & controls) === controls) {
        const j = i | mask;
        [s.re[i], s.re[j]] = [s.re[j]!, s.re[i]!];
        [s.im[i], s.im[j]] = [s.im[j]!, s.im[i]!];
      }
  }
}
function pauli(s: State, q: number, p: Pauli) {
  const mask = 1 << q;
  if (p === 'I') return;
  if (p === 'Z') {
    for (let i = 0; i < size; i++)
      if (i & mask) {
        s.re[i] = -s.re[i]!;
        s.im[i] = -s.im[i]!;
      }
    return;
  }
  for (let i = 0; i < size; i++)
    if (!(i & mask)) {
      const j = i | mask,
        a = s.re[i]!,
        b = s.re[j]!,
        c = s.im[i]!,
        d = s.im[j]!;
      if (p === 'X') {
        s.re[i] = b;
        s.re[j] = a;
        s.im[i] = d;
        s.im[j] = c;
      } else {
        s.re[i] = d;
        s.im[i] = -b;
        s.re[j] = -c;
        s.im[j] = a;
      }
    }
}
function bellFidelity(s: State, b: number) {
  let norm = 0,
    overlap = 0;
  for (let i = 0; i < size; i++) norm += s.re[i]! ** 2 + s.im[i]! ** 2;
  for (let e = 0; e < 256; e++) {
    const a = e << 1,
      z = a | ref | 1;
    overlap += (s.re[a]! + s.re[z]!) ** 2 + (s.im[a]! + s.im[z]!) ** 2;
  }
  if (norm !== 128) throw new Error('Exact unnormalized Shor six-H Bell norm invariant');
  return boundedComplexRational(b).f(BigInt(overlap), BigInt(2 * norm));
}
/** Exact unnormalized integer-amplitude Bell-channel audit of the fixed
 * coherent decode-first gate plan. Each H omits one global sqrt(2) until
 * final norm correction. Enumerate every preexisting single-qubit Pauli
 * (including identity) and every nonidentity Pauli-product after each
 * recovery operation. Raw failure counts are not physical probabilities;
 * the first-order coefficient assumes independent uniform Pauli faults
 * per operation and no additional recovery after the tested terminal one. */
export function certifyShorDecodeFirstCoherentFaultAudit(
  input: ShorDecodeFirstCoherentFaultAuditRequest,
) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    scope = 'exact-Shor-decode-first-Bell-channel-recovery-only-fault-model' as const;
  if (
    !Number.isSafeInteger(r.maxFaultPatterns) ||
    r.maxFaultPatterns < 1 ||
    r.maxFaultPatterns > 381 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid bounded Shor coherent fault audit');
  if (r.maxFaultPatterns < 381)
    return {
      status: 'Shor-coherent-fault-population-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b),
    program = shorDecodeFirstCoherentCircuit(),
    encoded: State = { re: new Int32Array(size), im: new Int32Array(size) };
  encoded.re[0] = 1;
  encoded.re[ref | 1] = 1;
  for (const g of program.encoder) gate(encoded, g);
  const logicalRows = [];
  try {
    for (let q = -1; q < 9; q++)
      for (const p of q === -1 ? (['I'] as const) : (['X', 'Y', 'Z'] as const)) {
        const s = clone(encoded);
        if (q >= 0) pauli(s, q, p);
        for (const g of program.recovery) gate(s, g);
        const f = bellFidelity(s, b);
        if (f.n !== f.d)
          return {
            status: 'Shor-coherent-correctable-channel-withheld' as const,
            scope,
            certificate: null,
          };
        logicalRows.push({
          qubit: q < 0 ? null : q,
          pauli: p,
          entanglementFidelity: serializeSignedRational(f),
        });
      }
    const state = clone(encoded),
      rows = [];
    let coefficient = A.f(0n),
      failureCount = 0,
      totalPatterns = 0;
    for (const [i, g] of program.recovery.entries()) {
      gate(state, g);
      const qubits =
          g.kind === 'h'
            ? [g.qubit]
            : g.kind === 'cx'
              ? [g.control, g.target]
              : [...g.controls, g.target],
        count = 4 ** qubits.length - 1;
      let failures = 0,
        locationInfidelity = A.f(0n);
      const patterns = [];
      for (let pattern = 1; pattern <= count; pattern++) {
        const s = clone(state),
          fault = qubits.map((q, j) => ({
            qubit: q,
            pauli: paulis[Math.floor(pattern / 4 ** j) % 4]!,
          }));
        for (const e of fault) pauli(s, e.qubit, e.pauli);
        for (const step of program.recovery.slice(i + 1)) gate(s, step);
        const f = bellFidelity(s, b),
          loss = A.sub(A.f(1n), f);
        if (loss.n > 0n) failures++;
        locationInfidelity = A.add(locationInfidelity, loss);
        patterns.push({ fault, entanglementFidelity: serializeSignedRational(f) });
      }
      const average = A.scale(locationInfidelity, 1n, BigInt(count));
      coefficient = A.add(coefficient, average);
      failureCount += failures;
      totalPatterns += count;
      rows.push({
        operationIndex: i,
        gate: g,
        patterns,
        rawLogicalFailures: failures,
        meanSingleFaultInfidelity: serializeSignedRational(average),
      });
    }
    return {
      status: 'certified-Shor-coherent-terminal-fault-audit' as const,
      scope,
      certificate: {
        logicalRows,
        recoveryFaultRows: rows,
        preexistingErrorPatterns: logicalRows.length,
        totalFaultPatterns: totalPatterns,
        rawLogicalFailureCount: failureCount,
        firstOrderUniformLocationFaultCoefficient: serializeSignedRational(coefficient),
        idealCorrectableSpanEstablished: true as const,
        internalSingleFaultSensitivityDetected: coefficient.n > 0n,
        repeatedCycleFaultToleranceEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-coherent-fault-audit-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
