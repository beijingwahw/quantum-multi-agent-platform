import type {
  LocalCircuitSpreadRequest,
  boundLocalCircuitSpread,
} from './css-cleaning-sequence.js';
export type LocalCircuitSpreadReport = ReturnType<typeof boundLocalCircuitSpread>;
/** Replay arbitrary single-site support cones through forward and
 * reverse layer order using set relations; compute distance radii from
 * independent all-pairs shortest paths. No gate matrix or code
 * preservation is implied by support geometry alone. */
export function verifyLocalCircuitSpread(
  input: LocalCircuitSpreadRequest,
  claimed: LocalCircuitSpreadReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.qubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    r.layers.length > 512 ||
    r.layers.reduce((s, x) => s + x.length, 0) > 4096
  )
    throw new RangeError('Invalid bounded circuit spread replay');
  const distance = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)),
  );
  for (const [a, b] of r.edges) {
    if (!safe(a, 0, n - 1) || !safe(b, 0, n - 1) || a === b || distance[a]![b] === 1)
      throw new RangeError('Invalid circuit site graph');
    distance[a]![b] = 1;
    distance[b]![a] = 1;
  }
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        distance[i]![j] = Math.min(distance[i]![j]!, distance[i]![k]! + distance[k]![j]!);
  if (distance.some((x) => x.some((d) => !Number.isFinite(d))))
    throw new RangeError('Circuit site graph must be connected');
  const layers = r.layers.map((layer) => {
    const relation = Array.from({ length: n }, (_, i) => [i]),
      seen = new Set<number>();
    for (const gate of layer) {
      if (
        gate.length === 0 ||
        new Set(gate).size !== gate.length ||
        gate.some((x) => !safe(x, 0, n - 1) || seen.has(x))
      )
        throw new RangeError('Invalid overlapping circuit supports');
      for (const i of gate) {
        relation[i] = [...gate];
        seen.add(i);
      }
    }
    return relation;
  });
  const propagate = (site: number, ordered: typeof layers) => {
    let reached = new Set([site]);
    for (const relation of ordered) reached = new Set([...reached].flatMap((i) => relation[i]!));
    return [...reached].sort((a, b) => a - b);
  };
  const perSite = Array.from({ length: n }, (_, site) => {
      const forward = propagate(site, layers),
        reverse = propagate(site, [...layers].reverse()),
        radius = Math.max(...[...forward, ...reverse].map((i) => distance[site]![i]!));
      return { site, forward, reverse, radius };
    }),
    spreadUpper = Math.max(...perSite.map((x) => x.radius));
  if (
    JSON.stringify([p.spreadUpper, p.perSite, p.codePreservationVerified]) !==
    JSON.stringify([spreadUpper, perSite, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-local-circuit-spread' as const,
    certificate: {
      spreadUpper,
      perSite,
      codePreservationVerified: false as const,
      hardwareExecuted: false as const,
    },
  };
}
