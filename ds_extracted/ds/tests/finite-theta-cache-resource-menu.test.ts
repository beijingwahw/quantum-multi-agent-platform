import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectFiniteThetaCacheResourceMenu,
  type FiniteThetaCacheResourceMenuRequest,
} from '../src/research/finite-theta-cache-resource-menu.js';
import { verifyFiniteThetaCacheResourceMenu } from '../src/research/finite-theta-cache-resource-menu-replay.js';
import type { ExactSmallCatalystReturnRequest } from '../src/research/exact-small-catalyst-return.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator }),
  z = (re: number) => ({
    real: { rational: f(re), sqrt2: f(0) },
    imaginary: { rational: f(0), sqrt2: f(0) },
  }),
  exactReturn: ExactSmallCatalystReturnRequest = {
    circuit: {
      logicalQubits: 2,
      operations: [{ id: 'cx', gate: 'cx', qubits: [0, 1] }],
      maxRationalBits: 512,
      maxWork: 10000,
    },
    catalyst: [z(1), z(-1)],
    phaseZero: z(1),
    phaseOne: z(-1),
    maximumReturnWork: 10000,
  };
test('declared cache prep paid once, resident qubit and exact cost choose better amortization', () => {
  const cache = {
    exactReturn,
    declaredOfflinePreparationTCount: 20,
    declaredPreparationInfidelityUpper: f(1, 100),
    declaredPerUseTargetApproximationUpper: f(1, 1000),
  };
  const r: FiniteThetaCacheResourceMenuRequest = {
    groups: [
      {
        id: 'a',
        uses: 100,
        scratchTCountPerUse: 3,
        scratchDeclaredApproximationUpperPerUse: f(1, 1000),
        cache,
      },
      {
        id: 'b',
        uses: 10,
        scratchTCountPerUse: 4,
        scratchDeclaredApproximationUpperPerUse: f(1, 1000),
        cache,
      },
    ],
    maximumResidentCatalystQubits: 1,
    maximumDeclaredTotalError: f(12, 100),
    maximumSearchAssignments: 4,
    maxRationalBits: 512,
  };
  const p = selectFiniteThetaCacheResourceMenu(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.selected, {
    cacheGroupIds: ['a'],
    totalDeclaredTGates: '60',
    declaredTotalErrorUpper: { numerator: '3', denominator: '25' },
    residentCatalystQubits: 1,
  });
  assert.equal(p.certificate.rows[0]?.cache?.declaredTotalErrorUpper.numerator, '11');
  assert.equal(
    verifyFiniteThetaCacheResourceMenu(r, p).status,
    'verified-finite-declared-theta-cache-resource-menu',
  );
  const tight = { ...r, maximumDeclaredTotalError: f(11, 100) },
    q = selectFiniteThetaCacheResourceMenu(tight);
  assert.deepEqual(q.certificate?.selected?.cacheGroupIds, []);
  assert.equal(q.certificate?.selected?.totalDeclaredTGates, '340');
  const bad = structuredClone(p);
  Object.defineProperty(bad.certificate.rows[0]!, 'cacheReturnProof', { value: null });
  assert.equal(verifyFiniteThetaCacheResourceMenu(r, bad).status, 'proof-mismatch');
  assert.equal(
    selectFiniteThetaCacheResourceMenu({ ...r, maximumSearchAssignments: 3 }).certificate,
    null,
  );
  const invalid = {
    ...r,
    groups: [
      {
        ...r.groups[0]!,
        cache: { ...cache, exactReturn: { ...exactReturn, catalyst: [z(1), z(0)] } },
      },
      r.groups[1]!,
    ],
  };
  assert.equal(
    selectFiniteThetaCacheResourceMenu(invalid).status,
    'theta-cache-original-factor-return-withheld',
  );
});
test('declared no feasible error menu is separate from withheld proof', () => {
  const r: FiniteThetaCacheResourceMenuRequest = {
    groups: [
      {
        id: 'g',
        uses: 10,
        scratchTCountPerUse: 1,
        scratchDeclaredApproximationUpperPerUse: f(1, 10),
        cache: null,
      },
    ],
    maximumResidentCatalystQubits: 0,
    maximumDeclaredTotalError: f(9, 10),
    maximumSearchAssignments: 2,
    maxRationalBits: 512,
  };
  const p = selectFiniteThetaCacheResourceMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.feasibleAssignments, 0);
  assert.equal(p.certificate.selected, null);
  assert.equal(
    verifyFiniteThetaCacheResourceMenu(r, p).status,
    'verified-finite-declared-theta-cache-resource-menu',
  );
});
