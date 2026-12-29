import { integerSymmetricInertia } from '../utils/rational-inertia.js';
/** Internal exact Hermitian inertia for one/two-qubit integer Pauli sums.
 * A positive global denominator does not affect inertia. */
export function integerPauliInertia(qubits: number, terms: ReadonlyMap<string, bigint>) {
  if (qubits !== 1 && qubits !== 2)
    throw new RangeError('Bounded Pauli inertia supports one/two qubits');
  const D = 1 << qubits,
    re = Array.from({ length: D }, () => Array<bigint>(D).fill(0n)),
    im = re.map((row) => row.slice());
  for (const [pauli, v] of terms) {
    if (pauli.length !== qubits || /[^IXYZ]/.test(pauli))
      throw new RangeError('Invalid Pauli inertia support');
    for (let word = 0; word < D; word++) {
      let target = word,
        phase = 0;
      for (let q = 0; q < qubits; q++) {
        const b = 1 << (qubits - 1 - q),
          x = (word & b) !== 0,
          axis = pauli[q]!;
        if (axis === 'X' || axis === 'Y') target ^= b;
        if (axis === 'Y') phase += x ? 3 : 1;
        if (axis === 'Z' && x) phase += 2;
      }
      phase %= 4;
      if (phase % 2 === 0) re[target]![word]! += phase === 0 ? v : -v;
      else im[target]![word]! += phase === 1 ? v : -v;
    }
  }
  const real = Array.from({ length: 2 * D }, (_, i) =>
    Array.from({ length: 2 * D }, (_, j) =>
      i < D ? (j < D ? re[i]![j]! : -im[i]![j - D]!) : j < D ? im[i - D]![j]! : re[i - D]![j - D]!,
    ),
  );
  const inertia = integerSymmetricInertia(real);
  if (inertia.negative % 2 || inertia.zero % 2 || inertia.positive % 2)
    throw new Error('Broken Hermitian inertia duplication');
  return { negative: inertia.negative / 2, zero: inertia.zero / 2, positive: inertia.positive / 2 };
}
