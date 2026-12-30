import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyShorDecodeFirstTerminalRecovery } from './shor-decode-first-terminal-recovery-replay.js';
import type { ShorPhysicalPauli } from './shor-decode-first-terminal-recovery.js';
import type {
  ShorTerminalRecoveryFidelityControlsRequest,
  certifyShorTerminalRecoveryFidelityControls,
} from './shor-terminal-recovery-fidelity-controls.js';
export type ShorTerminalRecoveryFidelityControlsReport = ReturnType<
  typeof certifyShorTerminalRecoveryFidelityControls
>;
/** Independently replay ideal controls using the fixed syndrome proof and
 * squared Pauli expectations. Verify every configuration and the exact
 * normalized aggregate rather than comparing rounded tomography metrics. */
export function verifyShorTerminalRecoveryFidelityControls(
  input: ShorTerminalRecoveryFidelityControlsRequest,
  claimed: ShorTerminalRecoveryFidelityControlsReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.states.length, 1, 256) ||
    !safe(r.injectedQubits.length, 1, 9) ||
    new Set(r.injectedQubits).size !== r.injectedQubits.length ||
    r.injectedQubits.some((x) => !safe(x, 0, 8)) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxConfigurations, 1, 6912) ||
    new Set(r.states.map((x) => x.id)).size !== r.states.length ||
    r.states.some(
      (x) =>
        typeof x.id !== 'string' || !x.id.trim() || !['X', 'Y', 'Z'].includes(x.measurementBasis),
    )
  )
    throw new RangeError('Invalid bounded Shor fidelity control replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    count = r.states.length * r.injectedQubits.length * 3,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    count > r.maxConfigurations ||
    c.configurations !== count ||
    c.rows.length !== count ||
    !Object.is(c.hardwareExecuted, false) ||
    !Object.is(c.internalFaultToleranceEstablished, false)
  )
    return mismatch('configuration population or evidence scope differs');
  const v = verifyShorDecodeFirstTerminalRecovery({ maxPauliPatterns: 28 }, c.terminalProof);
  if (!v.certificate || Object.is(c.terminalProof.certificate, null))
    return mismatch('Shor terminal proof replay withheld');
  try {
    const map = new Map(
      c.terminalProof.certificate.rows
        .filter((row) => row.qubit !== null)
        .map((row) => [[row.qubit, row.pauli].join(':'), row.residualLogicalPauli]),
    );
    let k = 0;
    const totals = Array.from({ length: 4 }, () => A.f(0n));
    for (const s of r.states) {
      const f = (q: { numerator: number | string; denominator: number | string }) =>
          A.pc({ realNumerator: q.numerator, imaginaryNumerator: 0, denominator: q.denominator })
            .re,
        x = f(s.blochSquared.X),
        y = f(s.blochSquared.Y),
        z = f(s.blochSquared.Z),
        mass = A.add(A.add(x, y), z),
        vals = { I: A.f(1n), X: x, Y: y, Z: z };
      if ([x, y, z].some((t) => t.n < 0n) || mass.n !== mass.d)
        return mismatch('non-pure squared Bloch input');
      const pop = (pauli: ShorPhysicalPauli) =>
        pauli === 'I' || pauli === s.measurementBasis
          ? vals.I
          : A.sub(vals.I, vals[s.measurementBasis]);
      for (const q of r.injectedQubits)
        for (const pauli of ['X', 'Y', 'Z'] as const) {
          const residual = map.get([q, pauli].join(':'));
          if (residual === undefined) return mismatch('missing error syndrome');
          const metrics = [vals[residual], pop(residual), vals[pauli], pop(pauli)],
            row = c.rows[k++]!;
          const expected = {
            stateId: s.id,
            qubit: q,
            pauli,
            residual,
            noRecoveryStateFidelity: serializeSignedRational(metrics[0]!),
            noRecoveryPopulationFidelity: serializeSignedRational(metrics[1]!),
            bareStateFidelity: serializeSignedRational(metrics[2]!),
            barePopulationFidelity: serializeSignedRational(metrics[3]!),
          };
          if (JSON.stringify(row) !== JSON.stringify(expected))
            return mismatch('configuration fidelity differs');
          for (const [i, t] of metrics.entries()) totals[i] = A.add(totals[i]!, t);
        }
    }
    const means = totals.map((x) => serializeSignedRational(A.scale(x, 1n, BigInt(count))));
    if (
      JSON.stringify([
        c.meanNoRecoveryStateFidelity,
        c.meanNoRecoveryPopulationFidelity,
        c.meanBareStateFidelity,
        c.meanBarePopulationFidelity,
        c.meanIdealActiveRecoveryStateFidelity,
      ]) !== JSON.stringify([...means, serializeSignedRational(A.f(1n))])
    )
      return mismatch('mean fidelity differs');
    return {
      status: 'verified-Shor-exact-terminal-fidelity-controls' as const,
      certificate: {
        configurations: count,
        meanNoRecoveryStateFidelity: means[0]!,
        meanNoRecoveryPopulationFidelity: means[1]!,
        meanBareStateFidelity: means[2]!,
        meanBarePopulationFidelity: means[3]!,
        idealActiveRecoveryStateFidelity: serializeSignedRational(A.f(1n)),
        internalFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-fidelity-control-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
