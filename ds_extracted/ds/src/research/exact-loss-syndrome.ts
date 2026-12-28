/** Bounded independent exact syndrome posterior for commuting binary detector signatures. */
import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { ExactProbabilityRecord } from './joint-erasure-pauli-channel.js';
export interface LossPosteriorMechanism {
  readonly id: string;
  readonly detectorIds: readonly string[];
  readonly logicalIds: readonly string[];
  readonly background: ExactProbabilityRecord;
}
export interface ExactLossPosteriorClass {
  readonly id: string;
  readonly mechanisms: readonly string[];
  readonly exactProbability: ExactProbabilityRecord;
}
export interface ExactLossPosteriorFlag {
  readonly contextId: string;
  readonly flagId: string;
  readonly classes: readonly ExactLossPosteriorClass[];
}
export interface ExactLossSyndromeRequest {
  readonly contextId: string;
  readonly sourceDemDigest: string;
  readonly independenceModel: 'declared-independent-background-and-flags';
  readonly detectorIds: readonly string[];
  readonly logicalIds: readonly string[];
  readonly mechanisms: readonly LossPosteriorMechanism[];
  readonly flags: readonly ExactLossPosteriorFlag[];
  readonly observedDetectors: readonly string[];
  readonly maxStates: number;
  readonly maxWork: number;
  readonly maxRationalBits: number;
}
export interface ExactLossSyndromeReport {
  readonly status: 'conditioned' | 'impossible-syndrome' | 'budget-exceeded';
  readonly contextId: string;
  readonly modelDigest: string;
  readonly observedDetectors: readonly string[];
  readonly stateCount: number;
  readonly work: number;
  readonly evidenceProbability: ExactProbabilityRecord | null;
  readonly logicalOrder: readonly string[];
  readonly logicalPosteriors: ReadonlyArray<{
    readonly word: string;
    readonly probability: ExactProbabilityRecord;
  }> | null;
  readonly mapWords: readonly string[] | null;
  /** Model-conditional MAP decision risk, not an empirically observed logical failure rate. */
  readonly mapConditionalRisk: ExactProbabilityRecord | null;
  readonly budgetReason?: 'states' | 'work' | 'rational-bits';
}
interface Distribution {
  readonly weights: Map<bigint, bigint>;
  readonly denominator: bigint;
}
class BudgetExceeded extends Error {
  readonly reason: 'states' | 'work' | 'rational-bits';
  constructor(reason: 'states' | 'work' | 'rational-bits') {
    super(reason);
    this.reason = reason;
  }
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function validText(s: string, label: string): void {
  if (typeof s !== 'string' || !s.trim()) throw new RangeError('Invalid ' + label);
}
function unique(values: readonly string[], label: string): string[] {
  const set = new Set<string>();
  for (const s of values) {
    validText(s, label);
    if (set.has(s)) throw new RangeError('Duplicate ' + label);
    set.add(s);
  }
  return [...set].sort(cmp);
}
/** Conditional on each flag's one exclusive class, its fair generator flips
 * map uniformly onto the binary linear span of the declared signatures:
 * every image has the same number of preimages. Distinct flags and background
 * Bernoulli variables are assumed independent, then their signature
 * distributions combine by exact XOR convolution. This is a small-instance
 * classical oracle, not the full BMPE decoder or a claim of physical independence. */
export function evaluateExactLossSyndrome(
  request: ExactLossSyndromeRequest,
): ExactLossSyndromeReport {
  const { contextId, sourceDemDigest, maxStates, maxWork, maxRationalBits: bits } = request;
  validText(contextId, 'context');
  validText(sourceDemDigest, 'source DEM digest');
  const assumption: unknown = request.independenceModel;
  if (
    assumption !== 'declared-independent-background-and-flags' ||
    !Number.isSafeInteger(maxStates) ||
    maxStates < 1 ||
    maxStates > 65536 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384 ||
    request.detectorIds.length + request.logicalIds.length > 256 ||
    request.mechanisms.length > 4096 ||
    request.flags.length > 256
  )
    throw new RangeError('Invalid exact loss posterior limits or independence declaration');
  const detectors = unique(request.detectorIds, 'detector'),
    logicals = unique(request.logicalIds, 'logical');
  const index = (labels: readonly string[], offset: number) =>
    new Map(labels.map((s, i) => [s, 1n << BigInt(i + offset)]));
  const detIndex = index(detectors, 0),
    logIndex = index(logicals, detectors.length);
  function maskOf(values: readonly string[], mapping: Map<string, bigint>, label: string): bigint {
    let mask = 0n;
    for (const id of unique(values, label)) {
      const b = mapping.get(id);
      if (b === undefined) throw new RangeError('Unknown ' + label);
      mask |= b;
    }
    return mask;
  }
  const observedDetectors = unique(request.observedDetectors, 'observed detector');
  const observed = maskOf(observedDetectors, detIndex, 'observed detector');
  const parse = (v: ExactProbabilityRecord): ExactProbability => {
    for (const s of [v.numerator, v.denominator])
      if (
        typeof s !== 'string' ||
        s.length > Math.ceil(bits * Math.LOG10E * Math.LN2) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(s)
      )
        throw new RangeError('Invalid exact probability encoding');
    return exactProbability(BigInt(v.numerator), BigInt(v.denominator), bits);
  };
  const mechanismIds = unique(
      request.mechanisms.map((m) => m.id),
      'mechanism',
    ),
    mechanismMap = new Map(request.mechanisms.map((m) => [m.id, m]));
  const mechanisms = mechanismIds.map((id) => {
    const m = mechanismMap.get(id)!;
    return {
      id,
      detectorIds: unique(m.detectorIds, 'mechanism detector'),
      logicalIds: unique(m.logicalIds, 'mechanism logical'),
      mask:
        maskOf(m.detectorIds, detIndex, 'mechanism detector') |
        maskOf(m.logicalIds, logIndex, 'mechanism logical'),
      p: parse(m.background),
    };
  });
  const masks = new Map(mechanisms.map((m) => [m.id, m.mask]));
  const flagIds = unique(
      request.flags.map((f) => f.flagId),
      'flag',
    ),
    flagMap = new Map(request.flags.map((f) => [f.flagId, f]));
  let classCount = 0,
    memberCount = 0;
  const flags = flagIds.map((flagId) => {
    const flag = flagMap.get(flagId)!;
    if (flag.contextId !== contextId || flag.classes.length < 1)
      throw new RangeError('Invalid loss flag context or classes');
    classCount += flag.classes.length;
    if (classCount > 4096) throw new RangeError('Too many exact loss classes');
    unique(
      flag.classes.map((c) => c.id),
      'class',
    );
    let total: ExactProbability = { p: 0n, q: 1n };
    const classes = [...flag.classes]
      .sort((a, b) => cmp(a.id, b.id))
      .map((c) => {
        const members = unique(c.mechanisms, 'class mechanism');
        memberCount += members.length;
        if (memberCount > 100_000) throw new RangeError('Too many loss class memberships');
        if (members.some((m) => !masks.has(m))) throw new RangeError('Unknown class mechanism');
        const p = parse(c.exactProbability);
        total = addExactProbability(total, p, bits);
        return { id: c.id, members, p };
      });
    if (total.p !== total.q) throw new RangeError('Loss class probabilities must sum to one');
    return { flagId, classes };
  });
  const serial = serializeExactProbability;
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        sourceDemDigest,
        independenceModel: assumption,
        detectors,
        logicals,
        mechanisms: mechanisms.map((m) => ({
          id: m.id,
          detectorIds: m.detectorIds,
          logicalIds: m.logicalIds,
          p: serial(m.p),
        })),
        flags: flags.map((f) => ({
          flagId: f.flagId,
          classes: f.classes.map((c) => ({ id: c.id, members: c.members, p: serial(c.p) })),
        })),
      }),
    )
    .digest('hex');
  let work = 0,
    global: Distribution = { weights: new Map([[0n, 1n]]), denominator: 1n };
  function reserve(n: number): void {
    if (work + n > maxWork) throw new BudgetExceeded('work');
    work += n;
  }
  function weight(map: Map<bigint, bigint>, key: bigint, value: bigint): void {
    if (value === 0n) return;
    if (!map.has(key) && map.size === maxStates) throw new BudgetExceeded('states');
    map.set(key, (map.get(key) ?? 0n) + value);
  }
  function normalize(weights: Map<bigint, bigint>, denom: bigint): Distribution {
    let common = denom,
      total = 0n;
    for (const w of weights.values()) {
      common = gcd(common, w);
      total += w;
    }
    if (total !== denom) throw new Error('Exact syndrome mass invariant violated');
    const denominator = denom / common;
    if (denominator.toString(2).length > bits) throw new BudgetExceeded('rational-bits');
    if (common !== 1n) for (const [k, v] of weights) weights.set(k, v / common);
    return { weights, denominator };
  }
  function basisOf(generators: readonly bigint[]): bigint[] {
    const independent = new Map<number, bigint>();
    for (const gen of generators) {
      let v = gen;
      while (v !== 0n) {
        reserve(1);
        const top = v.toString(2).length - 1,
          known = independent.get(top);
        if (known === undefined) {
          independent.set(top, v);
          break;
        }
        v ^= known;
      }
    }
    if (2 ** independent.size > maxStates) throw new BudgetExceeded('states');
    return [...independent.values()];
  }
  function expand(basis: readonly bigint[]): bigint[] {
    const words = [0n];
    for (const v of basis) {
      const len = words.length;
      reserve(len);
      for (let i = 0; i < len; i++) words.push(words[i]! ^ v);
    }
    return words;
  }
  function convolve(source: Distribution): void {
    reserve(global.weights.size * source.weights.size);
    const out = new Map<bigint, bigint>();
    for (const [a, wa] of global.weights)
      for (const [b, wb] of source.weights) weight(out, a ^ b, wa * wb);
    global = normalize(out, global.denominator * source.denominator);
  }
  try {
    for (const m of mechanisms) {
      const dist = new Map<bigint, bigint>();
      weight(dist, 0n, m.p.q - m.p.p);
      weight(dist, m.mask, m.p.p);
      convolve(normalize(dist, m.p.q));
    }
    for (const f of flags) {
      let common = 1n;
      const terms: Array<{ basis: bigint[]; numerator: bigint; denominator: bigint }> = [];
      for (const c of f.classes) {
        if (c.p.p === 0n) continue;
        const basis = basisOf(c.members.map((id) => masks.get(id)!)),
          rawDen = c.p.q * (1n << BigInt(basis.length)),
          d = gcd(c.p.p, rawDen);
        const numerator = c.p.p / d,
          denominator = rawDen / d;
        common = (common / gcd(common, denominator)) * denominator;
        if (common.toString(2).length > bits) throw new BudgetExceeded('rational-bits');
        terms.push({ basis, numerator, denominator });
      }
      const dist = new Map<bigint, bigint>();
      for (const term of terms) {
        const words = expand(term.basis);
        reserve(words.length);
        const w = term.numerator * (common / term.denominator);
        for (const word of words) weight(dist, word, w);
      }
      convolve(normalize(dist, common));
    }
  } catch (e) {
    if (e instanceof BudgetExceeded)
      return {
        status: 'budget-exceeded',
        budgetReason: e.reason,
        contextId,
        modelDigest,
        observedDetectors,
        stateCount: global.weights.size,
        work,
        evidenceProbability: null,
        logicalOrder: logicals,
        logicalPosteriors: null,
        mapWords: null,
        mapConditionalRisk: null,
      };
    throw e;
  }
  const dmask = (1n << BigInt(detectors.length)) - 1n;
  let evidence = 0n,
    best = 0n;
  const posterior = new Map<bigint, bigint>();
  for (const [key, value] of global.weights)
    if ((key & dmask) === observed) {
      evidence += value;
      const word = key >> BigInt(detectors.length);
      posterior.set(word, (posterior.get(word) ?? 0n) + value);
    }
  const evidenceProbability = serial(exactProbability(evidence, global.denominator, bits));
  const common = {
    contextId,
    modelDigest,
    observedDetectors,
    stateCount: global.weights.size,
    work,
    evidenceProbability,
    logicalOrder: logicals,
  };
  if (evidence === 0n)
    return {
      ...common,
      status: 'impossible-syndrome',
      logicalPosteriors: null,
      mapWords: null,
      mapConditionalRisk: null,
    };
  const ordered = [...posterior].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [, v] of ordered) if (v > best) best = v;
  const word = (v: bigint) =>
    Array.from({ length: logicals.length }, (_, i) =>
      (v & (1n << BigInt(i))) === 0n ? '0' : '1',
    ).join('');
  return {
    ...common,
    status: 'conditioned',
    logicalPosteriors: ordered.map(([key, value]) => ({
      word: word(key),
      probability: serial(exactProbability(value, evidence, bits)),
    })),
    mapWords: ordered.filter(([, value]) => value === best).map(([key]) => word(key)),
    mapConditionalRisk: serial(exactProbability(evidence - best, evidence, bits)),
  };
}
