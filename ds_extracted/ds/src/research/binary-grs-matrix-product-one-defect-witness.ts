import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import {
  certifyBinaryGrsMatrixProductEquality,
  type BinaryGrsMatrixProductEqualityRequest,
} from './binary-grs-matrix-product-equality-criterion.js';
/** Search the finite weight-(d2+1) witness family: a minimum-weight second
 * GRS codeword, one exceptional coefficient yielding two nonzero output
 * blocks, and the usual binary choices elsewhere. A successful witness
 * closes a strict +1 classical bound; exhaustion makes no global claim. */
export function findBinaryGrsMatrixProductOneDefectWitness(
  input: BinaryGrsMatrixProductEqualityRequest,
  maxDefectTrials: number,
) {
  const r = structuredClone(input),
    F = createBinaryExtensionField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length,
    criterion = certifyBinaryGrsMatrixProductEquality(r),
    scope = 'finite-two-GRS-one-defect-minimum-support-upper-witness' as const;
  if (!Number.isSafeInteger(maxDefectTrials) || maxDefectTrials < 1 || maxDefectTrials > 2_000_000)
    throw new RangeError('Invalid one-defect witness budget');
  if (!criterion.certificate)
    return { status: 'one-defect-classical-criterion-withheld' as const, scope, certificate: null };
  const c = criterion.certificate,
    d2 = c.secondDistance;
  if (c.equalityWitness !== null || c.standardLowerBound !== d2 || c.certifiedLowerBound !== d2 + 1)
    return {
      status: 'one-defect-strict-criterion-not-applicable' as const,
      scope,
      certificate: null,
    };
  const H = c.firstParityCheck,
    [l0, l1] = c.normalizedCoefficientChoices,
    delta = F.add(l0!, l1!),
    all = Array.from({ length: n }, (_, i) => i),
    pack = (v: readonly number[]) =>
      v.reduce((z, x, j) => z | (BigInt(x) << BigInt(j * r.field.degree)), 0n),
    syn = (v: readonly number[]) =>
      H.map((row) => row.reduce((s, x, j) => F.add(s, F.multiply(x, v[j]!)), 0)),
    product = (x: readonly number[], y: readonly number[]) =>
      r.definingMatrix[0]!.flatMap((a, j) =>
        x.map((v, i) => F.add(F.multiply(a, v), F.multiply(r.definingMatrix[1]![j]!, y[i]!))),
      ),
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  type Witness = {
    support: number[];
    exceptionalPosition: number;
    exceptionalCoefficient: number;
    binaryChoices: string;
    first: number[];
    second: number[];
    product: number[];
  };
  const state: { supports: number; trials: number; exhausted: boolean; witness: Witness | null } = {
    supports: 0,
    trials: 0,
    exhausted: false,
    witness: null,
  };
  function visit(start: number, support: number[]) {
    if (support.length === d2) {
      state.supports++;
      const S = new Set(support),
        zeros = all.filter((j) => !S.has(j)),
        y = all.map((j) =>
          S.has(j)
            ? zeros.reduce(
                (v, z) =>
                  F.multiply(
                    v,
                    F.add(r.second.evaluationPoints[j]!, r.second.evaluationPoints[z]!),
                  ),
                r.second.multipliers[j]!,
              )
            : 0,
        ),
        base = y.map((x) => F.multiply(l0!, x)),
        target = pack(syn(base)),
        columns = support.map((j) =>
          pack(H.map((row) => F.multiply(row[j]!, F.multiply(delta, y[j]!)))),
        );
      for (const [exceptionalIndex, pos] of support.entries()) {
        const basis = new Map<number, { v: bigint; mask: bigint }>(),
          high = (x: bigint) => x.toString(2).length - 1;
        for (const [i, x] of columns.entries()) {
          if (i === exceptionalIndex) continue;
          let v = x,
            mask = 1n << BigInt(i);
          while (v !== 0n) {
            const k = high(v),
              old = basis.get(k);
            if (!old) {
              basis.set(k, { v, mask });
              break;
            }
            v ^= old.v;
            mask ^= old.mask;
          }
        }
        for (let exceptional = 0; exceptional < q; exceptional++) {
          if (exceptional === l0 || exceptional === l1) continue;
          if (state.trials === maxDefectTrials) {
            state.exhausted = true;
            return;
          }
          state.trials++;
          const shift = F.multiply(F.add(l0!, exceptional), y[pos]!);
          let v = target ^ pack(H.map((row) => F.multiply(row[pos]!, shift))),
            mask = 0n;
          while (v !== 0n) {
            const old = basis.get(high(v));
            if (!old) break;
            v ^= old.v;
            mask ^= old.mask;
          }
          if (v !== 0n) continue;
          const x = [...base];
          x[pos] = F.multiply(exceptional, y[pos]!);
          for (const [i, j] of support.entries())
            if ((mask & (1n << BigInt(i))) !== 0n) x[j] = F.add(x[j]!, F.multiply(delta, y[j]!));
          const word = product(x, y);
          if (syn(x).some((z) => z !== 0) || weight(word) !== d2 + 1)
            throw new Error('One-defect witness invariant');
          state.witness = {
            support: [...support],
            exceptionalPosition: pos,
            exceptionalCoefficient: exceptional,
            binaryChoices: mask.toString(),
            first: x,
            second: y,
            product: word,
          };
          return;
        }
      }
      return;
    }
    for (let j = start; j <= n - (d2 - support.length); j++) {
      support.push(j);
      visit(j + 1, support);
      support.pop();
      if (state.witness !== null || Boolean(state.exhausted)) return;
    }
  }
  visit(0, []);
  if (state.witness === null)
    return {
      status: state.exhausted
        ? ('one-defect-search-budget-exhausted' as const)
        : ('one-defect-family-no-witness' as const),
      scope,
      certificate: null,
    };
  return {
    status: 'certified-matrix-product-one-defect-upper-witness' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, state.witness]))
        .digest('hex'),
      criterion,
      witness: state.witness,
      exactClassicalDistance: d2 + 1,
      supportsVisited: state.supports,
      defectTrials: state.trials,
      quantumDistanceEstablished: false as const,
    },
  };
}
