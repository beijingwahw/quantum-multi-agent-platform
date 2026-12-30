import { createHash } from 'node:crypto';
import { verifyRiskAwareBlockPlacement } from './risk-aware-block-placement-replay.js';
import {
  certifyFiniteDistinctQubitLifetimeRisk,
  type FiniteDistinctQubitLifetimeRiskRequest,
} from '../../research/finite-distinct-qubit-lifetime-risk.js';
import { verifyFiniteDistinctQubitLifetimeRisk } from '../../research/finite-distinct-qubit-lifetime-risk-replay.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from '../../research/exact-probability.js';
import type {
  optimizeRiskAwareDynamicBlockPlacement,
  RiskAwareDynamicBlockPlacementRequest,
} from './risk-aware-dynamic-block-placement.js';

export type RiskAwareDynamicBlockPlacementReport = ReturnType<
  typeof optimizeRiskAwareDynamicBlockPlacement
>;
type Fraction = { readonly numerator: string; readonly denominator: string };
/** Independent recursive route replay. Revalidate each static placement
 * artifact, carry transition occupancy/error over every menu path, and
 * independently replay every lifetime-collapse proof used in selection. */
export function verifyRiskAwareDynamicBlockPlacement(
  input: RiskAwareDynamicBlockPlacementRequest,
  claimed: RiskAwareDynamicBlockPlacementReport,
  maxReplayPaths: number,
  maxLifetimeSubsetsPerBlock: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(r.windows.length, 1, 8) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPathCombinations, 1, 4096) ||
    !safe(r.maxPlacementVerifications, 1, 64) ||
    !safe(maxReplayPaths, 1, 4096) ||
    !safe(maxLifetimeSubsetsPerBlock, 1, 65536) ||
    !safe(r.transitions.length, 1, 512) ||
    !['independent-exposure-events', 'arbitrary-dependence'].includes(r.temporalDependence) ||
    new Set(r.windows.map((x) => x.id)).size !== r.windows.length
  )
    throw new RangeError('Invalid dynamic placement replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  let count = 1n,
    options = 0;
  for (const w of r.windows) {
    if (
      !label(w.id) ||
      !safe(w.durationTicks, 1, 1_000_000_000) ||
      !safe(w.options.length, 1, 8) ||
      w.options.some((o) => !label(o.id)) ||
      new Set(w.options.map((o) => o.id)).size !== w.options.length
    )
      throw new RangeError('Invalid dynamic replay window');
    count *= BigInt(w.options.length);
    options += w.options.length;
  }
  if (
    count > BigInt(r.maxPathCombinations) ||
    count > BigInt(maxReplayPaths) ||
    options > r.maxPlacementVerifications
  )
    return { status: 'dynamic-placement-replay-budget-exhausted' as const, certificate: null };
  if (c.placementProofs.length !== r.windows.length)
    return mismatch('placement proof menu missing');
  const first = r.windows[0]!.options[0]!.placement.allocation,
    n = first.logicalQubits,
    blocks = first.blocks.map((x) => ({
      id: x.id,
      qubits: x.qubits,
      collapseThreshold: x.collapseThreshold,
    })),
    canonical = (x: typeof first) =>
      JSON.stringify([
        x.logicalQubits,
        x.processors,
        x.blocks.map((y) => ({
          id: y.id,
          qubits: y.qubits,
          collapseThreshold: y.collapseThreshold,
        })),
      ]),
    reference = canonical(first),
    caps = new Map(first.processors.map((x) => [x.id, x.capacity])),
    f = (q: Fraction) => parseExactProbabilityFraction(q.numerator, q.denominator, b),
    target = f(r.aggregateErrorBudget),
    riskTarget = f(r.circuitRiskBudget);
  if (!safe(n, 1, 128) || !safe(r.circuitCollapseThreshold, 1, n))
    throw new RangeError('Invalid replay circuit threshold');
  type A = (typeof c.placementProofs)[number][number]['artifact'];
  type O = { id: string; artifact: A; failure: Fraction[] };
  const menus: O[][] = [];
  for (const [i, w] of r.windows.entries()) {
    const row = [...w.options].sort((a, x) => (a.id < x.id ? -1 : a.id > x.id ? 1 : 0)),
      proofs = c.placementProofs[i]!;
    if (proofs.length !== row.length) return mismatch('wrong placement option census');
    const admitted: O[] = [];
    for (const [j, o] of row.entries()) {
      const a = proofs[j]!;
      if (canonical(o.placement.allocation) !== reference || a.optionId !== o.id)
        return mismatch('static partition or option identity mismatch');
      const v = verifyRiskAwareBlockPlacement(o.placement, {
        status: 'compiled-verified-risk-aware-block-placement',
        scope:
          'verified-risk-aware-finite-block-placement-planning-artifact-not-hardware-execution',
        certificate: a.artifact,
      });
      if (!v.certificate)
        return { status: 'dynamic-static-placement-replay-withheld' as const, certificate: null };
      const failure = Array<Fraction>(n);
      for (const [bi, block] of o.placement.allocation.blocks.entries()) {
        const chosen = a.artifact.blocks[bi]!,
          opt = block.options.find((x) => x.id === chosen.optionId)!;
        for (const [qidx, q] of block.qubits.entries())
          failure[q] = opt.qubitFailureUpperBounds[qidx]!;
      }
      admitted.push({ id: o.id, artifact: a.artifact, failure });
    }
    menus.push(admitted);
  }
  const keys = new Set<string>();
  for (const e of r.transitions) {
    if (
      !safe(e.toWindow, 0, r.windows.length - 1) ||
      !safe(e.durationTicks, 0, 1_000_000_000) ||
      !r.windows[e.toWindow]!.options.some((o) => o.id === e.toOption) ||
      (e.toWindow === 0
        ? e.fromOption !== null
        : !r.windows[e.toWindow - 1]!.options.some((o) => o.id === e.fromOption)) ||
      e.qubitFailureUpperBounds.length !== n ||
      e.processorLoads.length !== caps.size ||
      new Set(e.processorLoads.map((x) => x.processorId)).size !== caps.size ||
      e.processorLoads.some(
        (x) => !caps.has(x.processorId) || !safe(x.physicalQubits, 0, 1_000_000_000),
      )
    )
      throw new RangeError('Invalid transition replay edge');
    const key = JSON.stringify([e.toWindow, e.fromOption, e.toOption]);
    if (keys.has(key)) throw new RangeError('Duplicate replay transition edge');
    keys.add(key);
    e.qubitFailureUpperBounds.forEach(f);
    f(e.aggregateErrorUpperBound);
  }
  const gcd = (a: bigint, d: bigint) => {
      while (d !== 0n) {
        const t = a % d;
        a = d;
        d = t;
      }
      return a;
    },
    state: { evaluated: number; feasible: number; withheld: boolean; selected: typeof c.selected } =
      { evaluated: 0, feasible: 0, withheld: false, selected: null };
  try {
    function evaluate(route: readonly O[]) {
      state.evaluated++;
      const exposures: Fraction[] = [],
        windows: Array<FiniteDistinctQubitLifetimeRiskRequest['windows'][number]> = [];
      let cost = 0n;
      for (const [i, o] of route.entries()) {
        const prev = route[i - 1],
          edge = r.transitions.find(
            (x) =>
              x.toWindow === i &&
              x.toOption === o.id &&
              x.fromOption === (i === 0 ? null : prev!.id),
          );
        if (!edge) return;
        for (const [id, cap] of caps) {
          const actual = edge.processorLoads.find((x) => x.processorId === id)!.physicalQubits,
            next = o.artifact.processorLoads.find((x) => x.processorId === id)!.physicalQubits,
            old =
              prev?.artifact.processorLoads.find((x) => x.processorId === id)?.physicalQubits ?? 0;
          if (actual > cap || actual < next || actual < old) return;
          cost += BigInt(actual) * BigInt(edge.durationTicks);
        }
        cost += BigInt(o.artifact.physicalQubits) * BigInt(r.windows[i]!.durationTicks);
        exposures.push(o.artifact.aggregateErrorUpperBound, edge.aggregateErrorUpperBound);
        windows.push({
          id: r.windows[i]!.id,
          gateIdleFailureUpperBounds: o.failure,
          precedingTransitionFailureUpperBounds: edge.qubitFailureUpperBounds,
        });
      }
      const errors = exposures.map(f),
        den = errors.reduce((d, x) => (d / gcd(d, x.q)) * x.q, 1n);
      if (den.toString(2).length > b) {
        state.withheld = true;
        return;
      }
      const num = errors.reduce((s, x) => s + x.p * (den / x.q), 0n);
      if (num * target.q > target.p * den) return;
      const req = {
          logicalQubits: n,
          windows,
          temporalDependence: r.temporalDependence,
          blocks,
          circuitCollapseThreshold: r.circuitCollapseThreshold,
          circuitRiskBudget: serializeExactProbability(riskTarget),
          maxIntegerBits: b,
        },
        lifetime = certifyFiniteDistinctQubitLifetimeRisk(req),
        v = verifyFiniteDistinctQubitLifetimeRisk(req, lifetime, maxLifetimeSubsetsPerBlock);
      if (!v.certificate) {
        state.withheld = true;
        return;
      }
      if (!v.certificate.admitted) return;
      state.feasible++;
      if (state.selected !== null && cost >= BigInt(state.selected.physicalQubitTicks)) return;
      state.selected = {
        optionIds: route.map((x) => x.id),
        artifactDigests: route.map((x) => x.artifact.artifactDigest),
        physicalQubitTicks: cost.toString(),
        aggregateErrorUpperBound: serializeExactProbability(exactProbability(num, den, b)),
        lifetime,
      };
    }
    function traverse(route: O[]) {
      if (route.length === menus.length) {
        evaluate(route);
        return;
      }
      for (const x of menus[route.length]!) {
        traverse([...route, x]);
        if (state.withheld) return;
      }
    }
    traverse([]);
    if (state.withheld)
      return { status: 'dynamic-lifetime-path-replay-withheld' as const, certificate: null };
    const digest = createHash('sha256')
      .update(
        JSON.stringify([r, c.placementProofs, state.selected, state.evaluated, state.feasible]),
      )
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.selected,
        c.pathsEvaluated,
        c.feasiblePaths,
        c.declaredTransitionsOnly,
        c.hardwareReserved,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([digest, state.selected, state.evaluated, state.feasible, true, false, false])
    )
      return mismatch('dynamic route, occupancy, lifetime or proof count mismatch');
    return {
      status: 'verified-exact-dynamic-risk-aware-placement-menu' as const,
      certificate: {
        modelDigest: digest,
        pathsEvaluated: state.evaluated,
        feasiblePaths: state.feasible,
        selected: state.selected,
        hardwareReserved: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'dynamic-placement-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
