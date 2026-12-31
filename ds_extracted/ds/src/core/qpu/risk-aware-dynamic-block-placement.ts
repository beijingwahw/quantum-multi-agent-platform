import { createHash } from 'node:crypto';
import {
  compileRiskAwareBlockPlacement,
  type RiskAwareBlockPlacementRequest,
} from './risk-aware-block-placement.js';
import {
  certifyFiniteDistinctQubitLifetimeRisk,
  type FiniteDistinctQubitLifetimeRiskRequest,
} from '../../research/finite-distinct-qubit-lifetime-risk.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from '../../research/exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface RiskAwareDynamicBlockPlacementRequest {
  readonly windows: ReadonlyArray<{
    readonly id: string;
    readonly durationTicks: number;
    readonly options: ReadonlyArray<{
      readonly id: string;
      readonly placement: RiskAwareBlockPlacementRequest;
    }>;
  }>;
  readonly transitions: ReadonlyArray<{
    readonly toWindow: number;
    readonly fromOption: string | null;
    readonly toOption: string;
    readonly durationTicks: number;
    readonly processorLoads: ReadonlyArray<{
      readonly processorId: string;
      readonly physicalQubits: number;
    }>;
    readonly qubitFailureUpperBounds: readonly Fraction[];
    readonly aggregateErrorUpperBound: Fraction;
  }>;
  readonly temporalDependence: FiniteDistinctQubitLifetimeRiskRequest['temporalDependence'];
  readonly circuitCollapseThreshold: number;
  readonly circuitRiskBudget: Fraction;
  readonly aggregateErrorBudget: Fraction;
  readonly maxIntegerBits: number;
  readonly maxPathCombinations: number;
  readonly maxPlacementVerifications: number;
}
/** Bounded dynamic ERA-DQC planning menu (arXiv:2612.42282 §VIII).
 * Every declared option is a verified static placement. Every allowed edge
 * separately declares transition occupancy and error exposures. Enumerate
 * complete paths retaining lifetime distinct-qubit collapse certification. */
