import { createHash } from 'node:crypto';

export interface OnlineBellOperation {
  readonly id: string;
  readonly durationTicks: number;
  readonly predecessors: readonly string[];
  readonly resources: readonly string[];
  readonly nominalStartTicks: number;
  /** Alternative physical link sets. Each set contains the same number of distinct links. */
  readonly bell?: {
    readonly permittedLinkSets: ReadonlyArray<readonly string[]>;
    readonly releaseAfterOperation?: string;
  };
}
export interface OnlineBellModel {
  readonly operations: readonly OnlineBellOperation[];
  readonly links: readonly string[];
  readonly expiryTicks: number;
  readonly meanGenerationTicks: number;
  readonly lookaheadTicks: number;
  readonly maxCandidates: number;
}
export interface BellGenerationTapeEntry {
  readonly operationId: string;
  readonly linkId: string;
  /** Generation cycle index is local to the demand/link pair, not policy request order. */
  readonly generationDurations: readonly number[];
}
export type OnlineBellPolicy = 'fcfs' | 'critical-minus-holding';
export interface OnlineBellTraceEvent {
  readonly tick: number;
  readonly kind:
    | 'generation-start'
    | 'herald'
    | 'expire'
    | 'consume'
    | 'release'
    | 'operation-start'
    | 'operation-complete';
  readonly operationId: string;
  readonly linkId?: string;
  readonly cycle?: number;
  readonly ageTicks?: number;
}
export interface OnlineBellDecision {
  readonly tick: number;
  readonly linkId: string;
  readonly candidates: ReadonlyArray<{
    operationId: string;
    estimatedReadyTicks: number;
    criticalTicks: number;
    scoreTicks: number;
  }>;
  readonly selectedOperationId: string;
}
export interface OnlineBellRun {
  readonly status: 'complete' | 'tape-exhausted' | 'deadlock' | 'budget-exhausted';
  readonly modelDigest: string;
  readonly tapeDigest: string;
  readonly policy: OnlineBellPolicy;
  readonly initialActionOverride: string | null;
  readonly overrideApplied: boolean;
  readonly makespanTicks: number | null;
  readonly elapsedTicks: number;
  readonly chargedWorkUnits: number;
  readonly completedOperations: number;
  readonly startedGenerations: number;
  readonly expiredPairs: number;
  readonly consumedPairAgeTicks: readonly number[];
  readonly decisions: readonly OnlineBellDecision[];
  readonly events: readonly OnlineBellTraceEvent[];
  readonly evidenceOrigin: 'simulated';
  readonly quantumAdvantageClaimAllowed: false;
}
const LIMIT = 1_000_000_000;
// Keep the public typed array contract while checking malformed JS callers.
const arrayShape = (value: unknown): boolean => Array.isArray(value);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function tick(x: number, minimum = 0) {
  if (!Number.isSafeInteger(x) || x < minimum || x > LIMIT)
    throw new RangeError('Invalid online Bell tick');
  return x;
}
function ids(values: readonly string[], max: number, nonempty = false) {
  if (
    !arrayShape(values) ||
    values.length > max ||
    (nonempty && values.length === 0) ||
    new Set(values).size !== values.length ||
    values.some((x) => typeof x !== 'string' || x.length === 0 || x.length > 256)
  )
    throw new RangeError('Invalid or duplicate online Bell identity');
  return [...values].sort(cmp);
}
interface Operation {
  id: string;
  durationTicks: number;
  predecessors: string[];
  resources: string[];
  nominalStartTicks: number;
  linkSets: string[][];
  release: string;
}
interface Link {
  id: string;
  operationId: string;
  cycle: number;
  state: 'generating' | 'held' | 'consumed';
  /** In a generating state, this is private to the environment; never used in dispatch features. */
  heraldTick: number;
}
function prepare(model: OnlineBellModel) {
  const links = ids(model.links, 16, true),
    expiry = tick(model.expiryTicks, 1),
    mean = tick(model.meanGenerationTicks, 1),
    window = tick(model.lookaheadTicks);
  const maxCandidates = model.maxCandidates;
  if (
    !Number.isSafeInteger(maxCandidates) ||
    maxCandidates < 1 ||
    maxCandidates > 9 ||
    !arrayShape(model.operations) ||
    model.operations.length === 0 ||
    model.operations.length > 128
  )
    throw new RangeError('Invalid online Bell candidate or operation bound');
  ids(
    model.operations.map((x) => x.id),
    128,
    true,
  );
  const operations: Operation[] = model.operations
    .map((o: OnlineBellOperation) => {
      const sets = o.bell?.permittedLinkSets ?? [];
      if (o.bell && (sets.length === 0 || sets.length > 128))
        throw new RangeError('Invalid Bell link sets');
      const linkSets = sets
        .map((s) => ids(s, links.length, true))
        .sort((a, b) => cmp(JSON.stringify(a), JSON.stringify(b)));
      if (
        linkSets.some(
          (s) => s.length !== linkSets[0]!.length || s.some((l) => !links.includes(l)),
        ) ||
        new Set(linkSets.map((s) => JSON.stringify(s))).size !== linkSets.length
      )
        throw new RangeError('Inconsistent Bell link sets');
      return {
        id: o.id,
        durationTicks: tick(o.durationTicks, 1),
        nominalStartTicks: tick(o.nominalStartTicks),
        predecessors: ids(o.predecessors, 128),
        resources: ids(o.resources, 128),
        linkSets,
        release: o.bell?.releaseAfterOperation ?? o.id,
      };
    })
    .sort((a, b) => cmp(a.id, b.id));
  const byId = new Map(operations.map((o) => [o.id, o]));
  for (const o of operations)
    if (o.predecessors.some((p) => !byId.has(p) || p === o.id))
      throw new RangeError('Unknown or self Bell predecessor');
  const order: Operation[] = [],
    seen = new Set<string>();
  while (order.length < operations.length) {
    const ready = operations.filter(
      (o) => !seen.has(o.id) && o.predecessors.every((p) => seen.has(p)),
    );
    if (!ready.length) throw new RangeError('Cyclic Bell operation graph');
    for (const o of ready) {
      seen.add(o.id);
      order.push(o);
    }
  }
  const ancestors = new Map<string, Set<string>>();
  for (const o of order) {
    const a = new Set(o.predecessors);
    for (const p of o.predecessors) for (const x of ancestors.get(p)!) a.add(x);
    ancestors.set(o.id, a);
  }
  for (const o of operations)
    if (o.release !== o.id && !ancestors.get(o.release)?.has(o.id))
      throw new RangeError('Bell release must follow the consuming operation');
  const critical = new Map<string, number>();
  for (const o of [...order].reverse())
    critical.set(
      o.id,
      o.durationTicks +
        Math.max(
          0,
          ...operations
            .filter((s) => s.predecessors.includes(o.id))
            .map((s) => critical.get(s.id)!),
        ),
    );
  const canonical = { operations, links, expiry, mean, window, maxCandidates };
  return { ...canonical, byId, order, critical, modelDigest: digest(canonical) };
}
/** A bounded deterministic replay of an online policy using a frozen, exogenous
 * tape. Model follows the state/dispatch semantics of arXiv:2612.12435v1 §§2–4;
 * no future herald time is supplied to either policy's readiness estimator.
 * Ticks, operation count, decision cutoff, and outcome budget are explicit. */
