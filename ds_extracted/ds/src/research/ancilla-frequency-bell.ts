import { createHash } from 'node:crypto';
/** Finite separable-mode single-photon ancilla POVM model
 * arXiv:2612.41202v1 Protocol 1, Eq.35–36.
 * All probabilities are conditional model parameters, not measured efficiency. */
export interface AncillaFrequencyProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface AncillaFrequencySetting {
  readonly directionNumerators: readonly [number, number, number];
  readonly directionDenominator: number;
  /** Other-mode indistinguishability and joint arrival for each randomly selected ancilla. */
  readonly plusIndistinguishability: AncillaFrequencyProbability;
  readonly minusIndistinguishability: AncillaFrequencyProbability;
  readonly plusDelivery: AncillaFrequencyProbability;
  readonly minusDelivery: AncillaFrequencyProbability;
}
export interface AncillaFrequencyBellRequest {
  readonly contextId: string;
  readonly visibility: AncillaFrequencyProbability;
  readonly alice: readonly [AncillaFrequencySetting, AncillaFrequencySetting];
  readonly bob: readonly [AncillaFrequencySetting, AncillaFrequencySetting];
}
type F = { n: bigint; d: bigint };
const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function f(n: bigint, d = 1n): F {
  if (d <= 0n) throw new RangeError('Invalid positive denominator');
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const neg = (a: F) => f(-a.n, a.d);
const sub = (a: F, b: F) => add(a, neg(b));
const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
const div = (a: F, b: F) => f(a.n * b.d, b.n * a.d);
const eq = (a: F, b: F) => a.n * b.d === b.n * a.d;
const out = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const Z = f(0n),
  I = f(1n),
  TWO = f(2n);
function prob(p: AncillaFrequencyProbability) {
  const raw: unknown = p;
  if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid rational probability');
  if (
    !Number.isSafeInteger(p.numerator) ||
    !Number.isSafeInteger(p.denominator) ||
    p.denominator <= 0 ||
    p.numerator < 0 ||
    p.numerator > p.denominator
  )
    throw new RangeError('Invalid rational probability');
  return f(BigInt(p.numerator), BigInt(p.denominator));
}
type Effect = { alpha: F; beta: F[] };
const plus = (a: Effect, b: Effect): Effect => ({
  alpha: add(a.alpha, b.alpha),
  beta: a.beta.map((v, i) => add(v, b.beta[i]!)),
});
const minus = (a: Effect, b: Effect): Effect => ({
  alpha: sub(a.alpha, b.alpha),
  beta: a.beta.map((v, i) => sub(v, b.beta[i]!)),
});
const scalar = (a: Effect, k: F): Effect => ({
  alpha: mul(a.alpha, k),
  beta: a.beta.map((v) => mul(v, k)),
});
const identify = (e: Effect) => e.beta.every((v) => v.n === 0n);
const unit: Effect = { alpha: I, beta: [Z, Z, Z] };
function setting(s: AncillaFrequencySetting) {
  const raw: unknown = s;
  if (raw === null || typeof raw !== 'object') throw new RangeError('Invalid frequency setting');
  const v: unknown = s.directionNumerators,
    d = s.directionDenominator;
  if (
    !Array.isArray(v) ||
    v.length !== 3 ||
    !Array.from(s.directionNumerators).every(Number.isSafeInteger) ||
    !Number.isSafeInteger(d) ||
    d <= 0
  )
    throw new RangeError('Invalid rational unit direction');
  const D = BigInt(d),
    num = Array.from(s.directionNumerators, BigInt);
  if (num.reduce((sum, x) => sum + x * x, 0n) !== D * D)
    throw new RangeError('Frequency program direction is not unit length');
  const n = num.map((v) => f(v, D));
  const make = (
    p: AncillaFrequencyProbability,
    m: AncillaFrequencyProbability,
    sign: bigint,
  ): Effect => {
    const P = prob(p),
      M = prob(m);
    const alpha = mul(P, sub(TWO, M));
    const beta = mul(mul(P, M), f(sign));
    return scalar({ alpha, beta: n.map((v) => mul(beta, v)) }, f(1n, 8n));
  };
  const positive = make(s.plusDelivery, s.plusIndistinguishability, 1n),
    negative = make(s.minusDelivery, s.minusIndistinguishability, -1n);
  const conclusive = plus(positive, negative),
    inconclusive = minus(unit, conclusive);
  for (const e of [positive, negative, inconclusive]) {
    const norm = e.beta.reduce((sum, v) => add(sum, mul(v, v)), Z),
      alpha2 = mul(e.alpha, e.alpha);
    if (e.alpha.n < 0n || sub(alpha2, norm).n < 0n)
      throw new Error('Declared frequency POVM positivity invariant failed');
  }
  return { positive, negative, conclusive, inconclusive };
}
export function evaluateAncillaFrequencyBell(r: AncillaFrequencyBellRequest) {
  const alice: unknown = r.alice,
    bob: unknown = r.bob;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Array.isArray(alice) ||
    alice.length !== 2 ||
    !Array.isArray(bob) ||
    bob.length !== 2
  )
    throw new RangeError('Invalid two-setting frequency Bell model');
  const V = prob(r.visibility),
    A = r.alice.map(setting),
    B = r.bob.map(setting);
  const joint = (a: Effect, b: Effect) =>
    sub(
      mul(a.alpha, b.alpha),
      mul(
        V,
        a.beta.reduce((sum, v, i) => add(sum, mul(v, b.beta[i]!)), Z),
      ),
    );
  const full = (s: ReturnType<typeof setting>) => minus(unit, scalar(s.negative, TWO)); // inconclusive assigned +1
  let raw = Z,
    conditioned: F | null = Z;
  const pairs = [];
  for (let x = 0; x < 2; x++)
    for (let y = 0; y < 2; y++) {
      const a = A[x]!,
        b = B[y]!,
        sign = x === 1 && y === 1 ? -1n : 1n;
      const conclusive = joint(a.conclusive, b.conclusive),
        weighted = joint(minus(a.positive, a.negative), minus(b.positive, b.negative));
      if (conclusive.n < 0n) throw new Error('Negative conclusive probability');
      const conditional = conclusive.n === 0n ? null : div(weighted, conclusive);
      const unconditioned = joint(full(a), full(b));
      raw = add(raw, mul(f(sign), unconditioned));
      conditioned =
        conditioned === null || conditional === null
          ? null
          : add(conditioned, mul(f(sign), conditional));
      pairs.push({
        x,
        y,
        jointConclusiveProbability: out(conclusive),
        conditionalCorrelation: conditional === null ? null : out(conditional),
        fullCorrelation: out(unconditioned),
      });
    }
  const constant = (side: Array<ReturnType<typeof setting>>) =>
    side.every((s) => identify(s.conclusive)) &&
    side.every((s) => eq(s.conclusive.alpha, side[0]!.conclusive.alpha));
  const okA = constant(A),
    okB = constant(B);
  const canonical = (s: AncillaFrequencySetting) => ({
    directionNumerators: s.directionNumerators,
    directionDenominator: s.directionDenominator,
    plusIndistinguishability: out(prob(s.plusIndistinguishability)),
    minusIndistinguishability: out(prob(s.minusIndistinguishability)),
    plusDelivery: out(prob(s.plusDelivery)),
    minusDelivery: out(prob(s.minusDelivery)),
  });
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          visibility: out(V),
          alice: r.alice.map(canonical),
          bob: r.bob.map(canonical),
        }),
      )
      .digest('hex'),
    pairs,
    modelStateAndSettingIndependentConclusive: okA && okB,
    positiveConclusiveSupport: conditioned !== null,
    aliceConclusiveStateIndependent: A.map((s) => identify(s.conclusive)),
    bobConclusiveStateIndependent: B.map((s) => identify(s.conclusive)),
    postselectedChsh: conditioned === null ? null : out(conditioned),
    fullOutcomeChsh: out(raw),
    postselectedExceedsTwo: conditioned !== null && abs(conditioned.n) > 2n * conditioned.d,
    fullOutcomeExceedsTwo: abs(raw.n) > 2n * raw.d,
    loopholeFreeBellClaim: false as const,
  };
}
