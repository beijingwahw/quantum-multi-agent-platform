/**
 * Network topology: nodes joined by heralded quantum links. Path utilities
 * (shortest path, k shortest simple paths) operate on small graphs, so plain
 * BFS/DFS enumeration is exact and dependency-free.
 */

import { SchedError } from "../core/errors.js";

export interface LinkSpec {
  readonly id: string;
  readonly a: string;
  readonly b: string;
  /** Heralded attempt success probability per round. */
  readonly p: number;
  /** Memory slots per link end (attempt parallelism / stored pairs). */
  readonly slots: number;
  /** Fidelity of a freshly generated elementary pair. */
  readonly f0: number;
}

export interface NetSpec {
  readonly nodes: readonly string[];
  readonly links: readonly LinkSpec[];
  /** Memory depolarization time constant T₂ in rounds (undefined = perfect memories). */
  readonly t2?: number;
  /** Bell-state-measurement success probability at repeater nodes. */
  readonly qSwap: number;
  /** Cutoff: discard a pair whose older end qubit exceeds this age (rounds). */
  readonly cutOff?: number;
}

export interface PathInfo {
  /** Link ids from src to dst. */
  readonly links: string[];
  /** Serial geometric setup cost proxy Σ 1/p_e (not parallel completion time). */
  readonly et: number;
}

/**
 * Structural validation of a NetSpec at construction. Without it two silent
 * corruption channels stay open: a link whose endpoint is not in `nodes` was
 * dropped from the adjacency by `?.` (paths change with no error), and a
 * duplicate link id made `linkById` silently keep only the last entry.
 */
function validateSpec(spec: NetSpec): void {
  const nodes = new Set(spec.nodes);
  if(nodes.size!==spec.nodes.length||spec.nodes.some(n=>n.length===0))throw new SchedError("TOPOLOGY_SPEC","duplicate or empty node identifier");
  const seenIds = new Set<string>();
  const prob = (name: string, v: number, where: string): void => {
    if (!Number.isFinite(v) || v < 0 || v > 1)
      throw new SchedError("TOPOLOGY_SPEC", `${where}: ${name}=${v} outside [0,1]`);
  };
  for (const l of spec.links) {
    const where = `link '${l.id}'`;
    if (l.id.length === 0) throw new SchedError("TOPOLOGY_SPEC", "link id must be non-empty");
    if (seenIds.has(l.id))
      throw new SchedError("TOPOLOGY_SPEC", `duplicate link id '${l.id}' (linkById would silently keep only the last)`);
    seenIds.add(l.id);
    if (!nodes.has(l.a) || !nodes.has(l.b))
      throw new SchedError("TOPOLOGY_SPEC", `${where}: endpoint '${nodes.has(l.a) ? l.b : l.a}' is not in nodes — the link would be silently dropped from the adjacency`);
    if (l.a === l.b) throw new SchedError("TOPOLOGY_SPEC", `${where}: self-loop (${l.a}→${l.b})`);
    prob("p", l.p, where);
    prob("f0", l.f0, where);
    if (!Number.isSafeInteger(l.slots) || l.slots < 1)
      throw new SchedError("TOPOLOGY_SPEC", `${where}: slots=${l.slots} is not an integer ≥ 1`);
  }
  prob("qSwap", spec.qSwap, "net");
  if (spec.t2 !== undefined && !(spec.t2 > 0))
    throw new SchedError("TOPOLOGY_SPEC", `t2=${spec.t2} must be > 0 (use undefined for perfect memory)`);
  if (spec.cutOff !== undefined && (!Number.isInteger(spec.cutOff) || spec.cutOff < 0))
    throw new SchedError("TOPOLOGY_SPEC", `cutOff=${spec.cutOff} is not an integer ≥ 0`);
}

export class Topology {
  private readonly adj = new Map<string, Array<{ to: string; link: LinkSpec }>>();
  readonly linkById = new Map<string, LinkSpec>();

