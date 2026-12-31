import {
  decodeCssFiniteShadow,
  type CssFiniteShadowDecoderRequest,
} from './css-finite-shadow-decoder.js';
import { verifyCssFiniteShadowDecoder } from './css-finite-shadow-decoder-replay.js';
import { finiteBitString } from './finite-connected-region-closeness.js';
import {
  evaluateCssFiniteStochasticSingleShotMemory,
  type CssFiniteStochasticSingleShotMemoryRequest,
} from './css-finite-stochastic-single-shot-memory.js';
import { verifyCssFiniteStochasticSingleShotMemory } from './css-finite-stochastic-single-shot-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { numerator: string; denominator: string };
type Rational = { p: bigint; q: bigint };
export interface CssFiniteShadowMemoryCapSelectionRequest {
  readonly shadow: Omit<
    CssFiniteShadowDecoderRequest,
    'measuredSyndromes' | 'maximumDataCloseness'
  >;
  readonly memory: Omit<
    CssFiniteStochasticSingleShotMemoryRequest,
    'qubits' | 'checkRows' | 'decoder'
  >;
  readonly caps: readonly number[];
  readonly targetFailure: Fraction;
  readonly requireEveryRoundWithinTarget: boolean;
  readonly failureCriterion?: 'terminal-marginal' | 'first-passage';
  readonly maxCapEvaluations: number;
  readonly maxShadowReplayWork: number;
  readonly maxMemoryReplayTransitions: number;
  readonly maxExactCostBits: number;
}
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) {
    const t = a % b;
    a = b;
    b = t;
  }
  return a;
};
const cmp = (a: Rational, b: Rational) =>
  a.p * b.q < b.p * a.q ? -1 : a.p * b.q > b.p * a.q ? 1 : 0;
const parse = (f: Fraction) => ({ p: BigInt(f.numerator), q: BigInt(f.denominator) });
const ser = (x: Rational) => ({ numerator: x.p.toString(), denominator: x.q.toString() });
/** Complete finite menu under the same declared memory/noise policy.
 * Among candidates meeting a specified final or every-round failure cap,
 * choose minimum exact expected physical correction weight. */
export function selectCssFiniteShadowMemoryCap(input: CssFiniteShadowMemoryCapSelectionRequest) {
  const r = structuredClone(input),
    scope =
      'complete-finite-memory-shadow-cap-menu-minimum-expected-correction-cost-under-failure-cap' as const;
  const flag: unknown = r.requireEveryRoundWithinTarget,
    m = r.shadow.checkRows.length,
    criterion = r.failureCriterion ?? 'terminal-marginal';
  const validCriterion = (x: unknown) => x === 'terminal-marginal' || x === 'first-passage';
  if (
    !validCriterion(criterion) ||
    typeof flag !== 'boolean' ||
    !Number.isSafeInteger(r.maxCapEvaluations) ||
    r.maxCapEvaluations < 1 ||
    r.maxCapEvaluations > 16 ||
    r.caps.length < 1 ||
    r.caps.length > 16 ||
    new Set(r.caps).size !== r.caps.length ||
    r.caps.some((x) => !Number.isSafeInteger(x) || x < 0 || x > r.shadow.dataScale) ||
    !Number.isSafeInteger(m) ||
    m < 1 ||
    m > 12 ||
    !Number.isSafeInteger(r.maxExactCostBits) ||
    r.maxExactCostBits < 1 ||
    r.maxExactCostBits > 65536
  )
    throw new RangeError('Invalid finite shadow memory cap selection');
  if (r.caps.length > r.maxCapEvaluations)
    return { status: 'menu-work-budget-exhausted' as const, scope, certificate: null };
  const target = parseExactProbabilityFraction(
    r.targetFailure.numerator,
    r.targetFailure.denominator,
    r.maxExactCostBits,
  );
  const measured = Array.from({ length: 2 ** m }, (_, i) => finiteBitString(i, m));
  const rows = [];
  let selected: { cap: number; cost: Rational; failure: Rational } | null = null;
  for (const cap of [...r.caps].sort((a, b) => a - b)) {
    const req = { ...r.shadow, maximumDataCloseness: cap, measuredSyndromes: measured },
      shadow = decodeCssFiniteShadow(req);
    if (
      shadow.certificate === null ||
      verifyCssFiniteShadowDecoder(req, shadow, r.maxShadowReplayWork).certificate === null
    )
      return { status: 'menu-incomplete' as const, scope, certificate: null };
    const decoder = shadow.certificate.rows.map((x) => ({
        syndrome: x.measured,
        correction: x.dataCorrection,
      })),
      memoryRequest = {
        ...r.memory,
        qubits: r.shadow.qubits,
        checkRows: r.shadow.checkRows,
        decoder,
      },
      memory = evaluateCssFiniteStochasticSingleShotMemory(memoryRequest);
    if (
      memory.certificate === null ||
      verifyCssFiniteStochasticSingleShotMemory(memoryRequest, memory, r.maxMemoryReplayTransitions)
        .certificate === null
    )
      return { status: 'menu-incomplete' as const, scope, certificate: null };
    const outcomes = memory.certificate.rounds,
      last = outcomes.at(-1)!,
      final = parse(
        criterion === 'first-passage' ? last.firstPassageTerminalFailure : last.logicalFailure,
      );
    const admitted = flag
      ? outcomes.every(
          (x) =>
            cmp(
              parse(
                criterion === 'first-passage' ? x.firstPassageTerminalFailure : x.logicalFailure,
              ),
              target,
            ) <= 0,
        )
      : cmp(final, target) <= 0;
    let cost: Rational = { p: 0n, q: 1n };
    for (const x of outcomes) {
      const a = parse(x.expectedCorrectionWeight),
        n = cost.p * a.q + a.p * cost.q,
        d = cost.q * a.q,
        g = gcd(n, d);
      cost = { p: n / g, q: d / g };
      if (
        cost.p.toString(2).length > r.maxExactCostBits ||
        cost.q.toString(2).length > r.maxExactCostBits
      )
        return { status: 'menu-arithmetic-budget-exhausted' as const, scope, certificate: null };
    }
    rows.push({
      cap,
      admitted,
      finalFailure: ser(parse(last.logicalFailure)),
      firstPassageFailure: ser(parse(last.firstPassageTerminalFailure)),
      selectedCriterionFailure: ser(final),
      totalExpectedCorrectionWeight: ser(cost),
      memoryModelDigest: memory.certificate.modelDigest,
    });
    if (
      admitted &&
      (selected === null ||
        cmp(cost, selected.cost) < 0 ||
        (cmp(cost, selected.cost) === 0 && cmp(final, selected.failure) < 0))
    )
      selected = { cap, cost, failure: final };
  }
  return {
    status:
      selected === null
        ? ('no-cap-under-failure-target' as const)
        : ('selected-complete-menu' as const),
    scope,
    certificate: {
      selectedCap: selected?.cap ?? null,
      rows,
      requireEveryRoundWithinTarget: flag,
      failureCriterion: criterion,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
