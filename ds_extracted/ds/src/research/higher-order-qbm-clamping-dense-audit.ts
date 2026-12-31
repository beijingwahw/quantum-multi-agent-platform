import { createHash } from 'node:crypto';
import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  HigherOrderQbmClampingRequest,
  compileHigherOrderQbmClamping,
} from './higher-order-qbm-clamping.js';
export type HigherOrderQbmClampingReport = ReturnType<typeof compileHigherOrderQbmClamping>;
export interface HigherOrderQbmClampingDenseAuditRequest {
  readonly model: HigherOrderQbmClampingRequest;
  readonly compilation: HigherOrderQbmClampingReport;
  readonly maximumMatrixElements: number;
}
/** Exhaust all finite complex Pauli matrix entries. The original source
 * uses sparse Pauli action; the projected Hamiltonian is directly
 * checked against the label-indexed full matrix block. */
export function certifyHigherOrderQbmClampingDenseAudit(
  input: HigherOrderQbmClampingDenseAuditRequest,
) {
  const r = structuredClone(input),
    m = r.model,
    A = boundedComplexRational(m.maximumIntegerBits),
    scope = 'finite-higher-order-QBM-complex-matrix-clamping-audit' as const;
  if (
    !Number.isSafeInteger(r.maximumMatrixElements) ||
    r.maximumMatrixElements < 1 ||
    r.maximumMatrixElements > 65536
  )
    throw new RangeError('Invalid QBM dense cap');
  const N = m.labelQubits.length + m.hiddenQubits.length,
    L = m.labelQubits.length;
  if (
    N < 1 ||
    L < 1 ||
    m.labelBits.length !== L ||
    m.labelBits.some((b) => !Object.is(b, 0) && !Object.is(b, 1)) ||
    N > 8 ||
    4 ** N > r.maximumMatrixElements
  )
    return { status: 'higher-order-QBM-dense-cap-withheld' as const, scope, certificate: null };
  const c = r.compilation.certificate;
  if (!c)
    return { status: 'higher-order-QBM-compilation-withheld' as const, scope, certificate: null };
  if (
    m.terms.length > m.maximumTerms ||
    m.terms.length > 10000 ||
    c.full.systemQubits !== N ||
    c.projected.systemQubits !== N - L
  )
    return {
      status: 'higher-order-QBM-dense-dimension-mismatch' as const,
      scope,
      certificate: null,
    };
  const qubits = [...m.labelQubits, ...m.hiddenQubits],
    qIndex = new Map(qubits.map((q, i) => [q, i])),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d;
  if (qIndex.size !== N) throw new RangeError('Duplicate QBM qubit');
  try {
    const features = new Map(m.featureValues.map((x) => [x.id, f(x)]));
    if (features.size !== m.featureValues.length) throw new RangeError('Duplicate QBM feature');
    const source = m.terms.map((t) => {
      let coeff = f(t.coefficient);
      for (const id of t.featureIds) {
        const x = features.get(id);
        if (!x) throw new RangeError('Unknown QBM feature');
        coeff = A.mul(coeff, x);
      }
      const factors = t.quantumFactors.map((x) => {
        const i = qIndex.get(x.qubit);
        if (i === undefined) throw new RangeError('Unknown QBM qubit');
        return { i, pauli: x.pauli };
      });
      if (
        new Set(factors.map((x) => x.i)).size !== factors.length ||
        new Set(t.featureIds).size !== t.featureIds.length
      )
        throw new RangeError('Repeated QBM factor');
      return { factors, coeff };
    });
    const fullSize = 2 ** N,
      hiddenSize = 2 ** (N - L),
      label = m.labelBits.reduce<number>((a, b, i) => a + b * 2 ** i, 0),
      hashFull = createHash('sha256'),
      hashProjected = createHash('sha256');
    function directColumn(x: number) {
      const col = Array.from({ length: fullSize }, () => A.zero);
      for (const t of source) {
        let target = x,
          value: GaussianRational = { re: t.coeff, im: A.f(0n) };
        for (const { i, pauli } of t.factors) {
          const occupied = Boolean((x >> i) & 1);
          if (pauli === 'Z') value = A.cscale(value, occupied ? -1n : 1n);
          else if (pauli === 'X') target ^= 1 << i;
          else if (Object.is(pauli, 'Y')) {
            target ^= 1 << i;
            value = A.cmul(value, { re: A.f(0n), im: A.f(occupied ? -1n : 1n) });
          } else throw new RangeError('Invalid QBM Pauli');
        }
        col[target] = A.cadd(col[target]!, value);
      }
      return col;
    }
    function compiledElement(
      report: NonNullable<
        HigherOrderQbmClampingDenseAuditRequest['compilation']['certificate']
      >['full'],
      x: number,
      y: number,
    ) {
      let total: GaussianRational =
        x === y ? { re: f(report.identityOffset), im: A.f(0n) } : A.zero;
      for (const t of report.nonidentityTerms) {
        if (t.word.length !== report.systemQubits || !/^[IXYZ]+$/.test(t.word))
          throw new RangeError('Invalid compiled Pauli word');
        let value: GaussianRational = { re: f(t.coefficient), im: A.f(0n) };
        for (let i = 0; i < report.systemQubits; i++) {
          const a = (x >> i) & 1,
            b = (y >> i) & 1,
            p = t.word[i]!;
          if (p === 'I' || p === 'Z') {
            if (a !== b) {
              value = A.zero;
              break;
            }
            if (p === 'Z' && a) value = A.cscale(value, -1n);
          } else {
            if (a === b) {
              value = A.zero;
              break;
            }
            if (p === 'Y') value = A.cmul(value, { re: A.f(0n), im: A.f(a ? -1n : 1n) });
          }
        }
        total = A.cadd(total, value);
      }
      return total;
    }
    for (let x = 0; x < fullSize; x++) {
      const col = directColumn(x);
      for (let y = 0; y < fullSize; y++) {
        const val = compiledElement(c.full, x, y);
        if (!eq(val, col[y]!))
          return {
            status: 'higher-order-QBM-full-matrix-mismatch' as const,
            scope,
            certificate: null,
          };
        hashFull.update(JSON.stringify([x, y, A.serialize(val)]) + '\n');
      }
    }
    for (let x = 0; x < hiddenSize; x++) {
      const col = directColumn(label + x * 2 ** L);
      for (let y = 0; y < hiddenSize; y++) {
        const val = compiledElement(c.projected, x, y);
        if (!eq(val, col[label + y * 2 ** L]!))
          return {
            status: 'higher-order-QBM-projected-matrix-mismatch' as const,
            scope,
            certificate: null,
          };
        hashProjected.update(JSON.stringify([x, y, A.serialize(val)]) + '\n');
      }
    }
    return {
      status: 'certified-higher-order-QBM-clamping-dense-audit' as const,
      scope,
      certificate: {
        fullMatrixElements: fullSize * fullSize,
        projectedMatrixElements: hiddenSize * hiddenSize,
        fullMatrixDigest: hashFull.digest('hex'),
        projectedMatrixDigest: hashProjected.digest('hex'),
        projectedHamiltonianEqualsLabelBlock: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-dense-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
