/** Closed-form sum-product messages for one declared delayed-loss flag. */
export type LossEnvelopeClass = {
  readonly id: string;
  readonly mechanisms: readonly string[];
} & (
  | { readonly probability: number; readonly logProbability?: never }
  | { readonly logProbability: number | null; readonly probability?: never }
);
export type LossMechanismEvidence = { readonly mechanism: string } & (
  | {
      readonly zero: number;
      readonly one: number;
      readonly logZero?: never;
      readonly logOne?: never;
    }
  | {
      readonly logZero: number | null;
      readonly logOne: number | null;
      readonly zero?: never;
      readonly one?: never;
    }
);
export interface LossExclusivityRequest {
  readonly contextId: string;
  readonly flagId: string;
  readonly mechanisms: readonly string[];
  readonly classes: readonly LossEnvelopeClass[];
  readonly incoming: readonly LossMechanismEvidence[];
}
export interface LossBitMessage {
  readonly mechanism: string;
  readonly probabilityOne: number | null;
  /** Null means that the corresponding value has exactly zero model support. */
  readonly logProbabilityZero: number | null;
  readonly logProbabilityOne: number | null;
}
export interface LossExclusivityReport {
  readonly status: 'conditioned' | 'inconsistent-evidence';
  readonly contextId: string;
  readonly flagId: string;
  readonly logEvidence: number | null;
  readonly classPosteriors: ReadonlyArray<{
    readonly id: string;
    readonly probability: number;
    readonly logProbability: number | null;
  }> | null;
  /** Each message excludes its own incoming evidence even for conflicting hard observations. */
  readonly extrinsic: readonly LossBitMessage[];
}
const NEG = -Infinity,
  LOG2 = Math.log(2);
function logAdd(a: number, b: number): number {
  if (a === NEG) return b;
  if (b === NEG) return a;
  const max = Math.max(a, b);
  return max + Math.log1p(Math.exp(Math.min(a, b) - max));
}
function normalizeLogPair(
  zero: number,
  one: number,
): {
  probabilityOne: number | null;
  logProbabilityZero: number | null;
  logProbabilityOne: number | null;
} {
  const total = logAdd(zero, one);
  if (total === NEG)
    return { probabilityOne: null, logProbabilityZero: null, logProbabilityOne: null };
  const logProbabilityZero = zero === NEG ? null : Math.min(0, zero - total),
    logProbabilityOne = one === NEG ? null : Math.min(0, one - total);
  return {
    probabilityOne: logProbabilityOne === null ? 0 : Math.exp(logProbabilityOne),
    logProbabilityZero,
    logProbabilityOne,
  };
}
function incomingLogs(raw: {
  readonly zero?: unknown;
  readonly one?: unknown;
  readonly logZero?: unknown;
  readonly logOne?: unknown;
}): { zero: number; one: number } {
  const { zero, one, logZero, logOne } = raw;
  if (zero !== undefined || one !== undefined) {
    if (
      logZero !== undefined ||
      logOne !== undefined ||
      typeof zero !== 'number' ||
      typeof one !== 'number' ||
      !Number.isFinite(zero) ||
      !Number.isFinite(one) ||
      zero < 0 ||
      one < 0 ||
      zero > 1 ||
      one > 1 ||
      zero + one === 0
    )
      throw new RangeError('Invalid incoming loss evidence');
    const total = zero + one;
    return {
      zero: zero === 0 ? NEG : Math.log(zero) - Math.log(total),
      one: one === 0 ? NEG : Math.log(one) - Math.log(total),
    };
  }
  const parse = (v: unknown) => {
    if (v === null) return NEG;
    if (typeof v !== 'number' || !Number.isFinite(v) || v > 0)
      throw new RangeError('Invalid incoming loss log evidence');
    return v;
  };
  const a = parse(logZero),
    b = parse(logOne),
    total = logAdd(a, b);
  if (total === NEG) throw new RangeError('Incoming loss evidence cannot exclude both bits');
  return {
    zero: a === NEG ? NEG : Math.min(0, a - total),
    one: b === NEG ? NEG : Math.min(0, b - total),
  };
}
function classLog(raw: {
  readonly probability?: unknown;
  readonly logProbability?: unknown;
}): number {
  const p = raw.probability,
    l = raw.logProbability;
  if (p !== undefined) {
    if (l !== undefined || typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1)
      throw new RangeError('Invalid loss class probability');
    return p === 0 ? NEG : Math.log(p);
  }
  if (l !== null && (typeof l !== 'number' || !Number.isFinite(l) || l > 0))
    throw new RangeError('Invalid loss class log probability');
  return l ?? NEG;
}
function ids(values: readonly string[], label: string): Set<string> {
  const set = new Set<string>();
  for (const v of values) {
    if (typeof v !== 'string' || !v.trim() || set.has(v))
      throw new RangeError('Invalid or duplicate ' + label);
    set.add(v);
  }
  return set;
}
/** One loss time/class per flag, with independent fair flips only inside
 * the chosen class; all other flag mechanisms must be zero. This evaluates
 * the exact sum-product factor algebra (at log-domain binary64 precision)
 * without exponential bit-pattern enumeration. For each class track its
 * zero factors separately, so removing the target likelihood never divides
 * by zero or reuses the target's own evidence. This is one local factor, not
 * a full loopy decoder or an empirical loss model. */
