import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyComplexDephasingCyclePenalty,
  type ComplexDephasingCyclePenaltyRequest,
} from './complex-dephasing-cycle-penalty.js';
import { verifyComplexDephasingCyclePenalty } from './complex-dephasing-cycle-penalty-replay.js';
export interface ComplexDephasingCyclePackingRequest extends Omit<
  ComplexDephasingCyclePenaltyRequest,
  'edgeDisjointCycles'
> {
  readonly candidateCycles: ReadonlyArray<readonly number[]>;
  readonly maximumPackingWork: number;
}
/** Find the maximum additive bound over an explicitly declared finite cycle
 * menu, using an exact edge-mask DP. Does not claim all graph cycles were supplied. */
export function certifyComplexDephasingCyclePacking(input: ComplexDephasingCyclePackingRequest) {
  const r = structuredClone(input),
    scope = 'exact-declared-finite-dephasing-cycle-packing-upper-bound' as const,
    n = r.weightedCorrelation.length;
  if (
    !Number.isSafeInteger(r.maximumPackingWork) ||
    r.maximumPackingWork < 1 ||
    r.maximumPackingWork > 10000000 ||
    r.candidateCycles.length > 20
  )
    throw new RangeError('Invalid finite cycle packing budget');
  const A = boundedComplexRational(r.maxIntegerBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    request = (edgeDisjointCycles: ReadonlyArray<readonly number[]>) => ({
      weightedCorrelation: r.weightedCorrelation,
      maxIntegerBits: r.maxIntegerBits,
      edgeDisjointCycles,
    }),
    mask = (cycle: readonly number[]) =>
      cycle.reduce((z, u, j) => {
        const v = cycle[(j + 1) % cycle.length]!;
        return z | (1n << BigInt(Math.min(u, v) * n + Math.max(u, v)));
      }, 0n);
  const base = certifyComplexDephasingCyclePenalty(request([]));
  if (!base.certificate || !verifyComplexDephasingCyclePenalty(request([]), base).certificate)
    return { status: 'dephasing-cycle-packing-base-withheld' as const, scope, certificate: null };
  try {
    const candidates = [];
    for (const cycle of r.candidateCycles) {
      const proof = certifyComplexDephasingCyclePenalty(request([cycle])),
        v = verifyComplexDephasingCyclePenalty(request([cycle]), proof);
      if (!proof.certificate || !v.certificate)
        return {
          status: 'dephasing-cycle-packing-candidate-withheld' as const,
          scope,
          certificate: null,
        };
      candidates.push({
        proof,
        replay: v,
        edgeMask: mask(cycle).toString(),
        penalty: v.certificate.totalCyclePenalty,
      });
    }
    let states = new Map<bigint, { weight: SignedRational; selection: bigint }>([
        [0n, { weight: zero, selection: 0n }],
      ]),
      work = 0;
    const better = (
      x: { weight: SignedRational; selection: bigint },
      y: { weight: SignedRational; selection: bigint },
    ) =>
      cmp(x.weight, y.weight) > 0n || (cmp(x.weight, y.weight) === 0n && x.selection < y.selection);
    for (const [i, c] of candidates.entries()) {
      const next = new Map(states),
        edges = BigInt(c.edgeMask),
        w = parse(c.penalty);
      for (const [used, value] of states) {
        if (++work > r.maximumPackingWork)
          return {
            status: 'dephasing-cycle-packing-work-withheld' as const,
            scope,
            certificate: null,
          };
        if ((used & edges) !== 0n) continue;
        const k = used | edges,
          proposed = {
            weight: A.add(value.weight, w),
            selection: value.selection | (1n << BigInt(i)),
          },
          old = next.get(k);
        if (!old || better(proposed, old)) next.set(k, proposed);
      }
      states = next;
    }
    let best = { weight: zero, selection: 0n };
    for (const x of states.values()) if (better(x, best)) best = x;
    const selected = r.candidateCycles.flatMap((vertices, i) =>
        (best.selection & (1n << BigInt(i))) !== 0n ? [{ index: i, vertices }] : [],
      ),
      selectedRequest = request(selected.map((x) => x.vertices)),
      selectedProof = certifyComplexDephasingCyclePenalty(selectedRequest),
      selectedReplay = verifyComplexDephasingCyclePenalty(selectedRequest, selectedProof);
    if (
      !selectedProof.certificate ||
      !selectedReplay.certificate ||
      cmp(parse(selectedReplay.certificate.totalCyclePenalty), best.weight) !== 0n
    )
      return {
        status: 'dephasing-cycle-packing-selected-proof-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: 'certified-optimal-declared-dephasing-cycle-packing' as const,
      scope,
      certificate: {
        baseProof: base,
        candidates,
        selectedCandidateIndices: selected.map((x) => x.index),
        selectedProof,
        selectedReplay,
        maximumDeclaredCyclePenalty: serializeSignedRational(best.weight),
        cycleRefinedUpperBound: selectedReplay.certificate.cycleRefinedUpperBound,
        completeDeclaredMenuOptimalityEstablished: true as const,
        completeGraphCycleOptimalityEstablished: false as const,
        exactRecoveryOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-cycle-packing-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
