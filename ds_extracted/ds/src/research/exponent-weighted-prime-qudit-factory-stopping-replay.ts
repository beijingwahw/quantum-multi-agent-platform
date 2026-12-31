import { verifyExponentWeightedPrimeQuditDistillation } from './exponent-weighted-prime-qudit-distillation-replay.js';
import type {
  ExponentWeightedPrimeQuditFactoryStoppingRequest,
  certifyExponentWeightedPrimeQuditFactoryStopping,
} from './exponent-weighted-prime-qudit-factory-stopping.js';
export type ExponentWeightedPrimeQuditFactoryStoppingReport = ReturnType<
  typeof certifyExponentWeightedPrimeQuditFactoryStopping
>;
/** Independent negative-binomial stopping-time calculation and accepted
 * block correctness-polynomial convolution. Reconstruct original active
 * state transition census from positive polynomial coefficient supports. */
export function verifyExponentWeightedPrimeQuditFactoryStopping(
  input: ExponentWeightedPrimeQuditFactoryStoppingRequest,
  claimed: ExponentWeightedPrimeQuditFactoryStoppingReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const round = c.round,
      replay = verifyExponentWeightedPrimeQuditDistillation(r.round, round);
    if (!replay.valid || JSON.stringify(replay) !== JSON.stringify(c.independentRoundReplay))
      return mismatch('Original accepted joint round proof differs');
    const k = round.code.logicalOutputs,
      n = round.code.physicalInputs,
      prime = round.code.prime,
      B = r.requiredAcceptedBlocks,
      A = r.maximumAttempts;
    const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
    if (
      !safe(B, 1, 128) ||
      !safe(r.minimumModeledCorrectOutputs, 0, B * k) ||
      !safe(A, 1, 1000) ||
      !safe(r.maximumRawInputStates, 1, Number.MAX_SAFE_INTEGER) ||
      BigInt(n) * BigInt(A) > BigInt(r.maximumRawInputStates) ||
      !safe(r.maxStates, 1, 1000000) ||
      !safe(r.maxTransitions, 1, 10000000) ||
      !safe(r.maxIntegerBits, 1, 32768) ||
      !safe(maxIndependentWork, 1, 100000000) ||
      BigInt(B) * BigInt(B * k + 1) > BigInt(r.maxStates)
    )
      return mismatch('Invalid original factory bounds');
    const work =
      BigInt(B) * BigInt(B * k + 1) * BigInt(k + 1) + BigInt(A) * BigInt(B + 1) * BigInt(B * k + 2);
    if (work > BigInt(maxIndependentWork))
      return { status: 'independent-factory-work-withheld' as const, certificate: null };
    const checked = (x: bigint) => {
      if (x.toString(2).length > r.maxIntegerBits)
        throw new Error('Original factory integer cap exceeded');
      return x;
    };
    const ratio = (n: bigint, d: bigint) => {
      if (d === 0n) return null;
      let a = d,
        b = n;
      while (b !== 0n) {
        const x = a % b;
        a = b;
        b = x;
      }
      return { numerator: String(n / a), denominator: String(d / a) };
    };
    const den = r.round.siteWeights.reduce(
      (prod, row) => checked(prod * row.reduce((s, x) => s + BigInt(x), 0n)),
      1n,
    );
    const outcome = Array<bigint>(k + 1).fill(0n);
    for (const x of round.acceptedLogicalMass) {
      if (!x.mass) return mismatch('Original accepted joint mass missing');
      const d = BigInt(x.mass.denominator);
      if (den % d !== 0n) return mismatch('Original accepted mass denominator differs');
      let zeros = 0;
      for (let j = 0; j < k; j++) if (Math.floor(x.key / prime ** j) % prime === 0) zeros++;
      outcome[zeros] = checked(outcome[zeros]! + BigInt(x.mass.numerator) * (den / d));
    }
    const accepted = outcome.reduce((s, x) => s + x, 0n),
      reject = den - accepted;
    if (reject < 0n) return mismatch('Original accepted round mass exceeds total');
    const polys: bigint[][] = [[1n]];
    for (let b = 1; b <= B; b++) {
      const old = polys[b - 1]!,
        next = Array<bigint>(b * k + 1).fill(0n);
      for (let j = 0; j < old.length; j++)
        for (let q = 0; q < outcome.length; q++)
          next[j + q] = checked(next[j + q]! + old[j]! * outcome[q]!);
      polys.push(next);
    }
    const positiveCount = outcome.filter((x) => x > 0n).length + (reject > 0n ? 1 : 0),
      supports = polys.map((x) => x.filter((v) => v > 0n).length);
    let transitions = 0;
    for (let t = 0; t < A; t++)
      for (let b = 0; b <= Math.min(B - 1, t); b++)
        if (reject > 0n || b === t) transitions += supports[b]! * positiveCount;
    if (transitions > r.maxTransitions || transitions !== c.transitions)
      return mismatch('Original absorbing state transition census differs');
    const allCorrectMass = polys[B]!.slice(r.minimumModeledCorrectOutputs).reduce(
        (s, x) => s + x,
        0n,
      ),
      allAcceptedMass = polys[B]!.reduce((s, x) => s + x, 0n);
    const comb = (n: number, k: number) => {
      let x = 1n;
      for (let j = 1; j <= k; j++) x = checked(x * BigInt(n - j + 1)) / BigInt(j);
      return x;
    };
    let total = 1n,
      rejPower = 1n,
      done = 0n,
      good = 0n,
      weightedCompletion = 0n;
    const byAttempt = [];
    for (let t = 1; t <= A; t++) {
      total = checked(total * den);
      done = checked(done * den);
      good = checked(good * den);
      weightedCompletion = checked(weightedCompletion * den);
      let finish = 0n,
        finishCorrect = 0n;
      if (t >= B) {
        if (t > B) rejPower = checked(rejPower * reject);
        const factor = checked(comb(t - 1, B - 1) * rejPower);
        finish = checked(factor * allAcceptedMass);
        finishCorrect = checked(factor * allCorrectMass);
      }
      done = checked(done + finish);
      good = checked(good + finishCorrect);
      weightedCompletion = checked(weightedCompletion + BigInt(t) * finish);
      byAttempt.push({
        attempt: t,
        stoppedNow: ratio(finish, total),
        cumulativeAcceptedBlocksGoal: ratio(done, total),
        cumulativeJointGoal: ratio(good, total),
      });
    }
    if (done > total || good > done)
      return mismatch('Independent stopping probabilities exceed original mass');
    const expected = checked(weightedCompletion + BigInt(A) * (total - done)),
      target = r.minimumJointProbability;
    if (
      typeof target.numerator !== 'string' ||
      typeof target.denominator !== 'string' ||
      target.numerator.length > Math.ceil(r.maxIntegerBits / 3) + 2 ||
      target.denominator.length > Math.ceil(r.maxIntegerBits / 3) + 2 ||
      !/^(0|[1-9][0-9]*)$/.test(target.numerator) ||
      !/^[1-9][0-9]*$/.test(target.denominator)
    )
      return mismatch('Invalid original joint probability target');
    const tn = checked(BigInt(target.numerator)),
      td = checked(BigInt(target.denominator));
    if (tn > td) return mismatch('Invalid original target probability');
    const expectedCertificate = {
      round,
      independentRoundReplay: replay,
      transitions,
      acceptedBlockCorrectCountMass: outcome.map((w, correctOutputs) => ({
        correctOutputs,
        mass: ratio(w, den),
      })),
      rejectionMass: ratio(reject, den),
      byAttempt,
      acceptedBlocksGoalProbability: ratio(done, total),
      jointGoalProbability: ratio(good, total),
      conditionalModeledCorrectOutputGoalProbability: ratio(good, done),
      expectedRawInputStates: ratio(checked(BigInt(n) * expected), total),
      maximumRawInputStates: n * A,
      minimumJointProbabilityEstablished: good * td >= tn * total,
      hardwareExecuted: false,
      modeledCorrectOutputsObservable: false,
    };
    if (
      !Object.is(p.status, 'certified-weighted-qudit-observable-factory-stopping') ||
      !Object.is(p.scope, 'exact-finite-observable-accepted-block-stop-weighted-qudit-Z-model') ||
      JSON.stringify(c) !== JSON.stringify(expectedCertificate)
    )
      return mismatch(
        'Independent negative-binomial factory stopping and correctness polynomial evidence differs',
      );
    return {
      status: 'verified-weighted-qudit-observable-factory-stopping' as const,
      certificate: {
        acceptedBlocksGoalProbability: c.acceptedBlocksGoalProbability,
        jointGoalProbability: c.jointGoalProbability,
        expectedRawInputStates: c.expectedRawInputStates,
        minimumJointProbabilityEstablished: c.minimumJointProbabilityEstablished,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