export function evaluateLossExclusivityFactor(
  request: LossExclusivityRequest,
): LossExclusivityReport {
  if (
    typeof request.contextId !== 'string' ||
    !request.contextId.trim() ||
    typeof request.flagId !== 'string' ||
    !request.flagId.trim() ||
    request.classes.length < 1 ||
    request.classes.length > 4096 ||
    request.mechanisms.length > 4096 ||
    request.classes.length * Math.max(1, request.mechanisms.length) > 1_000_000
  )
    throw new RangeError('Invalid bounded loss exclusivity context or dimensions');
  const declared = ids(request.mechanisms, 'mechanism');
  ids(
    request.classes.map((c) => c.id),
    'class id',
  );
  const evidence = new Map<string, { zero: number; one: number }>();
  for (const e of request.incoming) {
    if (!declared.has(e.mechanism) || evidence.has(e.mechanism))
      throw new RangeError('Invalid or duplicate incoming loss evidence');
    evidence.set(e.mechanism, incomingLogs(e));
  }
  if (evidence.size !== declared.size)
    throw new RangeError('Loss evidence must cover every mechanism');
  const union = new Set<string>();
  let logPriorTotal = NEG;
  const classes = request.classes.map((c) => {
    const priorLog = classLog(c);
    const members = ids(c.mechanisms, 'class mechanism');
    for (const id of members) {
      if (!declared.has(id)) throw new RangeError('Unknown class mechanism');
      union.add(id);
    }
    return { id: c.id, priorLog, members };
  });
  const mechanisms = Array.from(declared).sort(),
    order = classes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const c of order) logPriorTotal = logAdd(logPriorTotal, c.priorLog);
  if (Math.abs(logPriorTotal) > 1e-12 || union.size !== declared.size)
    throw new RangeError('Loss class priors must sum to one and cover every mechanism');
  const outZero = mechanisms.map(() => NEG),
    outOne = mechanisms.map(() => NEG);
  const classLogs: Array<{ id: string; weight: number }> = [];
  let logEvidence = NEG;
  for (const c of order) {
    if (c.priorLog === NEG) {
      classLogs.push({ id: c.id, weight: NEG });
      continue;
    }
    const base = c.priorLog - logPriorTotal;
    // A fair bit's contribution to the evidence is exactly 1/2 since incoming
    // likelihoods were normalized to sum to one. Outside the class only zero is allowed.
    const factors = mechanisms.map((id) => (c.members.has(id) ? -LOG2 : evidence.get(id)!.zero));
    let finite = base,
      zeros = 0;
    for (const f of factors)
      if (f === NEG) zeros++;
      else finite += f;
    const weight = zeros === 0 ? finite : NEG;
    classLogs.push({ id: c.id, weight });
    logEvidence = logAdd(logEvidence, weight);
    for (let i = 0; i < mechanisms.length; i++) {
      const f = factors[i]!,
        excluded = zeros - (f === NEG ? 1 : 0);
      if (excluded > 0) continue;
      const leaveOut = f === NEG ? finite : finite - f;
      const active = c.members.has(mechanisms[i]!);
      outZero[i] = logAdd(outZero[i]!, leaveOut - (active ? LOG2 : 0));
      if (active) outOne[i] = logAdd(outOne[i]!, leaveOut - LOG2);
    }
  }
  const extrinsic = mechanisms.map((mechanism, i) => ({
    mechanism,
    ...normalizeLogPair(outZero[i]!, outOne[i]!),
  }));
  return {
    contextId: request.contextId,
    flagId: request.flagId,
    status: logEvidence === NEG ? 'inconsistent-evidence' : 'conditioned',
    logEvidence: logEvidence === NEG ? null : Math.min(0, logEvidence),
    classPosteriors:
      logEvidence === NEG
        ? null
        : classLogs.map((c) => ({
            id: c.id,
            probability: c.weight === NEG ? 0 : Math.exp(Math.min(0, c.weight - logEvidence)),
            logProbability: c.weight === NEG ? null : Math.min(0, c.weight - logEvidence),
          })),
    extrinsic,
  };
}
