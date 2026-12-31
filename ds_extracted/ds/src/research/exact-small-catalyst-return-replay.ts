import { createHash } from 'node:crypto';
import {
  boundedCatalystCyclotomic,
  type CatalystCyclotomic,
} from './bounded-catalyst-cyclotomic.js';
import type {
  ExactSmallCatalystReturnRequest,
  certifyExactSmallCatalystReturn,
} from './exact-small-catalyst-return.js';
export type ExactSmallCatalystReturnReport = ReturnType<typeof certifyExactSmallCatalystReturn>;
/** Independently propagate the two original projective basis vectors
 * gate by gate, not through the producer's exact full matrix. */
export function verifyExactSmallCatalystReturn(
  input: ExactSmallCatalystReturnRequest,
  claimed: ExactSmallCatalystReturnReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const q = r.circuit.logicalQubits,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(q, 2, 3) ||
      r.catalyst.length !== 2 ** (q - 1) ||
      !safe(r.maximumReturnWork, 1, 10000000) ||
      !safe(r.circuit.maxWork, 1, 10000000) ||
      r.circuit.operations.length > 64
    )
      return mismatch('Original catalyst circuit or work limit invalid');
    const dim = 2 ** q,
      work = 2 * dim * (dim + r.circuit.operations.length * 4 + 1),
      matrixWork =
        r.circuit.operations.length * (dim * dim + dim * dim * dim) +
        dim * dim * dim +
        8 * dim * dim;
    if (work > r.maximumReturnWork || matrixWork > r.circuit.maxWork)
      return mismatch('Original catalyst proof work withheld');
    const a = boundedCatalystCyclotomic(r.circuit.maxRationalBits),
      v = r.catalyst.map(a.parse),
      phases = [a.parse(r.phaseZero), a.parse(r.phaseOne)],
      norm = v.reduce((s, x) => a.add(s, a.mul(a.conj(x), x)), a.zero);
    if (a.eq(norm, a.zero) || phases.some((x) => !a.eq(a.mul(a.conj(x), x), a.one)))
      return mismatch('Original catalyst vector or phases invalid');
    const gates = new Set(['h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cz']),
      seen = new Set<string>();
    let onlineTCount = 0;
    for (const op of r.circuit.operations) {
      const arity = op.gate === 'cx' || op.gate === 'cz' ? 2 : 1;
      if (
        !gates.has(op.gate) ||
        typeof op.id !== 'string' ||
        !op.id.trim() ||
        seen.has(op.id) ||
        op.qubits.length !== arity ||
        new Set(op.qubits).size !== arity ||
        op.qubits.some((i) => !safe(i, 0, q - 1))
      )
        return mismatch('Original finite counted Clifford+T gate invalid');
      seen.add(op.id);
      if (op.gate === 't' || op.gate === 'tdg') onlineTCount++;
    }
    const basisOutputs = [];
    for (const b of [0, 1]) {
      const src = Array.from({ length: dim }, (_, i) =>
        i % 2 === b ? v[Math.floor(i / 2)]! : a.zero,
      );
      let state = [...src];
      for (const op of r.circuit.operations) {
        const bit = 1 << op.qubits[0]!,
          second = op.qubits.length === 2 ? 1 << op.qubits[1]! : 0;
        const out = Array<CatalystCyclotomic>(dim).fill(a.zero);
        if (op.gate === 'h') {
          for (let i = 0; i < dim; i++)
            if ((i & bit) === 0) {
              out[i] = a.mul(a.h, a.add(state[i]!, state[i | bit]!));
              out[i | bit] = a.mul(a.h, a.add(state[i]!, a.neg(state[i | bit]!)));
            }
        } else
          for (let i = 0; i < dim; i++) {
            const set = (i & bit) !== 0;
            switch (op.gate) {
              case 'x':
                out[i ^ bit] = state[i]!;
                break;
              case 'y':
                out[i ^ bit] = a.mul(set ? a.neg(a.imag) : a.imag, state[i]!);
                break;
              case 'z':
                out[i] = set ? a.neg(state[i]!) : state[i]!;
                break;
              case 's':
                out[i] = set ? a.mul(a.imag, state[i]!) : state[i]!;
                break;
              case 'sdg':
                out[i] = set ? a.mul(a.neg(a.imag), state[i]!) : state[i]!;
                break;
              case 't':
                out[i] = set ? a.mul(a.t, state[i]!) : state[i]!;
                break;
              case 'tdg':
                out[i] = set ? a.mul(a.conj(a.t), state[i]!) : state[i]!;
                break;
              case 'cx':
                out[set ? i ^ second : i] = state[i]!;
                break;
              case 'cz':
                out[i] = set && (i & second) !== 0 ? a.neg(state[i]!) : state[i]!;
                break;
              default:
                return mismatch('Original uncounted or unsupported catalyst gate');
            }
          }
        state = out;
      }
      if (state.some((x, i) => !a.eq(x, a.mul(src[i]!, phases[b]!))))
        return mismatch(
          'Independent original basis propagation fails exact catalyst factor return',
        );
      basisOutputs.push(state.map(a.show));
    }
    const expected = {
        onlineTCount,
        catalystQubits: q - 1,
        projectiveNormSquared: a.show(norm),
        declaredDataPhases: phases.map(a.show),
        basisOutputs,
        requiredReturnWork: work,
        exactCatalystFactorReturn: true as const,
        arbitraryAngleSynthesisEstablished: false as const,
        offlineCatalystPreparationEstablished: false as const,
        physicalNoiseOrHardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-exact-small-catalyst-return') ||
      !Object.is(
        p.scope,
        'finite-exact-small-clifford-T-declared-catalyst-state-return-and-data-diagonal-action',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact catalyst return certificate differs');
    return {
      status: 'verified-exact-small-catalyst-return' as const,
      certificate: {
        artifactDigest: digest,
        onlineTCount,
        catalystQubits: q - 1,
        exactCatalystFactorReturn: true as const,
        arbitraryAngleSynthesisEstablished: false as const,
        offlineCatalystPreparationEstablished: false as const,
        physicalNoiseOrHardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
