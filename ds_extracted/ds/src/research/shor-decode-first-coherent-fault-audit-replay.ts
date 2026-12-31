import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type { ShorCoherentGate } from './shor-decode-first-coherent-circuit.js';
import type {
  ShorDecodeFirstCoherentFaultAuditRequest,
  certifyShorDecodeFirstCoherentFaultAudit,
} from './shor-decode-first-coherent-fault-audit.js';
export type ShorDecodeFirstCoherentFaultAuditReport = ReturnType<
  typeof certifyShorDecodeFirstCoherentFaultAudit
>;
type Amplitude = readonly [number, number];
type Sparse = Map<number, Amplitude>;
type Pauli = 'I' | 'X' | 'Y' | 'Z';
const paulis: readonly Pauli[] = ['I', 'X', 'Y', 'Z'];
// Sparse path expansion is independent of the producer's dense pair updates.
function add(out: Sparse, key: number, a: Amplitude) {
  const old = out.get(key) ?? [0, 0],
    r = old[0] + a[0],
    i = old[1] + a[1];
  if (r || i) out.set(key, [r, i]);
  else out.delete(key);
}
function applyGate(s: Sparse, g: ShorCoherentGate) {
  const out: Sparse = new Map();
  for (const [key, a] of s) {
    if (g.kind === 'h') {
      const bit = 1 << g.qubit,
        zero = key & ~bit,
        one = key | bit;
      add(out, zero, a);
      add(out, one, key & bit ? [-a[0], -a[1]] : a);
    } else {
      const enabled =
        g.kind === 'cx'
          ? (key >> g.control) & 1
          : ((key >> g.controls[0]) & 1) * ((key >> g.controls[1]) & 1);
      add(out, enabled ? key ^ (1 << g.target) : key, a);
    }
  }
  return out;
}
function applyPauli(s: Sparse, q: number, p: Pauli) {
  const out: Sparse = new Map(),
    bit = 1 << q;
  for (const [k, a] of s) {
    const sign = k & bit ? -1 : 1;
    if (p === 'I') add(out, k, a);
    else if (p === 'X') add(out, k ^ bit, a);
    else if (p === 'Z') add(out, k, [sign * a[0], sign * a[1]]);
    else add(out, k ^ bit, [-sign * a[1], sign * a[0]]);
  }
  return out;
}
function fixedCircuit() {
  const C = (control: number, target: number): ShorCoherentGate => ({
      kind: 'cx',
      control,
      target,
    }),
    H = (qubit: number): ShorCoherentGate => ({ kind: 'h', qubit }),
    T = (a: number, b: number, target: number): ShorCoherentGate => ({
      kind: 'ccx',
      controls: [a, b],
      target,
    });
  const E = [
      C(0, 3),
      C(0, 6),
      H(0),
      H(3),
      H(6),
      C(0, 1),
      C(0, 2),
      C(3, 4),
      C(3, 5),
      C(6, 7),
      C(6, 8),
    ],
    R = [
      C(0, 2),
      C(0, 1),
      T(1, 2, 0),
      C(3, 5),
      C(3, 4),
      T(4, 5, 3),
      C(6, 8),
      C(6, 7),
      T(7, 8, 6),
      H(0),
      H(3),
      H(6),
      C(0, 3),
      C(0, 6),
      T(3, 6, 0),
    ];
  return { E, R };
}
function fidelity(s: Sparse, b: number) {
  let norm = 0;
  const projected: Sparse = new Map();
  for (const [k, a] of s) {
    norm += a[0] ** 2 + a[1] ** 2;
    if ((k & 1) === ((k >> 9) & 1)) add(projected, (k >> 1) & 255, a);
  }
  if (norm !== 128) throw new Error('Independent Shor sparse Bell norm invariant');
  let square = 0;
  for (const a of projected.values()) square += a[0] ** 2 + a[1] ** 2;
  return boundedComplexRational(b).f(BigInt(square), BigInt(norm * 2));
}
/** Independently re-enumerate all 381 location faults using sparse
 * computational paths and Bell projection, all 28 external errors, and the
 * per-location uniform-Pauli first-order coefficient. */
