import {
  evaluateExponentWeightedPrimeQuditDistillation,
  type ExponentWeightedPrimeQuditDistillationRequest,
} from './exponent-weighted-prime-qudit-distillation.js';
import { verifyExponentWeightedPrimeQuditDistillation } from './exponent-weighted-prime-qudit-distillation-replay.js';
export interface ExponentWeightedPrimeQuditFactoryStoppingRequest {
  readonly round: ExponentWeightedPrimeQuditDistillationRequest;
  /** Observable stopping condition: number of accepted full blocks. */
  readonly requiredAcceptedBlocks: number;
  /** Mathematical count of zero logical Z coordinates in all accepted
   * full blocks. It is not observed or used by the stop policy. */
  readonly minimumModeledCorrectOutputs: number;
  readonly maximumAttempts: number;
  readonly maximumRawInputStates: number;
  readonly minimumJointProbability: { readonly numerator: string; readonly denominator: string };
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxIntegerBits: number;
}
const ratio = (n: bigint, d: bigint) => {
  if (d === 0n) return null;
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: String(n / a), denominator: String(d / a) };
};
/** Sequential independent declared distillation attempts. Stop only when
 * enough full accepted blocks have been observed or attempts are exhausted;
 * propagate modeled correct output counts without treating them as an
 * observable post-selection signal. */
