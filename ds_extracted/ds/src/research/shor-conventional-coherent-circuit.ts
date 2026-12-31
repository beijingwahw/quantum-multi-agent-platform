import {
  shorDecodeFirstCoherentCircuit,
  type ShorCoherentGate,
} from './shor-decode-first-coherent-circuit.js';
export type ShorConventionalGate =
  | ShorCoherentGate
  | { readonly kind: 'x'; readonly qubit: number }
  | { readonly kind: 'prepare-zero'; readonly qubit: number };
export interface ShorConventionalCoherentCircuitRequest {
  /** Literal source includes adjacent H layers as printed; cancel option
   * removes only the explicitly adjacent inverse pair on each leader. */
  readonly cancelAdjacentOuterHadamards: boolean;
}
/** Literal logical construction from the paper's conventional MF listings,
 * with declared preparation fault locations for eight fresh ancillas.
 * Distinguish literal source and explicitly simplified equivalent circuit.
 * There is no assumed equivalence of their internal fault populations. */
export function shorConventionalCoherentCircuit(input: ShorConventionalCoherentCircuitRequest) {
  if (typeof input.cancelAdjacentOuterHadamards !== 'boolean')
    throw new RangeError('Invalid Shor conventional source variant');
  const cx = (control: number, target: number): ShorConventionalGate => ({
      kind: 'cx',
      control,
      target,
    }),
    h = (qubit: number): ShorConventionalGate => ({ kind: 'h', qubit }),
    x = (qubit: number): ShorConventionalGate => ({ kind: 'x', qubit }),
    ccx = (a: number, b: number, target: number): ShorConventionalGate => ({
      kind: 'ccx',
      controls: [a, b],
      target,
    }),
    recovery: ShorConventionalGate[] = Array.from({ length: 8 }, (_, i) => ({
      kind: 'prepare-zero',
      qubit: 9 + i,
    }));
  function block(d: readonly [number, number, number], a: readonly [number, number]) {
    // Extract two adjacent parities, apply the three conditional majority
    // actions via open controls, retain the archived reverse parity pass.
    const parity = [cx(d[0], a[0]), cx(d[1], a[0]), cx(d[1], a[1]), cx(d[2], a[1])];
    recovery.push(
      ...parity,
      x(a[1]),
      ccx(a[0], a[1], d[0]),
      x(a[1]),
      ccx(a[0], a[1], d[1]),
      x(a[0]),
      ccx(a[0], a[1], d[2]),
      x(a[0]),
      ...parity.slice().reverse(),
    );
  }
  for (let j = 0; j < 3; j++) block([3 * j, 3 * j + 1, 3 * j + 2], [9 + 2 * j, 10 + 2 * j]);
  for (const q of [0, 3, 6]) recovery.push(cx(q, q + 2), cx(q, q + 1));
  recovery.push(h(0), h(3), h(6));
  block([0, 3, 6], [15, 16]);
  if (!input.cancelAdjacentOuterHadamards) recovery.push(h(0), h(3), h(6), h(0), h(3), h(6));
  recovery.push(cx(0, 6), cx(0, 3));
  const counts = { cx: 0, ccx: 0, h: 0, x: 0, 'prepare-zero': 0 };
  for (const g of recovery) counts[g.kind]++;
  const faultPatterns =
    15 * counts.cx + 63 * counts.ccx + 3 * (counts.h + counts.x + counts['prepare-zero']);
  return {
    encoder: shorDecodeFirstCoherentCircuit().encoder,
    recovery,
    counts,
    allocatedCircuitQubits: 17,
    sourceFaultPatterns: faultPatterns,
  };
}