export function replayOnlineBellDispatch(
  model: OnlineBellModel,
  tape: readonly BellGenerationTapeEntry[],
  policy: OnlineBellPolicy,
  maxEventTicks = 10000,
  maxWorkUnits = 20_000_000,
  initialActionOverride?: string,
): OnlineBellRun {
  const declaredPolicy: unknown = policy;
  if (declaredPolicy !== 'fcfs' && declaredPolicy !== 'critical-minus-holding')
    throw new RangeError('Invalid online Bell policy');
  if (
    initialActionOverride !== undefined &&
    (typeof initialActionOverride !== 'string' ||
      initialActionOverride.length === 0 ||
      initialActionOverride.length > 256)
  )
    throw new RangeError('Invalid online Bell initial action override');
  if (!Number.isSafeInteger(maxEventTicks) || maxEventTicks < 1 || maxEventTicks > 10000)
    throw new RangeError('Invalid online Bell event bound');
  if (!Number.isSafeInteger(maxWorkUnits) || maxWorkUnits < 1 || maxWorkUnits > 20_000_000)
    throw new RangeError('Invalid online Bell work bound');
  const p = prepare(model);
  // Structural, conservative charge for all operation checks and candidate scans per event.
  const perEventWork = p.operations.reduce(
    (sum, o) =>
      sum +
      1 +
      o.predecessors.length +
      o.resources.length +
      (p.links.length + 1) *
        (p.links.length + o.linkSets.reduce((n, set) => n + 1 + set.length * p.links.length, 0)),
    0,
  );
  const key = (o: string, l: string) => JSON.stringify([o, l]);
  const tapes = new Map<string, number[]>();
  let tapeSize = 0;
  if (!arrayShape(tape) || tape.length > 2048) throw new RangeError('Invalid Bell tape population');
  for (const t of tape) {
    const o = p.byId.get(t.operationId);
    const k = key(t.operationId, t.linkId);
    if (
      !o?.linkSets.some((s) => s.includes(t.linkId)) ||
      tapes.has(k) ||
      !arrayShape(t.generationDurations) ||
      t.generationDurations.length === 0 ||
      (tapeSize += t.generationDurations.length) > 1_000_000
    )
      throw new RangeError('Invalid Bell tape identity or work bound');
    tapes.set(
      k,
      t.generationDurations.map((x: number) => tick(x, 1)),
    );
  }
  const tapeDigest = digest([...tapes].sort(([a], [b]) => cmp(a, b)));
  const cycles = new Map<string, number>(),
    occupied = new Map<string, Link>(),
    active = new Map<string, number>(),
    completed = new Set<string>(),
    busy = new Set<string>();
  const decisions: OnlineBellDecision[] = [],
    events: OnlineBellTraceEvent[] = [],
    ages: number[] = [];
  let now = 0,
    started = 0,
    expired = 0,
    chargedWork = 0,
    overrideApplied = false;
  const event = (
    kind: OnlineBellTraceEvent['kind'],
    operationId: string,
    extra: Omit<OnlineBellTraceEvent, 'tick' | 'kind' | 'operationId'> = {},
  ) => events.push({ tick: now, kind, operationId, ...extra });
  const result = (status: OnlineBellRun['status']): OnlineBellRun => ({
    status,
    modelDigest: p.modelDigest,
    tapeDigest,
    policy,
    initialActionOverride: initialActionOverride ?? null,
    overrideApplied,
    makespanTicks: status === 'complete' ? now : null,
    elapsedTicks: now,
    chargedWorkUnits: chargedWork,
    completedOperations: completed.size,
    startedGenerations: started,
    expiredPairs: expired,
    consumedPairAgeTicks: ages,
    decisions,
    events,
    evidenceOrigin: 'simulated',
    quantumAdvantageClaimAllowed: false,
  });
  const pending = (o: Operation) => !completed.has(o.id) && !active.has(o.id);
  const reservations = (id: string) =>
    [...occupied.values()].filter((l) => l.operationId === id && l.state !== 'consumed');
  for (let round = 0; round < maxEventTicks; round++) {
    if (chargedWork + perEventWork > maxWorkUnits) return result('budget-exhausted');
    chargedWork += perEventWork;
    // All completion, herald and expiry events at the same tick have visible effects before dispatch.
    for (const o of p.operations)
      if (active.get(o.id) === now) {
        active.delete(o.id);
        completed.add(o.id);
        for (const r of o.resources) busy.delete(r);
        event('operation-complete', o.id);
      }
    for (const [id, l] of occupied) {
      if (l.state === 'consumed' && completed.has(p.byId.get(l.operationId)!.release)) {
        occupied.delete(id);
        event('release', l.operationId, { linkId: id, cycle: l.cycle });
      } else if (l.state === 'generating' && l.heraldTick === now) {
        l.state = 'held';
        event('herald', l.operationId, { linkId: id, cycle: l.cycle });
      } else if (l.state === 'held' && l.heraldTick + p.expiry === now) {
        occupied.delete(id);
        expired++;
        event('expire', l.operationId, { linkId: id, cycle: l.cycle, ageTicks: p.expiry });
      }
    }
    for (const o of p.operations) {
      if (
        !pending(o) ||
        !o.predecessors.every((x) => completed.has(x)) ||
        o.resources.some((x) => busy.has(x))
      )
        continue;
      const reserved = reservations(o.id),
        ready =
          o.linkSets.length === 0 ||
          o.linkSets.some(
            (s) =>
              s.length === reserved.length &&
              s.every((id) => reserved.some((l) => l.id === id && l.state === 'held')),
          );
      if (!ready) continue;
      for (const l of reserved) {
        l.state = 'consumed';
        const age = now - l.heraldTick;
        ages.push(age);
        event('consume', o.id, { linkId: l.id, cycle: l.cycle, ageTicks: age });
      }
      for (const r of o.resources) busy.add(r);
      active.set(o.id, now + o.durationTicks);
      event('operation-start', o.id);
    }
    if (completed.size === p.operations.length) return result('complete');
    // Precedence-only earliest ready estimates: completed and currently running operations
    // are observed; unresolved links and future resource contention are deliberately not predicted.
    const estimatedFinish = new Map<string, number>(),
      estimatedReady = new Map<string, number>();
    for (const o of p.order) {
      const ready = Math.max(now, ...o.predecessors.map((id) => estimatedFinish.get(id)!));
      estimatedReady.set(o.id, ready);
      estimatedFinish.set(
        o.id,
        completed.has(o.id) ? now : (active.get(o.id) ?? ready + o.durationTicks),
      );
    }
    for (const linkId of p.links) {
      if (occupied.has(linkId)) continue;
      const candidates = p.operations
        .filter((o) => {
          if (!pending(o) || o.linkSets.length === 0) return false;
          const reserved = reservations(o.id);
          return o.linkSets.some(
            (set) =>
              set.includes(linkId) &&
              reserved.length < set.length &&
              reserved.every((l) => set.includes(l.id)),
          );
        })
        .map((o) => {
          const ready = estimatedReady.get(o.id)!,
            critical = p.critical.get(o.id)!;
          return {
            operationId: o.id,
            estimatedReadyTicks: ready,
            criticalTicks: critical,
            scoreTicks: critical - Math.max(ready - now - p.mean, 0),
          };
        })
        .sort(
          (a, b) =>
            a.estimatedReadyTicks - b.estimatedReadyTicks ||
            p.byId.get(a.operationId)!.nominalStartTicks -
              p.byId.get(b.operationId)!.nominalStartTicks ||
            cmp(a.operationId, b.operationId),
        );
      const offered = candidates
        .filter((c, i) => i === 0 || c.estimatedReadyTicks - now <= p.window)
        .slice(0, p.maxCandidates);
      if (!offered.length) continue;
      let chosen = [...offered].sort(
        (a, b) =>
          (policy === 'critical-minus-holding'
            ? b.scoreTicks - a.scoreTicks || a.estimatedReadyTicks - b.estimatedReadyTicks
            : 0) ||
          p.byId.get(a.operationId)!.nominalStartTicks -
            p.byId.get(b.operationId)!.nominalStartTicks ||
          cmp(a.operationId, b.operationId),
      )[0]!;
      if (decisions.length === 0 && initialActionOverride !== undefined) {
        const forced = offered.find((c) => c.operationId === initialActionOverride);
        if (forced === undefined)
          throw new RangeError('Initial Bell action is not causally offered');
        chosen = forced;
        overrideApplied = true;
      }
      decisions.push({
        tick: now,
        linkId,
        candidates: offered,
        selectedOperationId: chosen.operationId,
      });
      const k = key(chosen.operationId, linkId),
        cycle = cycles.get(k) ?? 0,
        duration = tapes.get(k)?.[cycle];
      if (duration === undefined) return result('tape-exhausted');
      cycles.set(k, cycle + 1);
      started++;
      occupied.set(linkId, {
        id: linkId,
        operationId: chosen.operationId,
        cycle,
        state: 'generating',
        heraldTick: now + duration,
      });
      event('generation-start', chosen.operationId, { linkId, cycle });
    }
    const next = Math.min(
      Infinity,
      ...active.values(),
      ...[...occupied.values()]
        .filter((l) => l.state !== 'consumed')
        .map((l) => (l.state === 'generating' ? l.heraldTick : l.heraldTick + p.expiry)),
    );
    if (next === Infinity) return result('deadlock');
    if (next <= now || next > LIMIT) return result('budget-exhausted');
    now = next;
  }
  return result('budget-exhausted');
}

