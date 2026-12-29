import { exactBinary64Units } from '../../utils/exact-binary64.js';
import { QuantumEngineError } from '../../utils/errors.js';
export interface QiskitRelativePhaseAudit {
  readonly statesChecked: number;
  readonly layersChecked: number;
  readonly totalRelativeCostPhaseErrorUnits: string;
  readonly maxLayerRelativePhaseErrorUnits: string;
  readonly toleranceUnits: string;
  readonly exponent2: -1074;
  readonly withinTolerance: boolean;
}
/** Audit actual emitted diagonal gate angles against the simulated basis phases. */
export function auditRelativePhaseArrays(
  scaled: Readonly<Float64Array>,
  h: readonly number[],
  j: ReadonlyArray<{ q1: number; q2: number; v: number }>,
  gammas: readonly number[],
  maxWork = 10_000_000,
): QiskitRelativePhaseAudit {
  const n = h.length,
    dim = 2 ** n;
  if (
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 10_000_000 ||
    n < 1 ||
    n > 20 ||
    scaled.length !== dim ||
    gammas.length < 1 ||
    gammas.some((g) => !Number.isFinite(g) || !Number.isFinite(2 * g)) ||
    h.some((x) => !Number.isFinite(x)) ||
    j.some(
      (c) =>
        !Number.isSafeInteger(c.q1) ||
        !Number.isSafeInteger(c.q2) ||
        c.q1 < 0 ||
        c.q2 <= c.q1 ||
        c.q2 >= n ||
        !Number.isFinite(c.v),
    )
  )
    throw new QuantumEngineError('Qiskit relative phase array admission failed');
  if (dim * gammas.length * (n + j.length + 1) > maxWork)
    throw new QuantumEngineError('Qiskit relative phase audit work bound exceeded');
  const abs = (x: bigint) => (x < 0n ? -x : x);
  let total = 0n,
    max = 0n;
  for (const gamma of gammas) {
    const linear = h.map((v) => exactBinary64Units(2 * gamma * v)),
      pairs = j.map((c) => ({ q1: c.q1, q2: c.q2, units: exactBinary64Units(2 * gamma * c.v) }));
    const anchor = exactBinary64Units(gamma * scaled[0]!);
    let error = 0n;
    for (let state = 0; state < dim; state++) {
      let emitted = 0n;
      for (let q = 0; q < n; q++) if ((state & (1 << q)) !== 0) emitted -= linear[q]!;
      for (const c of pairs) if (((state >>> c.q1) ^ (state >>> c.q2)) & 1) emitted -= c.units;
      const trained = exactBinary64Units(gamma * scaled[state]!) - anchor,
        difference = abs(trained - emitted);
      if (difference > error) error = difference;
    }
    total += error;
    if (error > max) max = error;
  }
  const tolerance = exactBinary64Units(1e-9);
  return {
    statesChecked: dim,
    layersChecked: gammas.length,
    totalRelativeCostPhaseErrorUnits: total.toString(),
    maxLayerRelativePhaseErrorUnits: max.toString(),
    toleranceUnits: tolerance.toString(),
    exponent2: -1074,
    withinTolerance: total <= tolerance,
  };
}