export function certifyExponentWeightedPrimeQuditFactoryStopping(
  input: ExponentWeightedPrimeQuditFactoryStoppingRequest,
) {
  const r = structuredClone(input),
    round = evaluateExponentWeightedPrimeQuditDistillation(r.round),
    replay = verifyExponentWeightedPrimeQuditDistillation(r.round, round),
    scope = 'exact-finite-observable-accepted-block-stop-weighted-qudit-Z-model' as const;
  if (!replay.valid)
    return {
      status: 'weighted-qudit-factory-round-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const k = round.code.logicalOutputs,
    n = round.code.physicalInputs,
    p = round.code.prime,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.requiredAcceptedBlocks, 1, 128) ||
    !safe(r.minimumModeledCorrectOutputs, 0, r.requiredAcceptedBlocks * k) ||
    !safe(r.maximumAttempts, 1, 1000) ||
    !safe(r.maximumRawInputStates, 1, Number.MAX_SAFE_INTEGER) ||
    BigInt(n) * BigInt(r.maximumAttempts) > BigInt(r.maximumRawInputStates) ||
    !safe(r.maxStates, 1, 1000000) ||
    !safe(r.maxTransitions, 1, 10000000) ||
    !safe(r.maxIntegerBits, 1, 32768)
  )
    throw new RangeError('Invalid finite accepted-block factory resource bounds');
  const checked = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Weighted factory integer budget exceeded');
    return x;
  };
  const target = r.minimumJointProbability;
  if (
    typeof target.numerator !== 'string' ||
    typeof target.denominator !== 'string' ||
    target.numerator.length > Math.ceil(r.maxIntegerBits / 3) + 2 ||
    target.denominator.length > Math.ceil(r.maxIntegerBits / 3) + 2 ||
    !/^(0|[1-9][0-9]*)$/.test(target.numerator) ||
    !/^[1-9][0-9]*$/.test(target.denominator)
  )
    throw new RangeError('Invalid declared factory joint probability target');
  const targetN = checked(BigInt(target.numerator)),
    targetD = checked(BigInt(target.denominator));
  if (targetN > targetD) throw new RangeError('Invalid declared factory target probability');
  const den = r.round.siteWeights.reduce(
    (a, row) => checked(a * row.reduce((s, x) => s + BigInt(x), 0n)),
    1n,
  );
  const outcomes = Array<bigint>(k + 1).fill(0n);
  for (const x of round.acceptedLogicalMass) {
    if (x.mass === null) throw new Error('Original accepted joint mass missing');
    const d = BigInt(x.mass.denominator);
    if (den % d !== 0n) throw new Error('Original accepted mass denominator mismatch');
    const correct = Array.from({ length: k }, (_, i) => Math.floor(x.key / p ** i) % p).filter(
      (z) => z === 0,
    ).length;
    outcomes[correct] = checked(outcomes[correct]! + BigInt(x.mass.numerator) * (den / d));
  }
  const accepted = outcomes.reduce((a, b) => a + b, 0n),
    reject = den - accepted;
  if (reject < 0n) throw new Error('Original round acceptance exceeds total mass');
  const width = r.requiredAcceptedBlocks * k + 1,
    possible = BigInt(r.requiredAcceptedBlocks) * BigInt(width);
  if (possible > BigInt(r.maxStates))
    return {
      status: 'weighted-qudit-factory-state-cap-withheld' as const,
      scope,
      certificate: null,
    };
  let active = new Map<number, bigint>([[0, 1n]]),
    done = 0n,
    good = 0n,
    total = 1n,
    expected = 0n,
    transitions = 0;
  const byAttempt = [];
  for (let t = 1; t <= r.maximumAttempts; t++) {
    const activeMass = [...active.values()].reduce((a, b) => a + b, 0n);
    expected = checked((expected + activeMass) * den);
    total = checked(total * den);
    done = checked(done * den);
    good = checked(good * den);
    const next = new Map<number, bigint>();
    let finishedNow = 0n,
      goodNow = 0n;
    const add = (key: number, mass: bigint) => {
      next.set(key, checked((next.get(key) ?? 0n) + mass));
    };
    for (const [key, mass] of active) {
      const blocks = Math.floor(key / width),
        correct = key % width;
      if (reject > 0n) {
        if (++transitions > r.maxTransitions)
          return {
            status: 'weighted-qudit-factory-transition-cap-withheld' as const,
            scope,
            certificate: null,
          };
        add(key, checked(mass * reject));
      }
      for (let z = 0; z <= k; z++) {
        const w = outcomes[z]!;
        if (w === 0n) continue;
        if (++transitions > r.maxTransitions)
          return {
            status: 'weighted-qudit-factory-transition-cap-withheld' as const,
            scope,
            certificate: null,
          };
        const m = checked(mass * w);
        if (blocks + 1 === r.requiredAcceptedBlocks) {
          finishedNow = checked(finishedNow + m);
          if (correct + z >= r.minimumModeledCorrectOutputs) goodNow = checked(goodNow + m);
        } else add((blocks + 1) * width + correct + z, m);
      }
    }
    done = checked(done + finishedNow);
    good = checked(good + goodNow);
    if ([...next.values()].reduce((a, b) => a + b, 0n) + done !== total)
      throw new Error('Factory active and stopped mass not conserved');
    byAttempt.push({
      attempt: t,
      stoppedNow: ratio(finishedNow, total),
      cumulativeAcceptedBlocksGoal: ratio(done, total),
      cumulativeJointGoal: ratio(good, total),
    });
    active = next;
  }
  const certificate = {
    round,
    independentRoundReplay: replay,
    transitions,
    acceptedBlockCorrectCountMass: outcomes.map((w, correctOutputs) => ({
      correctOutputs,
      mass: ratio(w, den),
    })),
    rejectionMass: ratio(reject, den),
    byAttempt,
    acceptedBlocksGoalProbability: ratio(done, total),
    jointGoalProbability: ratio(good, total),
    conditionalModeledCorrectOutputGoalProbability: ratio(good, done),
    expectedRawInputStates: ratio(checked(BigInt(n) * expected), total),
    maximumRawInputStates: n * r.maximumAttempts,
    minimumJointProbabilityEstablished: good * targetD >= targetN * total,
    hardwareExecuted: false as const,
    modeledCorrectOutputsObservable: false as const,
  };
  return {
    status: 'certified-weighted-qudit-observable-factory-stopping' as const,
    scope,
    certificate,
  };
}
