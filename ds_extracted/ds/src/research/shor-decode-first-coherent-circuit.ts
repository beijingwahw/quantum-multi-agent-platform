export type ShorCoherentGate =
  | { readonly kind: 'h'; readonly qubit: number }
  | { readonly kind: 'cx'; readonly control: number; readonly target: number }
  | { readonly kind: 'ccx'; readonly controls: readonly [number, number]; readonly target: number };
export interface ShorDecodeFirstCoherentCircuit {
  readonly encoder: readonly ShorCoherentGate[];
  readonly recovery: readonly ShorCoherentGate[];
}
/** Fixed nine-qubit Shor encoder and specialized terminal coherent
 * majority correction, expressed as an auditable logical gate plan.
 * The output is unencoded; resource counts are source-level only. */
export function shorDecodeFirstCoherentCircuit(): ShorDecodeFirstCoherentCircuit {
  const cx = (control: number, target: number): ShorCoherentGate => ({
      kind: 'cx',
      control,
      target,
    }),
    h = (qubit: number): ShorCoherentGate => ({ kind: 'h', qubit }),
    ccx = (a: number, b: number, target: number): ShorCoherentGate => ({
      kind: 'ccx',
      controls: [a, b],
      target,
    });
  const encoder: ShorCoherentGate[] = [cx(0, 3), cx(0, 6), h(0), h(3), h(6)],
    recovery: ShorCoherentGate[] = [];
  for (const b of [0, 3, 6]) {
    encoder.push(cx(b, b + 1), cx(b, b + 2));
    recovery.push(cx(b, b + 2), cx(b, b + 1), ccx(b + 1, b + 2, b));
  }
  recovery.push(h(0), h(3), h(6), cx(0, 3), cx(0, 6), ccx(3, 6, 0));
  return { encoder, recovery };
}