export function verifyShorDecodeFirstCoherentFaultAudit(
  input: ShorDecodeFirstCoherentFaultAuditRequest,
  claimed: ShorDecodeFirstCoherentFaultAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(r.maxFaultPatterns) ||
    r.maxFaultPatterns < 1 ||
    r.maxFaultPatterns > 381 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid bounded Shor coherent fault replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    { E, R } = fixedCircuit(),
    start: Sparse = new Map([
      [0, [1, 0]],
      [513, [1, 0]],
    ]),
    encoded = E.reduce(applyGate, start);
  if (
    r.maxFaultPatterns !== 381 ||
    c.logicalRows.length !== 28 ||
    c.recoveryFaultRows.length !== 15
  )
    return mismatch('incomplete logical or fault population');
  try {
    const logical = [
      { qubit: null, pauli: 'I' as const },
      ...Array.from({ length: 9 }, (_, q) =>
        (['X', 'Y', 'Z'] as const).map((pauli) => ({ qubit: q, pauli })),
      ).flat(),
    ];
    for (const [i, err] of logical.entries()) {
      const s = R.reduce(
          applyGate,
          err.qubit === null ? encoded : applyPauli(encoded, err.qubit, err.pauli),
        ),
        f = fidelity(s, b);
      if (
        f.n !== f.d ||
        JSON.stringify(c.logicalRows[i]) !==
          JSON.stringify({ ...err, entanglementFidelity: serializeSignedRational(f) })
      )
        return mismatch('external-error logical Bell channel differs');
    }
    let count = 0,
      failures = 0,
      coefficient = A.f(0n),
      state = encoded;
    for (const [i, g] of R.entries()) {
      state = applyGate(state, g);
      const row = c.recoveryFaultRows[i]!,
        qubits =
          g.kind === 'h'
            ? [g.qubit]
            : g.kind === 'cx'
              ? [g.control, g.target]
              : [...g.controls, g.target],
        n = 4 ** qubits.length - 1;
      if (
        row.operationIndex !== i ||
        JSON.stringify(row.gate) !== JSON.stringify(g) ||
        row.patterns.length !== n
      )
        return mismatch('fault location identity differs');
      let loc = A.f(0n),
        bad = 0;
      for (let k = 1; k <= n; k++) {
        let z = k,
          s = state;
        const fault = [];
        for (const q of qubits) {
          const pauli = paulis[z % 4]!;
          z = Math.floor(z / 4);
          fault.push({ qubit: q, pauli });
          s = applyPauli(s, q, pauli);
        }
        const f = fidelity(R.slice(i + 1).reduce(applyGate, s), b),
          loss = A.sub(A.f(1n), f);
        if (loss.n > 0n) bad++;
        loc = A.add(loc, loss);
        if (
          JSON.stringify(row.patterns[k - 1]) !==
          JSON.stringify({ fault, entanglementFidelity: serializeSignedRational(f) })
        )
          return mismatch('single-fault logical channel differs');
      }
      const mean = A.scale(loc, 1n, BigInt(n));
      if (
        row.rawLogicalFailures !== bad ||
        JSON.stringify(row.meanSingleFaultInfidelity) !==
          JSON.stringify(serializeSignedRational(mean))
      )
        return mismatch('location fidelity aggregate differs');
      count += n;
      failures += bad;
      coefficient = A.add(coefficient, mean);
    }
    const exact = serializeSignedRational(coefficient);
    if (
      JSON.stringify([
        c.preexistingErrorPatterns,
        c.totalFaultPatterns,
        c.rawLogicalFailureCount,
        c.firstOrderUniformLocationFaultCoefficient,
        c.idealCorrectableSpanEstablished,
        c.internalSingleFaultSensitivityDetected,
        c.repeatedCycleFaultToleranceEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([28, count, failures, exact, true, coefficient.n > 0n, false, false])
    )
      return mismatch('full single-fault coefficient or scope differs');
    return {
      status: 'verified-Shor-coherent-terminal-fault-audit' as const,
      certificate: {
        preexistingErrorPatterns: 28,
        totalFaultPatterns: count,
        rawLogicalFailureCount: failures,
        firstOrderUniformLocationFaultCoefficient: exact,
        idealCorrectableSpanEstablished: true as const,
        internalSingleFaultSensitivityDetected: coefficient.n > 0n,
        repeatedCycleFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-coherent-fault-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
