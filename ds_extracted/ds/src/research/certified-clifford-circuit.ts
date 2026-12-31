import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import { certifyLogicalCircuitLedger } from './certified-logical-circuit-ledger.js';
import type { CertifiedLogicalNoiseGateRequest } from './certified-logical-noise-gate.js';
type Gate1 = 'h' | 'x' | 'y' | 'z' | 's' | 'sdg';
type Gate2 = 'cx' | 'cz';
export interface CertifiedCliffordCircuitRequest {
  readonly logicalQubits: number;
  readonly operations: ReadonlyArray<{
    readonly id: string;
    readonly gate: Gate1 | Gate2;
    /** Explicit little-endian logical bit indices. CX first is control. */
    readonly qubits: readonly number[];
    readonly physical: Omit<CertifiedLogicalNoiseGateRequest, 'intendedLogicalUnitary'>;
  }>;
  readonly assumptions: 'fresh-declared-noise-and-reset-recovery-environment-per-stage';
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Compile finite symbolic Clifford instructions to exact Gaussian-rational
 * projective representatives. H is multiplied by global exp(iπ/4), so its
 * nonzero entries are ±(1+i)/2 with no approximate sqrt(2).
 * Validate the actual declared physical/noise/recovery stages independently. */
export function certifyCliffordCircuit(r: CertifiedCliffordCircuitRequest) {
  const q = r.logicalQubits,
    k = 2 ** q;
  if (
    !Number.isSafeInteger(q) ||
    q < 1 ||
    q > 3 ||
    r.operations.length < 1 ||
    r.operations.length > 8 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 100_000_000
  )
    throw new RangeError('Invalid bounded symbolic Clifford circuit');
  const assumptions: unknown = r.assumptions;
  if (assumptions !== 'fresh-declared-noise-and-reset-recovery-environment-per-stage')
    throw new RangeError('Invalid declared Clifford composition assumptions');
  const a = boundedComplexRational(r.maxRationalBits),
    z = a.zero,
    one = a.one,
    minus = a.cscale(a.one, -1n);
  const imag = { re: a.f(0n), im: a.f(1n) },
    minusImag = a.cscale(imag, -1n),
    h = { re: a.f(1n, 2n), im: a.f(1n, 2n) };
  const seen = new Set<string>();
  const matrices = r.operations.map((op) => {
    const oneQ = ['h', 'x', 'y', 'z', 's', 'sdg'].includes(op.gate),
      twoQ = ['cx', 'cz'].includes(op.gate);
    if (
      !op.id ||
      seen.has(op.id) ||
      (!oneQ && !twoQ) ||
      op.qubits.length !== (oneQ ? 1 : 2) ||
      new Set(op.qubits).size !== op.qubits.length ||
      op.qubits.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= q) ||
      op.physical.codeVectors.length !== k
    )
      throw new RangeError('Invalid symbolic Clifford operation');
    seen.add(op.id);
    const bit = 1 << op.qubits[0]!,
      second = twoQ ? 1 << op.qubits[1]! : 0;
    return Array.from({ length: k }, (_, row) =>
      Array.from({ length: k }, (_, col) => {
        const set = (col & bit) !== 0;
        switch (op.gate) {
          case 'h':
            return row === col || row === (col ^ bit)
              ? set && row & bit
                ? a.cscale(h, -1n)
                : h
              : z;
          case 'x':
            return row === (col ^ bit) ? one : z;
          case 'y':
            return row === (col ^ bit) ? (set ? minusImag : imag) : z;
          case 'z':
            return row === col ? (set ? minus : one) : z;
          case 's':
            return row === col ? (set ? imag : one) : z;
          case 'sdg':
            return row === col ? (set ? minusImag : one) : z;
          case 'cx':
            return row === (set ? col ^ second : col) ? one : z;
          case 'cz':
            return row === col ? (set && col & second ? minus : one) : z;
        }
      }),
    );
  });
  const overhead = matrices.length * (k * k + k * k * k);
  if (overhead >= r.maxWork)
    return {
      status: 'symbolic-work-exhausted' as const,
      ledger: null,
      scope: 'exact-symbolic-clifford-model-not-device' as const,
    };
  const mul = (x: GaussianRational[][], y: GaussianRational[][]) =>
    x.map((row) =>
      y[0]!.map((_, j) => row.reduce((s, v, i) => a.cadd(s, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  const composite = matrices.reduce(
    (p, m) => mul(m, p),
    Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_, j) => (i === j ? one : z))),
  );
  const ledger = certifyLogicalCircuitLedger({
    assumptions: r.assumptions,
    maxRationalBits: r.maxRationalBits,
    maxWork: r.maxWork - overhead,
    intendedComposite: composite.map((row) => row.map(a.serialize)),
    gates: r.operations.map((op, i) => ({
      ...op.physical,
      intendedLogicalUnitary: matrices[i]!.map((row) => row.map(a.serialize)),
    })),
  });
  return {
    status:
      ledger.status === 'exact-logical-circuit-certified'
        ? ('exact-symbolic-clifford-circuit-certified' as const)
        : ('symbolic-clifford-circuit-not-certified' as const),
    ledger,
    sourceMap: r.operations.map((op, index) => ({
      id: op.id,
      gate: op.gate,
      qubits: [...op.qubits],
      stage: index,
    })),
    scope: 'exact-symbolic-clifford-model-not-device' as const,
  };
}
