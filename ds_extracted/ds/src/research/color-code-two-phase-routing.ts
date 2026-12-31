/** Fixed-path, static color-code lattice-surgery resource model.
 * Inspired by arXiv:2612.45424v1, §III-B/C. Not a physical logical-channel
 * certificate: assumes both logical Paulis available along each declared edge. */
export interface ColorCodeRoutingPath {
  readonly id: string;
  readonly vertices: readonly string[];
}
export interface ColorCodeRoutingInstance {
  readonly edges: ReadonlyArray<readonly [string, string]>;
  readonly paths: readonly ColorCodeRoutingPath[];
  readonly reservedDataVertices?: readonly string[];
}
export interface ColorCodeAuxiliaryPlacement {
  readonly id: string;
  readonly auxiliary: string;
  readonly controlPhase: 0 | 1;
}
export type ColorCodeRoutingResult =
  | {
      readonly status: 'feasible';
      readonly placements: readonly ColorCodeAuxiliaryPlacement[];
      readonly candidatesExamined: number;
    }
  | { readonly status: 'infeasible' | 'budget-exhausted'; readonly candidatesExamined: number };

function inspect(instance: ColorCodeRoutingInstance) {
  if (
    instance.paths.length > 32 ||
    instance.edges.length > 8192 ||
    instance.paths.reduce((acc, p) => acc + p.vertices.length, 0) > 1024
  )
    throw new RangeError('Color-code fixed-path instance exceeds bounded size');
  const adjacent = new Map<string, Set<string>>();
  const label = (v: string) => {
    if (typeof v !== 'string' || !v.trim()) throw new RangeError('Invalid routing vertex');
  };
  for (const [a, b] of instance.edges) {
    label(a);
    label(b);
    if (a === b || adjacent.get(a)?.has(b))
      throw new RangeError('Invalid duplicate/self routing edge');
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const neighbors = adjacent.get(x) ?? new Set<string>();
      neighbors.add(y);
      adjacent.set(x, neighbors);
    }
  }
  const counts = new Map<string, number>();
  const endpoints = new Set<string>();
  const ids = new Set<string>();
  for (const path of instance.paths) {
    label(path.id);
    if (
      ids.has(path.id) ||
      path.vertices.length < 3 ||
      new Set(path.vertices).size !== path.vertices.length
    )
      throw new RangeError('Expected unique path IDs and simple paths with interior patch');
    ids.add(path.id);
    for (const [i, v] of path.vertices.entries()) {
      label(v);
      if (i && !adjacent.get(path.vertices[i - 1]!)?.has(v))
        throw new RangeError('Color-code path traverses a missing edge');
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    for (const endpoint of [path.vertices[0]!, path.vertices.at(-1)!]) {
      if (endpoints.has(endpoint)) throw new RangeError('Logical layer shares a data endpoint');
      endpoints.add(endpoint);
    }
  }
  const reserved = new Set(instance.reservedDataVertices ?? []);
  for (const v of reserved) label(v);
  for (const path of instance.paths)
    for (const v of path.vertices.slice(1, -1))
      if (endpoints.has(v) || reserved.has(v))
        throw new RangeError('Route transits a reserved logical data patch');
  return counts;
}

/** Replay physical vertex occupation for the two phases. Auxiliary patch is
 * occupied in both; other vertices are occupied in exactly one phase. */
export function validateColorCodeTwoPhasePlacement(
  instance: ColorCodeRoutingInstance,
  placements: readonly ColorCodeAuxiliaryPlacement[],
): boolean {
  const counts = inspect(instance);
  if (placements.length !== instance.paths.length) return false;
  const byId = new Map(placements.map((p) => [p.id, p]));
  if (byId.size !== placements.length) return false;
  const occupied = [new Set<string>(), new Set<string>()];
  for (const path of instance.paths) {
    const placement = byId.get(path.id);
    if (!placement) return false;
    const declaredPhase: unknown = placement.controlPhase;
    if (declaredPhase !== 0 && declaredPhase !== 1) return false;
    const a = path.vertices.indexOf(placement.auxiliary);
    if (a <= 0 || a >= path.vertices.length - 1 || counts.get(placement.auxiliary) !== 1)
      return false;
    for (const [i, v] of path.vertices.entries()) {
      const phases =
        i === a ? [0, 1] : [i < a ? placement.controlPhase : 1 - placement.controlPhase];
      for (const phase of phases) {
        if (occupied[phase]!.has(v)) return false;
        occupied[phase]!.add(v);
      }
    }
  }
  return true;
}

/** Enumerates phase orientation and one auxiliary representative from each
 * interval between shared vertices. Occupancy on private vertices cannot
 * create cross-path conflicts, so choices with equal intersection signature
 * are interchangeable in this static model. A cap never certifies failure. */
export function solveColorCodeTwoPhasePlacement(
  instance: ColorCodeRoutingInstance,
  maxCandidates: number,
): ColorCodeRoutingResult {
  if (!Number.isSafeInteger(maxCandidates) || maxCandidates < 0 || maxCandidates > 100_000)
    throw new RangeError('Invalid bounded placement budget');
  const counts = inspect(instance);
  if ([...counts.values()].some((n) => n > 2))
    return { status: 'infeasible', candidatesExamined: 0 };
  const domains = instance.paths.map((path) => {
    const candidates: Array<{
      placement: ColorCodeAuxiliaryPlacement;
      shared: ReadonlyArray<readonly [string, number]>;
    }> = [];
    const signatures = new Set<string>();
    for (let a = 1; a < path.vertices.length - 1; a++) {
      const auxiliary = path.vertices[a]!;
      if (counts.get(auxiliary)! !== 1) continue;
      for (const controlPhase of [0, 1] as const) {
        const shared = path.vertices.flatMap((v, i) =>
          counts.get(v)! > 1 ? [[v, i < a ? controlPhase : 1 - controlPhase] as const] : [],
        );
        const signature = JSON.stringify(shared);
        if (signatures.has(signature)) continue;
        signatures.add(signature);
        candidates.push({ placement: { id: path.id, auxiliary, controlPhase }, shared });
      }
    }
    return candidates;
  });
  if (domains.some((d) => d.length === 0)) return { status: 'infeasible', candidatesExamined: 0 };
  const order = domains
    .map((_, i) => i)
    .sort((a, b) => domains[a]!.length - domains[b]!.length || a - b);
  const occupied = [new Set<string>(), new Set<string>()];
  const chosen: ColorCodeAuxiliaryPlacement[] = [];
  let candidatesExamined = 0;
  function search(depth: number): ColorCodeRoutingResult['status'] {
    if (depth === order.length) return 'feasible';
    for (const candidate of domains[order[depth]!]!) {
      if (candidatesExamined === maxCandidates) return 'budget-exhausted';
      candidatesExamined++;
      if (candidate.shared.some(([v, phase]) => occupied[phase]!.has(v))) continue;
      for (const [v, phase] of candidate.shared) occupied[phase]!.add(v);
      chosen.push(candidate.placement);
      const result = search(depth + 1);
      if (result === 'feasible') return result;
      chosen.pop();
      for (const [v, phase] of candidate.shared) occupied[phase]!.delete(v);
      if (result === 'budget-exhausted') return result;
    }
    return 'infeasible';
  }
  const status = search(0);
  if (status !== 'feasible') return { status, candidatesExamined };
  if (!validateColorCodeTwoPhasePlacement(instance, chosen))
    throw new Error('Two-phase placement failed independent occupancy replay');
  return { status: 'feasible', placements: chosen, candidatesExamined };
}
