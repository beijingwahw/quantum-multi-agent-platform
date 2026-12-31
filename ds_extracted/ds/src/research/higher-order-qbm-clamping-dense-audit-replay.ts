import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type {
  HigherOrderQbmClampingDenseAuditRequest,
  certifyHigherOrderQbmClampingDenseAudit,
} from './higher-order-qbm-clamping-dense-audit.js';
export type HigherOrderQbmClampingDenseAuditReport = ReturnType<
  typeof certifyHigherOrderQbmClampingDenseAudit
>;
/** Independent exact tensor-product matrix replay with literal local
 * Pauli entries, plus independent normalization census. No source
 * sparse bit-flip action or dense audit producer invoked. */
export function verifyHigherOrderQbmClampingDenseAudit(
  input: HigherOrderQbmClampingDenseAuditRequest,
  claimed: HigherOrderQbmClampingDenseAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.model,
    A = boundedComplexRational(m.maximumIntegerBits),
    L = m.labelQubits.length,
    N = L + m.hiddenQubits.length;
  if (
    !Number.isSafeInteger(r.maximumMatrixElements) ||
    r.maximumMatrixElements < 1 ||
    r.maximumMatrixElements > 65536
  )
    throw new RangeError('Invalid QBM dense replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    compiled = r.compilation.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !compiled ||
    N < 1 ||
    L < 1 ||
    N > 8 ||
    4 ** N > r.maximumMatrixElements ||
    m.labelBits.length !== L ||
    m.labelBits.some((x) => !Object.is(x, 0) && !Object.is(x, 1)) ||
    compiled.full.systemQubits !== N ||
    compiled.projected.systemQubits !== N - L
  )
    return mismatch('bounded full and projected dimensions differ');
  const q = new Map([...m.labelQubits, ...m.hiddenQubits].map((id, i) => [id, i]));
  if (q.size !== N || m.terms.length > m.maximumTerms || m.terms.length > 10000)
    return mismatch('source identity or term cap differs');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    from = (re: bigint, im = 0n) => ({ re: A.f(re), im: A.f(im) }),
    table = {
      I: [A.one, A.zero, A.zero, A.one],
      X: [A.zero, A.one, A.one, A.zero],
      Y: [A.zero, from(0n, -1n), from(0n, 1n), A.zero],
      Z: [A.one, A.zero, A.zero, from(-1n)],
    };
  try {
    const features = new Map(m.featureValues.map((x) => [x.id, f(x)])),
      source: Array<{ word: Array<keyof typeof table>; coeff: ReturnType<typeof f> }> = [],
      ids = new Set<string>();
    if (features.size !== m.featureValues.length) return mismatch('duplicate feature identity');
    for (const t of m.terms) {
      if (
        ids.has(t.id) ||
        t.quantumFactors.length + t.featureIds.length < 1 ||
        t.quantumFactors.length + t.featureIds.length > m.maximumOrder ||
        new Set(t.featureIds).size !== t.featureIds.length ||
        new Set(t.quantumFactors.map((x) => x.qubit)).size !== t.quantumFactors.length
      )
        return mismatch('invalid source interaction population');
      ids.add(t.id);
      let coeff = f(t.coefficient);
      const word = Array<keyof typeof table>(N).fill('I');
      for (const id of t.featureIds) {
        const x = features.get(id);
        if (!x) return mismatch('unknown feature');
        coeff = A.mul(coeff, x);
      }
      for (const factor of t.quantumFactors) {
        const i = q.get(factor.qubit);
        if (
          i === undefined ||
          !['X', 'Y', 'Z'].includes(factor.pauli) ||
          (t.featureIds.length && factor.pauli !== 'Z') ||
          (t.trainable && i < L && factor.pauli !== 'Z')
        )
          return mismatch('source violates clamping interaction contract');
        word[i] = factor.pauli;
      }
      source.push({ word, coeff });
    }
    function prepared(
      report: NonNullable<
        HigherOrderQbmClampingDenseAuditRequest['compilation']['certificate']
      >['full'],
    ) {
      const terms = [
          {
            word: Array<keyof typeof table>(report.systemQubits).fill('I'),
            coeff: f(report.identityOffset),
          },
        ],
        seen = new Set<string>();
      let l1 = A.f(0n),
        previous = '';
      for (const t of report.nonidentityTerms) {
        if (
          t.word.length !== report.systemQubits ||
          !/^[IXYZ]+$/.test(t.word) ||
          /^I*$/.test(t.word) ||
          seen.has(t.word) ||
          t.word <= previous
        )
          return null;
        const coeff = f(t.coefficient);
        if (coeff.n === 0n) return null;
        seen.add(t.word);
        previous = t.word;
        l1 = A.add(l1, coeff.n < 0n ? A.neg(coeff) : coeff);
        terms.push({ word: [...t.word] as Array<keyof typeof table>, coeff });
      }
      return report.nonidentityTermCount === seen.size &&
        JSON.stringify(report.shiftedPauliL1Normalization) ===
          JSON.stringify(serializeSignedRational(l1))
        ? terms
        : null;
    }
    const full = prepared(compiled.full),
      projected = prepared(compiled.projected);
    if (!full || !projected) return mismatch('canonical term census or L1 normalization differs');
    const evalElement = (terms: typeof source, x: number, y: number) =>
      terms.reduce((sum, t) => {
        let value: GaussianRational = { re: t.coeff, im: A.f(0n) };
        for (const [i, op] of t.word.entries())
          value = A.cmul(value, table[op][2 * ((y >> i) & 1) + ((x >> i) & 1)]!);
        return A.cadd(sum, value);
      }, A.zero);
    const fullSize = 2 ** N,
      hiddenSize = 2 ** (N - L),
      label = m.labelBits.reduce<number>((sum, b, i) => sum + b * 2 ** i, 0),
      h1 = createHash('sha256'),
      h2 = createHash('sha256');
    for (let x = 0; x < fullSize; x++)
      for (let y = 0; y < fullSize; y++) {
        const a = evalElement(full, x, y);
        if (!eq(a, evalElement(source, x, y)))
          return mismatch('full tensor-product element differs');
        h1.update(JSON.stringify([x, y, A.serialize(a)]) + '\n');
      }
    for (let x = 0; x < hiddenSize; x++)
      for (let y = 0; y < hiddenSize; y++) {
        const a = evalElement(projected, x, y);
        if (!eq(a, evalElement(source, label + x * 2 ** L, label + y * 2 ** L)))
          return mismatch('projected label-block element differs');
        h2.update(JSON.stringify([x, y, A.serialize(a)]) + '\n');
      }
    const d1 = h1.digest('hex'),
      d2 = h2.digest('hex');
    if (
      !Object.is(p.status, 'certified-higher-order-QBM-clamping-dense-audit') ||
      !Object.is(p.scope, 'finite-higher-order-QBM-complex-matrix-clamping-audit') ||
      JSON.stringify([
        c.fullMatrixElements,
        c.projectedMatrixElements,
        c.fullMatrixDigest,
        c.projectedMatrixDigest,
        c.projectedHamiltonianEqualsLabelBlock,
        c.hardwareExecuted,
      ]) !== JSON.stringify([fullSize * fullSize, hiddenSize * hiddenSize, d1, d2, true, false])
    )
      return mismatch('matrix census or digest differs');
    return {
      status: 'verified-higher-order-QBM-clamping-dense-audit' as const,
      certificate: {
        fullMatrixDigest: d1,
        projectedMatrixDigest: d2,
        fullMatrixElements: fullSize * fullSize,
        projectedMatrixElements: hiddenSize * hiddenSize,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'higher-order-QBM-dense-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
