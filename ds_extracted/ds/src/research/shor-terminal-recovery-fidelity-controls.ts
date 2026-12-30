import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyShorDecodeFirstTerminalRecovery } from './shor-decode-first-terminal-recovery.js';
import { verifyShorDecodeFirstTerminalRecovery } from './shor-decode-first-terminal-recovery-replay.js';
type RationalInput = { readonly numerator: number | string; readonly denominator: number | string };
type Axis = 'X' | 'Y' | 'Z';
export interface ShorTerminalRecoveryFidelityControlsRequest {
  readonly states: ReadonlyArray<{
    readonly id: string;
    readonly blochSquared: Readonly<Record<Axis, RationalInput>>;
    readonly measurementBasis: Axis;
  }>;
  readonly injectedQubits: readonly number[];
  readonly maxIntegerBits: number;
  readonly maxConfigurations: number;
}
/** Exact pure-state control metrics from squared Bloch coordinates. For a
 * residual nonidentity Pauli, full-state fidelity is its squared Bloch
 * component. Population overlap is 1 for commuting measurement and
 * 1-r_axis^2 for anticommuting measurement. This exposes population-only
 * blindness without assuming a noise channel or hardware execution. */
export function certifyShorTerminalRecoveryFidelityControls(
  input: ShorTerminalRecoveryFidelityControlsRequest,
) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'exact-pure-state-Shor-terminal-recovery-fidelity-controls' as const;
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
    throw new RangeError('Invalid bounded Shor fidelity control request');
  const configurations = r.states.length * r.injectedQubits.length * 3;
  if (configurations > r.maxConfigurations)
    return { status: 'Shor-fidelity-control-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    one = A.f(1n),
    f = (x: RationalInput) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const proof = certifyShorDecodeFirstTerminalRecovery({ maxPauliPatterns: 28 }),
      v = verifyShorDecodeFirstTerminalRecovery({ maxPauliPatterns: 28 }, proof);
    if (!proof.certificate || !v.certificate)
      return {
        status: 'Shor-fidelity-control-terminal-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const states = r.states.map((s) => ({
      ...s,
      components: { X: f(s.blochSquared.X), Y: f(s.blochSquared.Y), Z: f(s.blochSquared.Z) },
    }));
    if (
      states.some((s) => {
        const a = Object.values(s.components),
          total = a.reduce(A.add, A.f(0n));
        return a.some((x) => x.n < 0n || x.n > x.d) || total.n !== total.d;
      })
    )
      return {
        status: 'Shor-fidelity-control-invalid-pure-state' as const,
        scope,
        certificate: null,
      };
    const state = (s: (typeof states)[number], p: 'I' | Axis): SignedRational =>
        p === 'I' ? one : s.components[p],
      pop = (s: (typeof states)[number], p: 'I' | Axis): SignedRational =>
        p === 'I' || p === s.measurementBasis ? one : A.sub(one, s.components[s.measurementBasis]);
    let raw = A.f(0n),
      rawPop = A.f(0n),
      bare = A.f(0n),
      barePop = A.f(0n);
    const rows = [];
    for (const s of states)
      for (const q of r.injectedQubits)
        for (const p of ['X', 'Y', 'Z'] as const) {
          const row = proof.certificate.rows.find((x) => x.qubit === q && x.pauli === p)!,
            fs = state(s, row.residualLogicalPauli),
            fp = pop(s, row.residualLogicalPauli),
            bs = state(s, p),
            bp = pop(s, p);
          raw = A.add(raw, fs);
          rawPop = A.add(rawPop, fp);
          bare = A.add(bare, bs);
          barePop = A.add(barePop, bp);
          rows.push({
            stateId: s.id,
            qubit: q,
            pauli: p,
            residual: row.residualLogicalPauli,
            noRecoveryStateFidelity: serializeSignedRational(fs),
            noRecoveryPopulationFidelity: serializeSignedRational(fp),
            bareStateFidelity: serializeSignedRational(bs),
            barePopulationFidelity: serializeSignedRational(bp),
          });
        }
    const avg = (x: SignedRational) =>
      serializeSignedRational(A.scale(x, 1n, BigInt(configurations)));
    return {
      status: 'certified-Shor-exact-terminal-fidelity-controls' as const,
      scope,
      certificate: {
        configurations,
        terminalProof: proof,
        rows,
        meanNoRecoveryStateFidelity: avg(raw),
        meanNoRecoveryPopulationFidelity: avg(rawPop),
        meanBareStateFidelity: avg(bare),
        meanBarePopulationFidelity: avg(barePop),
        meanIdealActiveRecoveryStateFidelity: serializeSignedRational(one),
        hardwareExecuted: false as const,
        internalFaultToleranceEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-fidelity-control-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
