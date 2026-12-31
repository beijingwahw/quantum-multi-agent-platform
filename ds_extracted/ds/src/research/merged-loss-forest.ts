/** Construct the declared merged-variable factor graph for forest-exact loss messages. */
import {
  evaluateTreeLossBeliefs,
  type TreeBinaryVariable,
  type TreeBinaryFactor,
  type TreeLossBeliefReport,
} from './tree-loss-belief.js';
import {
  exactProbability,
  exactProbabilityLog,
  addExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { ExactLossSyndromeRequest } from './exact-loss-syndrome.js';
import type { ExactProbabilityRecord } from './joint-erasure-pauli-channel.js';
export interface MergedLossForestReport {
  readonly sourceDemDigest: string;
  readonly observedDetectors: readonly string[];
  readonly tree: TreeLossBeliefReport;
  readonly mergedMarginals: ReadonlyArray<{
    readonly mechanism: string;
    readonly probabilityOne: number;
    readonly logZero: number | null;
    readonly logOne: number | null;
  }> | null;
}
function unique(values: readonly string[], label: string): string[] {
  const set = new Set<string>();
  for (const id of values) {
    if (typeof id !== 'string' || !id.trim() || set.has(id))
      throw new RangeError('Invalid or duplicate ' + label);
    set.add(id);
  }
  return [...set].sort();
}
const key = (...parts: string[]) => JSON.stringify(parts);
/** e_j and the per-flag f_mj variables combine into y_j through an XOR
 * equality, then detectors constrain only y. Run exactly on forests; reject
 * cycles rather than claiming loopy BP exactness. Marginals are for y_j, not
 * an independently factorized logical parity distribution. */
export function evaluateMergedLossForest(
  request: ExactLossSyndromeRequest,
  maxTreeWork: number,
): MergedLossForestReport {
  const { contextId, sourceDemDigest, maxRationalBits: bits } = request;
  const assumption: unknown = request.independenceModel;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof sourceDemDigest !== 'string' ||
    !sourceDemDigest.trim() ||
    assumption !== 'declared-independent-background-and-flags' ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384 ||
    request.mechanisms.length > 4096 ||
    request.flags.length > 256
  )
    throw new RangeError('Invalid merged loss declaration');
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
  const detectors = unique(request.detectorIds, 'detector'),
    observedDetectors = unique(request.observedDetectors, 'observed detector'),
    logicalSet = new Set(unique(request.logicalIds, 'logical'));
  const detectorSet = new Set(detectors),
    observed = new Set(observedDetectors);
  if (observedDetectors.some((d) => !detectorSet.has(d)))
    throw new RangeError('Unknown observed detector');
  const ids = unique(
      request.mechanisms.map((m) => m.id),
      'mechanism',
    ),
    mechanisms = new Map(request.mechanisms.map((m) => [m.id, m]));
  unique(
    request.flags.map((f) => f.flagId),
    'flag',
  );
  const variables: TreeBinaryVariable[] = [],
    factors: TreeBinaryFactor[] = [];
  const links = new Map<string, string[]>(),
    perDetector = new Map(detectors.map((d) => [d, [] as string[]]));
  for (const id of ids) {
    const m = mechanisms.get(id)!,
      p = parse(m.background),
      y = key('merged', id),
      e = key('background', id);
    variables.push(
      { id: y, priorOne: 0.5 },
      {
        id: e,
        logPriorZero: exactProbabilityLog({ p: p.q - p.p, q: p.q }),
        logPriorOne: exactProbabilityLog(p),
      },
    );
    links.set(id, [y, e]);
    for (const d of unique(m.detectorIds, 'mechanism detector')) {
      if (!detectorSet.has(d)) throw new RangeError('Unknown mechanism detector');
      perDetector.get(d)!.push(y);
    }
    if (unique(m.logicalIds, 'mechanism logical').some((l) => !logicalSet.has(l)))
      throw new RangeError('Unknown mechanism logical');
  }
  let classCount = 0,
    memberships = 0;
  for (const flag of [...request.flags].sort((a, b) =>
    a.flagId < b.flagId ? -1 : a.flagId > b.flagId ? 1 : 0,
  )) {
    if (flag.contextId !== contextId || flag.classes.length === 0)
      throw new RangeError('Loss flag context or classes mismatch');
    classCount += flag.classes.length;
    if (classCount > 4096) throw new RangeError('Loss class limit exceeded');
    unique(
      flag.classes.map((c) => c.id),
      'class',
    );
    let total: ExactProbability = { p: 0n, q: 1n };
    const union = new Set<string>();
    const classes = [...flag.classes]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((c) => {
        const p = parse(c.exactProbability);
        total = addExactProbability(total, p, bits);
        const members = unique(c.mechanisms, 'class mechanism');
        memberships += members.length;
        if (memberships > 100_000) throw new RangeError('Loss membership limit exceeded');
        for (const m of members) {
          if (!links.has(m)) throw new RangeError('Unknown class mechanism');
          union.add(m);
        }
        return {
          id: c.id,
          mechanisms: members.map((m) => key('flag', flag.flagId, m)),
          logProbability: exactProbabilityLog(p),
        };
      });
    if (total.p !== total.q) throw new RangeError('Loss class probabilities must sum to one');
    const flagVariables = [...union].sort().map((m) => {
      const v = key('flag', flag.flagId, m);
      variables.push({ id: v, priorOne: 0.5 });
      links.get(m)!.push(v);
      return v;
    });
    factors.push({
      id: key('exclusivity', flag.flagId),
      kind: 'loss',
      variables: flagVariables,
      classes,
    });
  }
  for (const [id, vars] of links)
    factors.push({ id: key('xor', id), kind: 'xor', variables: vars, parity: 0 });
  for (const [d, vars] of perDetector)
    factors.push({
      id: key('detector', d),
      kind: 'xor',
      variables: vars,
      parity: observed.has(d) ? 1 : 0,
    });
  const tree = evaluateTreeLossBeliefs({ contextId, variables, factors, maxWork: maxTreeWork });
  const byId = new Map(tree.marginals?.map((m) => [m.variableId, m]) ?? []);
  return {
    sourceDemDigest,
    observedDetectors,
    tree,
    mergedMarginals:
      tree.marginals === null
        ? null
        : ids.map((mechanism) => {
            const m = byId.get(key('merged', mechanism))!;
            return {
              mechanism,
              probabilityOne: m.probabilityOne,
              logZero: m.logZero,
              logOne: m.logOne,
            };
          }),
  };
}
