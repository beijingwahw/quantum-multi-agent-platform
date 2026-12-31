/** Explicit finite routing-edge capability model. An absent map retains
 * the paper's color-code-compatible graph assumption, never verifies a
 * physical measurement implementation. A supplied map must cover every
 * undirected edge exactly once and may withhold either parity type. */
export interface ColorCodeEdgeCapability {
  readonly edge: readonly [string, string];
  readonly supportsXX: boolean;
  readonly supportsZZ: boolean;
}
export type ColorCodeParityMeasurement = 'XX' | 'ZZ';
export function colorCodeEdgeCapabilities(
  edges: ReadonlyArray<readonly [string, string]>,
  capabilities?: readonly ColorCodeEdgeCapability[],
) {
  const key = (a: string, b: string) => JSON.stringify(a < b ? [a, b] : [b, a]),
    known = new Set(edges.map(([a, b]) => key(a, b))),
    map = new Map<string, ColorCodeEdgeCapability>();
  if (capabilities !== undefined) {
    if (capabilities.length !== edges.length)
      throw new RangeError('Complete edge capability map required');
    for (const c of capabilities) {
      const k = key(c.edge[0], c.edge[1]);
      if (
        !known.has(k) ||
        map.has(k) ||
        typeof c.supportsXX !== 'boolean' ||
        typeof c.supportsZZ !== 'boolean'
      )
        throw new RangeError('Invalid duplicate or unknown edge capability');
      map.set(k, c);
    }
  }
  return {
    model:
      capabilities === undefined
        ? ('assumed-both-parities-compatible' as const)
        : ('declared-complete-edge-capabilities' as const),
    supports(a: string, b: string, parity: ColorCodeParityMeasurement) {
      const k = key(a, b);
      if (!known.has(k)) return false;
      if (capabilities === undefined) return true;
      const c = map.get(k)!;
      return parity === 'XX' ? c.supportsXX : c.supportsZZ;
    },
  };
}