export interface OnlineBellTapeGenerator {
  readonly episodeSeed: string;
  /** Per-tick success probability; equal across admitted demand/link keys in this model. */
  readonly successProbability: number;
  readonly cyclesPerDemandLink: number;
}
/** Stable keyed inverse-geometric sampling. This is a declared binary64
 * pseudo-random model, not hardware calibration or an exact real-arithmetic RNG.
 * Every event key receives its own draw independent of the policy's request order. */
export function generateOnlineBellTape(
  model: OnlineBellModel,
  generator: OnlineBellTapeGenerator,
): BellGenerationTapeEntry[] {
  const p = prepare(model),
    { episodeSeed, successProbability, cyclesPerDemandLink } = generator;
  if (
    typeof episodeSeed !== 'string' ||
    episodeSeed.length === 0 ||
    episodeSeed.length > 256 ||
    !Number.isFinite(successProbability) ||
    successProbability <= 0 ||
    successProbability > 1 ||
    !Number.isSafeInteger(cyclesPerDemandLink) ||
    cyclesPerDemandLink < 1 ||
    cyclesPerDemandLink > 128
  )
    throw new RangeError('Invalid online Bell tape generator');
  const denominator = Math.log1p(-successProbability),
    out: BellGenerationTapeEntry[] = [];
  for (const o of p.operations) {
    const links = [...new Set(o.linkSets.flat())].sort(cmp);
    for (const linkId of links) {
      const generationDurations = Array.from({ length: cyclesPerDemandLink }, (_, cycle) => {
        if (successProbability === 1) return 1;
        const hash = createHash('sha256')
          .update(JSON.stringify(['online-bell-geometric-v1', episodeSeed, o.id, linkId, cycle]))
          .digest();
        const mantissa = hash.readBigUInt64BE(0) >> 12n;
        // 52-bit half-cell midpoint, strictly inside (0,1).
        const u = (Number(mantissa) + 0.5) / 2 ** 52;
        const duration = Math.max(1, Math.ceil(Math.log1p(-u) / denominator));
        return tick(duration, 1);
      });
      out.push({ operationId: o.id, linkId, generationDurations });
    }
  }
  return out;
}
export interface OnlineBellCohortEntry {
  readonly scenarioId: string;
  readonly tape: readonly BellGenerationTapeEntry[];
}
export interface OnlineBellCohortReport {
  readonly modelDigest: string;
  readonly cohortDigest: string;
  readonly scenarios: number;
  readonly fcfsComplete: number;
  readonly priorityComplete: number;
  readonly bothComplete: number;
  readonly deadlineTicks: number;
  readonly deadlineComparison: Readonly<
    Record<
      'bothMeet' | 'onlyFcfsMeets' | 'onlyPriorityMeets' | 'neitherMeets' | 'unresolved',
      number
    >
  >;
  /** All-cohort means exist only when EVERY paired trial completed; no complete-case filtering. */
  readonly meanMakespanTicks: {
    readonly fcfs: number;
    readonly priority: number;
    readonly fcfsMinusPriority: number;
  } | null;
  readonly pairs: ReadonlyArray<{
    readonly scenarioId: string;
    readonly tapeDigest: string;
    readonly fcfs: Pick<
      OnlineBellRun,
      'status' | 'makespanTicks' | 'elapsedTicks' | 'chargedWorkUnits'
    >;
    readonly priority: Pick<
      OnlineBellRun,
      'status' | 'makespanTicks' | 'elapsedTicks' | 'chargedWorkUnits'
    >;
  }>;
  readonly confidenceClaimAllowed: false;
  readonly quantumAdvantageClaimAllowed: false;
}
/** Descriptive comparison on a complete fixed scenario bank. Missing tape data
 * or unfinished outcomes are retained, not replaced by successful-only means.
 * A tape is not evidence of iid sampling, and simulator time is not wall-clock. */
