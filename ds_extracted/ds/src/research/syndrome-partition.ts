/**
 * Shor-style syndrome extraction in a maximally modular QEC architecture.
 * Checks in one phase must have disjoint data-module supports. This is a
 * static conflict-graph certificate, not a probabilistic HEG or decoder model.
 */

export interface SyndromeCheck {
  readonly id: string;
  readonly phase: 'X' | 'Z';
  readonly modules: readonly number[];
}

export interface SyndromeGroup {
  readonly phase: SyndromeCheck['phase'];
  readonly checkIds: readonly string[];
}

export interface SyndromePhasePlan {
  readonly phase: SyndromeCheck['phase'];
  readonly groups: readonly SyndromeGroup[];
  readonly lowerBound: number;
  readonly upperBound: number;
  readonly optimality: 'proven-optimal' | 'feasible-unproven';
  readonly searchNodes: number;
}

export interface SyndromePartition {
  readonly phases: readonly SyndromePhasePlan[];
  /** Sequential X then Z group count; not the elapsed network time. */
  readonly totalGroups: number;
}

interface Graph {
  readonly checks: readonly SyndromeCheck[];
  readonly neighbors: ReadonlyArray<ReadonlySet<number>>;
  readonly moduleDegreeLowerBound: number;
}

const PHASES = ['X', 'Z'] as const;
const MAX_EXACT_CHECKS = 24;

function checkDomain(moduleCount: number, checks: readonly SyndromeCheck[]): void {
  if (!Number.isSafeInteger(moduleCount) || moduleCount < 1 || checks.length === 0) {
    throw new RangeError('a positive safe module count and nonempty checks are required');
  }
  const ids = new Set<string>();
  for (const check of checks) {
    validateId(check.id);
    if (ids.has(check.id)) throw new Error('check IDs must be nonempty and unique');
    ids.add(check.id);
    validatePhase(check.phase);
    if (
      check.modules.length === 0 ||
      new Set(check.modules).size !== check.modules.length ||
      check.modules.some((q) => !Number.isSafeInteger(q) || q < 0 || q >= moduleCount)
    ) {
      throw new RangeError('check support must be nonempty, unique and within module domain');
    }
  }
}

function validateId(value: unknown): void {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error('check IDs must be nonempty and unique strings');
  }
}

function validatePhase(value: unknown): void {
  if (value !== 'X' && value !== 'Z') throw new Error('check phase must be X or Z');
}

/** Input order is not a scheduling tie-breaker. */
function idOrder(a: SyndromeCheck, b: SyndromeCheck): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function graphOf(checks: readonly SyndromeCheck[]): Graph {
  const neighbors = checks.map(() => new Set<number>());
  const byModule = new Map<number, number[]>();
  let lowerBound = checks.length === 0 ? 0 : 1;
  for (let i = 0; i < checks.length; i++) {
    for (const q of checks[i]!.modules) {
      const prior = byModule.get(q) ?? [];
      for (const j of prior) {
        neighbors[i]!.add(j);
        neighbors[j]!.add(i);
      }
      prior.push(i);
      byModule.set(q, prior);
      lowerBound = Math.max(lowerBound, prior.length);
    }
  }
  return { checks, neighbors, moduleDegreeLowerBound: lowerBound };
}

/** Independent odd-cycle lower bound: non-bipartite conflict graph needs >= 3. */
function isBipartite(graph: Graph): boolean {
  const colors = new Array<number>(graph.checks.length).fill(-1);
  for (let root = 0; root < colors.length; root++) {
    if (colors[root] !== -1) continue;
    colors[root] = 0;
    const queue = [root];
    for (const u of queue) {
      for (const v of graph.neighbors[u]!) {
        if (colors[v] === colors[u]) return false;
        if (colors[v] === -1) {
          colors[v] = 1 - colors[u]!;
          queue.push(v);
        }
      }
    }
  }
  return true;
}

function usedColors(graph: Graph, colors: readonly number[], vertex: number): Set<number> {
  const used = new Set<number>();
  for (const neighbor of graph.neighbors[vertex]!) {
    const color = colors[neighbor]!;
    if (color >= 0) used.add(color);
  }
  return used;
}

/** DSATUR ordering (saturation, degree, canonical ID order). */
function nextVertex(graph: Graph, colors: readonly number[]): number {
  let best = -1;
  let saturation = -1;
  let degree = -1;
  for (let i = 0; i < colors.length; i++) {
    if (colors[i] !== -1) continue;
    const s = usedColors(graph, colors, i).size;
    const d = graph.neighbors[i]!.size;
    if (s > saturation || (s === saturation && d > degree)) {
      best = i;
      saturation = s;
      degree = d;
    }
  }
  return best;
}

function greedyColor(graph: Graph): number[] {
  const colors = new Array<number>(graph.checks.length).fill(-1);
  for (;;) {
    const vertex = nextVertex(graph, colors);
    if (vertex < 0) break;
    const used = usedColors(graph, colors, vertex);
    let color = 0;
    while (used.has(color)) color++;
    colors[vertex] = color;
  }
  return colors;
}

