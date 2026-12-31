import {
  boundedComplexRational,
  type GaussianRationalInput,
  type GaussianRational,
} from './bounded-complex-rational.js';
import {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from './certified-logical-noise-gate.js';
type MatrixInput = ReadonlyArray<readonly GaussianRationalInput[]>;
export interface CertifiedLogicalCircuitLedgerRequest {
  readonly assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage';
  readonly gates: readonly CertifiedLogicalNoiseGateRequest[];
  readonly intendedComposite: MatrixInput;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Sequential composition of independently certified logical gate/noise/
 * recovery maps on the same fixed code. Memoryless stage composition and
 * fresh recovery environment are explicit model assumptions. */
export function certifyLogicalCircuitLedger(r: CertifiedLogicalCircuitLedgerRequest) {
  const assumptions: unknown = r.assumptions,
    gates = r.gates;
  if (
    assumptions !== 'fresh-declared-noise-and-reset-recovery-environment-per-stage' ||
    gates.length < 1 ||
    gates.length > 8 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 100_000_000
  )
    throw new RangeError('Invalid finite logical circuit ledger request');
  const k = gates[0]!.codeVectors.length,
    d = gates[0]!.codeVectors[0]?.length ?? 0;
  if (
    k < 2 ||
    k > 8 ||
    d < k ||
    d > 16 ||
    r.intendedComposite.length !== k ||
    r.intendedComposite.some((row) => row.length !== k)
  )
    throw new RangeError('Invalid logical circuit dimensions');
  const a = boundedComplexRational(r.maxRationalBits),
    parse = (m: MatrixInput) => m.map((row) => row.map(a.pc)),
    eq = (x: GaussianRational, y: GaussianRational) =>
      a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const canonical = (m: MatrixInput) => JSON.stringify(parse(m).map((row) => row.map(a.serialize)));
  const encoding = canonical(gates[0]!.codeVectors);
  if (gates.some((g) => canonical(g.codeVectors) !== encoding))
    throw new RangeError('Logical circuit stages must use one exact declared code basis');
  if (
    gates.some((g) => !Number.isSafeInteger(g.maxWork) || g.maxWork < 1 || g.maxWork > 20_000_000)
  )
    throw new RangeError('Invalid stage work allowance');
  const reservedWork =
    gates.reduce((sum, g) => sum + g.maxWork, 0) + gates.length * k * k * k + 2 * k * k * k;
  const common = {
    reservedWork,
    scope:
      'sequential-fresh-declared-noise-recovery-maps-not-memory-correlated-device-or-circuit' as const,
  };
  if (reservedWork > r.maxWork)
    return { ...common, status: 'circuit-work-budget-exhausted' as const, ledger: null };
  const mul = (x: GaussianRational[][], y: GaussianRational[][]) =>
    x.map((row) =>
      y[0]!.map((_, j) => row.reduce((s, v, i) => a.cadd(s, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  let composite = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) => (i === j ? a.one : a.zero)),
    ),
    peak = 0,
    uses = 0;
  const stages = [];
  for (const [index, g] of gates.entries()) {
    const result = certifyLogicalNoiseGate(g);
    stages.push({ index, result });
    if (result.status !== 'exact-intended-logical-channel-certified')
      return {
        ...common,
        status: 'logical-circuit-stage-not-certified' as const,
        ledger: { stages, failedStage: index },
      };
    if (result.gate.status !== 'exact-code-preserving-logical-gate')
      throw new Error('Missing certified logical restriction');
    composite = mul(parse(result.gate.certificate.logicalUnitary), composite);
    const env = result.recovery.recovery.minimumEnvironmentQubits;
    peak = Math.max(peak, env);
    uses += env;
  }
  const target = parse(r.intendedComposite);
  let phase: GaussianRational | null = null;
  for (let i = 0; i < k && phase === null; i++)
    for (let j = 0; j < k; j++) {
      const n = a.norm(target[i]![j]!);
      if (n.n !== 0n) {
        phase = a.cscale(a.cmul(composite[i]![j]!, a.conj(target[i]![j]!)), n.d, n.n);
        break;
      }
    }
  const matches =
    phase !== null &&
    a.norm(phase).n === a.norm(phase).d &&
    composite.every((row, i) => row.every((v, j) => eq(v, a.cmul(phase, target[i]![j]!))));
  return {
    ...common,
    status: matches
      ? ('exact-logical-circuit-certified' as const)
      : ('intended-composite-not-matched' as const),
    ledger: {
      stages,
      failedStage: null,
      composite: composite.map((row) => row.map(a.serialize)),
      globalPhase: matches && phase !== null ? a.serialize(phase) : null,
      recoveryResources: {
        peakReusableEnvironmentQubits: peak,
        totalSequentialEnvironmentQubitUses: uses,
        scope: 'these-constructed-recovery-channels-with-fresh-reset-environment' as const,
      },
    },
  };
}