export function compareOnlineBellPolicies(
  model: OnlineBellModel,
  cohort: readonly OnlineBellCohortEntry[],
  deadlineTicks: number,
  maxEventTicks = 1000,
  maxWorkUnitsPerPolicy = 1_000_000,
): OnlineBellCohortReport {
  tick(deadlineTicks, 1);
  if (!arrayShape(cohort) || cohort.length === 0 || cohort.length > 64)
    throw new RangeError('Invalid online Bell cohort size');
  ids(
    cohort.map((s) => s.scenarioId),
    64,
    true,
  );
  let tapePopulation = 0;
  for (const scenario of cohort) {
    if (!arrayShape(scenario.tape) || scenario.tape.length > 2048)
      throw new RangeError('Invalid cohort tape population');
    for (const entry of scenario.tape) {
      if (
        !arrayShape(entry.generationDurations) ||
        (tapePopulation += entry.generationDurations.length) > 1_000_000
      )
        throw new RangeError('Cohort tape population exceeds work bound');
    }
  }
  if (
    !Number.isSafeInteger(maxWorkUnitsPerPolicy) ||
    maxWorkUnitsPerPolicy < 1 ||
    maxWorkUnitsPerPolicy > 1_000_000
  )
    throw new RangeError('Invalid cohort per-policy work');
  const modelDigest = prepare(model).modelDigest;
  const pairs: Array<OnlineBellCohortReport['pairs'][number]> = [];
  const deadlineComparison = {
    bothMeet: 0,
    onlyFcfsMeets: 0,
    onlyPriorityMeets: 0,
    neitherMeets: 0,
    unresolved: 0,
  };
  let fcfsComplete = 0,
    priorityComplete = 0,
    bothComplete = 0,
    fcfsSum = 0,
    prioritySum = 0;
  const summary = (r: OnlineBellRun) => ({
    status: r.status,
    makespanTicks: r.makespanTicks,
    elapsedTicks: r.elapsedTicks,
    chargedWorkUnits: r.chargedWorkUnits,
  });
  const meets = (r: OnlineBellRun): boolean | null =>
    r.makespanTicks !== null
      ? r.makespanTicks <= deadlineTicks
      : r.status === 'deadlock' || r.elapsedTicks > deadlineTicks
        ? false
        : null;
  for (const scenario of [...cohort].sort((a, b) => cmp(a.scenarioId, b.scenarioId))) {
    const f = replayOnlineBellDispatch(
        model,
        scenario.tape,
        'fcfs',
        maxEventTicks,
        maxWorkUnitsPerPolicy,
      ),
      p = replayOnlineBellDispatch(
        model,
        scenario.tape,
        'critical-minus-holding',
        maxEventTicks,
        maxWorkUnitsPerPolicy,
      );
    if (
      f.modelDigest !== modelDigest ||
      p.modelDigest !== modelDigest ||
      f.tapeDigest !== p.tapeDigest
    )
      throw new Error('Online Bell model/tape changed during paired replay');
    pairs.push({
      scenarioId: scenario.scenarioId,
      tapeDigest: f.tapeDigest,
      fcfs: summary(f),
      priority: summary(p),
    });
    if (f.makespanTicks !== null) {
      fcfsComplete++;
      fcfsSum += f.makespanTicks;
    }
    if (p.makespanTicks !== null) {
      priorityComplete++;
      prioritySum += p.makespanTicks;
    }
    if (f.makespanTicks !== null && p.makespanTicks !== null) bothComplete++;
    const a = meets(f),
      b = meets(p);
    deadlineComparison[
      a === null || b === null
        ? 'unresolved'
        : a && b
          ? 'bothMeet'
          : a
            ? 'onlyFcfsMeets'
            : b
              ? 'onlyPriorityMeets'
              : 'neitherMeets'
    ]++;
  }
  const scenarios = pairs.length;
  return {
    modelDigest,
    cohortDigest: digest({
      modelDigest,
      deadlineTicks,
      maxEventTicks,
      maxWorkUnitsPerPolicy,
      scenarios: pairs.map((x) => [x.scenarioId, x.tapeDigest]),
    }),
    scenarios,
    fcfsComplete,
    priorityComplete,
    bothComplete,
    deadlineTicks,
    deadlineComparison,
    meanMakespanTicks:
      bothComplete === scenarios
        ? {
            fcfs: fcfsSum / scenarios,
            priority: prioritySum / scenarios,
            fcfsMinusPriority: (fcfsSum - prioritySum) / scenarios,
          }
        : null,
    pairs,
    confidenceClaimAllowed: false,
    quantumAdvantageClaimAllowed: false,
  };
}
