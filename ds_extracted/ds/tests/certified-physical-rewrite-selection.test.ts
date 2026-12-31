import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCertifiedPhysicalCliffordTRewrite,
  type CertifiedPhysicalRewriteSelectionRequest,
} from '../src/research/certified-physical-rewrite-selection.js';
const c = (r: number) => ({ realNumerator: r, imaginaryNumerator: 0, denominator: 1 });
const basis = (n: number, i: number) => Array.from({ length: n }, (_, j) => c(i === j ? 1 : 0));
const flip = (n: number, mask: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => c((i ^ mask) === j ? 1 : 0)),
  );
const phys = {
  codeVectors: [basis(4, 0), basis(4, 2)],
  physicalUnitary: flip(4, 2),
  postGateNoise: [{ id: 'I', matrix: flip(4, 0), weight: { numerator: '1', denominator: '1' } }],
  maxRationalBits: 256,
  maxWork: 100000,
};
const ops = (gates: Array<'t' | 'x' | 'h' | 'z'>) =>
  gates.map((gate, i) => ({ id: String(i), gate, qubits: [0] }));
const r: CertifiedPhysicalRewriteSelectionRequest = {
  logicalQubits: 1,
  reference: ops(['t', 'x', 't']),
  candidates: [
    {
      id: 'cheap-but-wrong',
      operations: ops(['x']),
      physical: { ...phys, physicalUnitary: flip(4, 0) },
    },
    { id: 'verified-block', operations: ops(['h', 'z', 'h']), physical: phys },
  ],
  weights: { t: 10, ccz: 30, clifford: 1 },
  maxRationalBits: 256,
  maxWorkPerCircuit: 10000,
  maxTotalWork: 1000000,
};
test('symbolically cheaper candidate with wrong physical action is rejected; next exact block selected', () => {
  const e = selectCertifiedPhysicalCliffordTRewrite(r);
  assert.equal(e.status, 'minimum-symbolic-cost-among-declared-physical-certificates');
  assert.equal(e.selected?.id, 'verified-block');
  assert.equal(e.selected?.symbolicCost, 3);
  assert.equal(e.candidates[0]?.equivalent, true);
  assert.equal(e.candidates[0]?.physicalProof?.status, 'physical-block-not-certified');
  const fixed = selectCertifiedPhysicalCliffordTRewrite({
    ...r,
    candidates: [{ ...r.candidates[0]!, physical: phys }, r.candidates[1]!],
  });
  assert.equal(fixed.selected?.id, 'cheap-but-wrong');
});
test('different code basis and insufficient global allowance fail closed', () => {
  assert.throws(
    () =>
      selectCertifiedPhysicalCliffordTRewrite({
        ...r,
        candidates: [
          r.candidates[0]!,
          { ...r.candidates[1]!, physical: { ...phys, codeVectors: [basis(4, 2), basis(4, 0)] } },
        ],
      }),
    /same exact code/,
  );
  assert.equal(
    selectCertifiedPhysicalCliffordTRewrite({ ...r, maxTotalWork: 1 }).status,
    'physical-selection-work-exhausted',
  );
});