  constructor(readonly spec: NetSpec) {
    validateSpec(spec);
    for (const n of spec.nodes) this.adj.set(n, []);
    for (const l of spec.links) {
      this.linkById.set(l.id, l);
      this.adj.get(l.a)!.push({ to: l.b, link: l }); // endpoints validated above
      this.adj.get(l.b)!.push({ to: l.a, link: l });
    }
  }

  neighbors(n: string): Array<{ to: string; link: LinkSpec }> {
    return this.adj.get(n) ?? [];
  }

  /** BFS shortest path (fewest hops); returns null if disconnected. */
  shortestPath(src: string, dst: string): PathInfo | null {
    if(!this.adj.has(src)||!this.adj.has(dst))throw new SchedError("TOPOLOGY_SPEC","unknown path endpoint");
    if (src === dst) return { links: [], et: 0 };
    const prev = new Map<string, { node: string; link: LinkSpec }>();
    const seen = new Set([src]);
    const queue = [src];
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === undefined) break; // length > 0 guard makes this unreachable; keeps the type honest
      for (const { to, link } of this.neighbors(cur)) {
        if (seen.has(to)) continue;
        seen.add(to);
        prev.set(to, { node: cur, link });
        if (to === dst) {
          const links: string[] = [];
          let walk = dst;
          while (walk !== src) {
            const step = prev.get(walk);
            if (!step) return null;
            links.unshift(step.link.id);
            walk = step.node;
          }
          return { links, et: this.pathEt(links) };
        }
        queue.push(to);
      }
    }
    return null;
  }

  /**
   * Exact k shortest simple paths by (hops, then serial ET proxy).
   * Complete each hop layer before sorting it; a bounded search which
   * cannot prove the requested prefix fails closed instead of returning
   * the first 200 DFS completions as a false optimum.
   */
  kShortestPaths(src:string,dst:string,k:number,maxSearchWork=100000):PathInfo[]{
    if(!this.adj.has(src)||!this.adj.has(dst)||!Number.isSafeInteger(k)||k<1||k>1000||
       !Number.isSafeInteger(maxSearchWork)||maxSearchWork<1||maxSearchWork>5_000_000)
      throw new SchedError("TOPOLOGY_SPEC","invalid bounded k-path query");
    if(src===dst)return [{links:[],et:0}];
    interface Partial {node:string;visited:Set<string>;links:string[];et:number}
    let frontier:Partial[]=[{node:src,visited:new Set([src]),links:[],et:0}];
    const results:PathInfo[]=[];
    let work=0;
    const charge=()=>{if(++work>maxSearchWork)throw new SchedError("TOPOLOGY_SEARCH_BUDGET","k-shortest path prefix not certified within search budget");};
    while(frontier.length){
      const completed:PathInfo[]=[];
      for(const p of frontier)for(const {to,link} of this.neighbors(p.node)){
        charge();
        if(to===dst)completed.push({links:[...p.links,link.id],et:p.et+1/link.p});
      }
      // Stable traversal order is the deterministic tie rule, including p=0.
      completed.sort((a,b)=>a.et<b.et?-1:a.et>b.et?1:0);
      results.push(...completed.slice(0,k-results.length));
      if(results.length===k)return results;
      const next:Partial[]=[];
      for(const p of frontier)for(const {to,link} of this.neighbors(p.node)){
        charge();
        if(to===dst||p.visited.has(to))continue;
        const visited=new Set(p.visited);visited.add(to);
        next.push({node:to,visited,links:[...p.links,link.id],et:p.et+1/link.p});
      }
      frontier=next;
    }
    return results;
  }

  pathEt(links: readonly string[]): number {
    let et = 0;
    for (const id of links) {
      const l = this.linkById.get(id);
      if (!l) throw new SchedError("TOPOLOGY_UNKNOWN_LINK", `pathEt: link '${id}' is not in the topology (ET would silently miscount it as p=1)`);
      et += 1 / l.p;
    }
    return et;
  }
}