export function optimizeRiskAwareDynamicBlockPlacement(
  input: RiskAwareDynamicBlockPlacementRequest,
) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(r.windows.length, 1, 8) ||
    !safe(r.maxPathCombinations, 1, 4096) ||
    !safe(r.maxPlacementVerifications, 1, 64) ||
    !safe(b, 1, 4096) ||
    !['independent-exposure-events', 'arbitrary-dependence'].includes(r.temporalDependence) ||
    new Set(r.windows.map((x) => x.id)).size !== r.windows.length ||
    !safe(r.transitions.length, 1, 512)
  )
    throw new RangeError('Invalid bounded dynamic placement menu');
  let paths = 1n,
    checks = 0;
  for (const w of r.windows) {
    if (
      !label(w.id) ||
      !safe(w.durationTicks, 1, 1_000_000_000) ||
      !safe(w.options.length, 1, 8) ||
      w.options.some((o) => !label(o.id)) ||
      new Set(w.options.map((o) => o.id)).size !== w.options.length
    )
      throw new RangeError('Invalid dynamic placement window');
    paths *= BigInt(w.options.length);
    checks += w.options.length;
  }
  const scope = 'verified-fixed-partition-dynamic-placement-path-menu-with-lifetime-risk' as const;
  if (paths > BigInt(r.maxPathCombinations) || checks > r.maxPlacementVerifications)
    return { status: 'dynamic-placement-menu-budget-exhausted' as const, scope, certificate: null };
  const reference = r.windows[0]!.options[0]!.placement.allocation,
    n = reference.logicalQubits,
    blocks = reference.blocks.map((x) => ({
      id: x.id,
      qubits: x.qubits,
      collapseThreshold: x.collapseThreshold,
    })),
    caps = new Map(reference.processors.map((x) => [x.id, x.capacity])),
    canonical = (x: typeof reference) =>
      JSON.stringify([
        x.logicalQubits,
        x.processors,
        x.blocks.map((y) => ({
          id: y.id,
          qubits: y.qubits,
          collapseThreshold: y.collapseThreshold,
        })),
      ]),
    base = canonical(reference);
  if (!safe(n, 1, 128) || !safe(r.circuitCollapseThreshold, 1, n))
    throw new RangeError('Invalid dynamic circuit threshold');
  const f = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, b),
    target = f(r.aggregateErrorBudget),
    riskTarget = f(r.circuitRiskBudget),
    edgeKey = (i: number, from: string | null, to: string) => JSON.stringify([i, from, to]),
    edges = new Map<string, RiskAwareDynamicBlockPlacementRequest['transitions'][number]>();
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
      throw new RangeError('Invalid declared transition edge');
    const key = edgeKey(e.toWindow, e.fromOption, e.toOption);
    if (edges.has(key)) throw new RangeError('Duplicate transition edge');
    e.qubitFailureUpperBounds.forEach(f);
    f(e.aggregateErrorUpperBound);
    edges.set(key, e);
  }
  type Artifact = NonNullable<ReturnType<typeof compileRiskAwareBlockPlacement>['certificate']>;
  type Option = { id: string; artifact: Artifact; failure: Fraction[] };
  const menus: Option[][] = [];
  for (const w of r.windows) {
    const row: Option[] = [];
    for (const o of [...w.options].sort((a, c) => (a.id < c.id ? -1 : a.id > c.id ? 1 : 0))) {
      if (canonical(o.placement.allocation) !== base)
        throw new RangeError(
          'Dynamic routes must preserve block membership and processor capacity',
        );
      const p = compileRiskAwareBlockPlacement(o.placement);
      if (!p.certificate)
        return {
          status: 'dynamic-static-placement-proof-withheld' as const,
          scope,
          certificate: null,
        };
      const failure = Array<Fraction>(n);
      for (const [i, block] of o.placement.allocation.blocks.entries()) {
        const selected = p.certificate.blocks[i]!,
          option = block.options.find((x) => x.id === selected.optionId)!;
        for (const [j, q] of block.qubits.entries())
          failure[q] = option.qubitFailureUpperBounds[j]!;
      }
      row.push({ id: o.id, artifact: p.certificate, failure });
    }
    menus.push(row);
  }
  const gcd = (a: bigint, d: bigint) => {
    while (d !== 0n) {
      const t = a % d;
      a = d;
      d = t;
    }
    return a;
  };
  type Selection = {
    optionIds: string[];
    artifactDigests: string[];
    physicalQubitTicks: string;
    aggregateErrorUpperBound: Fraction;
    lifetime: ReturnType<typeof certifyFiniteDistinctQubitLifetimeRisk>;
  };
  let selected: Selection | null = null,
    feasible = 0,
    evaluated = 0;
  try {
    for (let ordinal = 0; ordinal < Number(paths); ordinal++) {
      evaluated++;
      let cursor = ordinal;
      const route: Option[] = [];
      for (let i = menus.length - 1; i >= 0; i--) {
        const row = menus[i]!;
        route.unshift(row[cursor % row.length]!);
        cursor = Math.floor(cursor / row.length);
      }
      let cost = 0n,
        errorN = 0n,
        errorD = 1n,
        allowed = true;
      const windows: Array<FiniteDistinctQubitLifetimeRiskRequest['windows'][number]> = [];
      const add = (x: Fraction) => {
        const y = f(x);
        errorN = errorN * y.q + errorD * y.p;
        errorD *= y.q;
        const g = gcd(errorN, errorD);
        errorN /= g;
        errorD /= g;
        if (errorD.toString(2).length > b)
          throw new RangeError('Dynamic aggregate error integer budget exceeded');
      };
      for (const [i, o] of route.entries()) {
        const prior = i === 0 ? null : route[i - 1]!,
          edge = edges.get(edgeKey(i, prior?.id ?? null, o.id));
        if (!edge) {
          allowed = false;
          break;
        }
        if (
          edge.processorLoads.some((x) => {
            const now = o.artifact.processorLoads.find(
                (y) => y.processorId === x.processorId,
              )!.physicalQubits,
              before =
                prior?.artifact.processorLoads.find((y) => y.processorId === x.processorId)
                  ?.physicalQubits ?? 0;
            return (
              x.physicalQubits > caps.get(x.processorId)! ||
              x.physicalQubits < Math.max(now, before)
            );
          })
        ) {
          allowed = false;
          break;
        }
        cost +=
          BigInt(o.artifact.physicalQubits) * BigInt(r.windows[i]!.durationTicks) +
          BigInt(edge.processorLoads.reduce((s, x) => s + x.physicalQubits, 0)) *
            BigInt(edge.durationTicks);
        add(o.artifact.aggregateErrorUpperBound);
        add(edge.aggregateErrorUpperBound);
        windows.push({
          id: r.windows[i]!.id,
          gateIdleFailureUpperBounds: o.failure,
          precedingTransitionFailureUpperBounds: edge.qubitFailureUpperBounds,
        });
      }
      if (!allowed || errorN * target.q > target.p * errorD) continue;
      const lifetime = certifyFiniteDistinctQubitLifetimeRisk({
        logicalQubits: n,
        windows,
        temporalDependence: r.temporalDependence,
        blocks,
        circuitCollapseThreshold: r.circuitCollapseThreshold,
        circuitRiskBudget: serializeExactProbability(riskTarget),
        maxIntegerBits: b,
      });
      if (!lifetime.certificate)
        return {
          status: 'dynamic-lifetime-risk-proof-withheld' as const,
          scope,
          certificate: null,
        };
      if (!lifetime.certificate.admitted) continue;
      feasible++;
      if (selected !== null && cost >= BigInt(selected.physicalQubitTicks)) continue;
      selected = {
        optionIds: route.map((x) => x.id),
        artifactDigests: route.map((x) => x.artifact.artifactDigest),
        physicalQubitTicks: cost.toString(),
        aggregateErrorUpperBound: serializeExactProbability(exactProbability(errorN, errorD, b)),
        lifetime,
      };
    }
    const placementProofs = menus.map((row) =>
      row.map((o) => ({ optionId: o.id, artifact: o.artifact })),
    );
    return {
      status:
        selected === null
          ? ('certified-no-feasible-dynamic-placement-path' as const)
          : ('certified-optimal-dynamic-placement-path-in-menu' as const),
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, placementProofs, selected, evaluated, feasible]))
          .digest('hex'),
        placementProofs,
        selected,
        pathsEvaluated: evaluated,
        feasiblePaths: feasible,
        declaredTransitionsOnly: true as const,
        hardwareReserved: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('budget exceeded'))
      return {
        status: 'dynamic-placement-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