interface SearchBudget {
  nodes: number;
  readonly limit: number;
}

type SearchResult = 'found' | 'impossible' | 'exhausted';

/** Completeness up to a declared node budget. Restrict the next unused color
 * by color-label symmetry; a budget exhaustion never certifies impossibility. */
function colorWithLimit(
  graph: Graph,
  colors: number[],
  k: number,
  maxUsed: number,
  budget: SearchBudget,
): SearchResult {
  if (budget.nodes >= budget.limit) return 'exhausted';
  budget.nodes++;
  const vertex = nextVertex(graph, colors);
  if (vertex < 0) return 'found';
  const used = usedColors(graph, colors, vertex);
  for (let c = 0; c <= Math.min(k - 1, maxUsed + 1); c++) {
    if (used.has(c)) continue;
    colors[vertex] = c;
    const result = colorWithLimit(graph, colors, k, Math.max(maxUsed, c), budget);
    if (result === 'found') return result;
    colors[vertex] = -1;
    if (result === 'exhausted') return result;
  }
  return 'impossible';
}

function groupsOf(
  graph: Graph,
  phase: SyndromeCheck['phase'],
  colors: readonly number[],
): SyndromeGroup[] {
  const groups = new Map<number, string[]>();
  for (let i = 0; i < colors.length; i++) {
    const color = colors[i]!;
    const ids = groups.get(color) ?? [];
    ids.push(graph.checks[i]!.id);
    groups.set(color, ids);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, checkIds]) => ({ phase, checkIds }));
}

function phasePlan(
  checks: readonly SyndromeCheck[],
  phase: SyndromeCheck['phase'],
  nodeLimit: number,
): SyndromePhasePlan {
  const graph = graphOf(checks.filter((c) => c.phase === phase).sort(idOrder));
  const budget: SearchBudget = { nodes: 0, limit: nodeLimit };
  let lowerBound = Math.max(graph.moduleDegreeLowerBound, isBipartite(graph) ? 0 : 3);
  let incumbent = groupsOf(graph, phase, greedyColor(graph));
  // A full proof search is only attempted on declared small graphs.
  if (graph.checks.length <= MAX_EXACT_CHECKS) {
    while (lowerBound < incumbent.length && budget.nodes < budget.limit) {
      const colors = new Array<number>(graph.checks.length).fill(-1);
      const result = colorWithLimit(graph, colors, lowerBound, -1, budget);
      if (result === 'exhausted') break;
      if (result === 'impossible') {
        lowerBound++;
      } else {
        incumbent = groupsOf(graph, phase, colors);
      }
    }
  }
  return {
    phase,
    groups: incumbent,
    lowerBound,
    upperBound: incumbent.length,
    optimality: lowerBound === incumbent.length ? 'proven-optimal' : 'feasible-unproven',
    searchNodes: budget.nodes,
  };
}

/** Verify feasibility independently of search status or claimed optimality. */
export function validateSyndromePartition(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  groups: readonly SyndromeGroup[],
): { readonly valid: boolean; readonly reasons: readonly string[] } {
  checkDomain(moduleCount, checks);
  const byId = new Map(checks.map((c) => [c.id, c]));
  const seen = new Set<string>();
  const reasons: string[] = [];
  let seenZ = false;
  for (const group of groups) {
    validatePhase(group.phase);
    if (group.phase === 'Z') seenZ = true;
    else if (seenZ) reasons.push('phase-order');
    if (group.checkIds.length === 0) reasons.push('empty-group');
    const modules = new Set<number>();
    for (const id of group.checkIds) {
      const check = byId.get(id);
      if (!check) {
        reasons.push(`unknown-check:${id}`);
        continue;
      }
      if (seen.has(id)) reasons.push(`duplicate-check:${id}`);
      seen.add(id);
      if (check.phase !== group.phase) reasons.push(`wrong-phase:${id}`);
      for (const q of check.modules) {
        if (modules.has(q)) reasons.push(`shared-module:${q}`);
        modules.add(q);
      }
    }
  }
  for (const check of checks) if (!seen.has(check.id)) reasons.push(`missing-check:${check.id}`);
  return { valid: reasons.length === 0, reasons };
}

/** Each phase is planned separately. nodeLimit applies per phase (0 disables
 * backtracking); degree/odd-cycle lower bounds can still establish optimality. */
export function planSyndromeExtraction(
  moduleCount: number,
  checks: readonly SyndromeCheck[],
  nodeLimit = 50_000,
): SyndromePartition {
  checkDomain(moduleCount, checks);
  if (!Number.isSafeInteger(nodeLimit) || nodeLimit < 0 || nodeLimit > 1_000_000) {
    throw new RangeError('search node limit must be a safe integer in [0, 1000000]');
  }
  const phases = PHASES.map((phase) => phasePlan(checks, phase, nodeLimit));
  const groups = phases.flatMap((phase) => phase.groups);
  const certificate = validateSyndromePartition(moduleCount, checks, groups);
  if (!certificate.valid) throw new Error('internal syndrome partition certificate failed');
  return { phases, totalGroups: groups.length };
}
