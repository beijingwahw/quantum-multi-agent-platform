import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteThetaCacheOriginalRotationArtifact,
  type FiniteThetaCacheOriginalRotationArtifactRequest,
} from '../src/research/finite-theta-cache-original-rotation-artifact.js';
import { verifyFiniteThetaCacheOriginalRotationArtifact } from '../src/research/finite-theta-cache-original-rotation-artifact-replay.js';
import type { ExactSmallCatalystReturnRequest } from '../src/research/exact-small-catalyst-return.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator }),
  z = (re: number, im = 0) => ({
    real: { rational: f(re), sqrt2: f(0) },
    imaginary: { rational: f(im), sqrt2: f(0) },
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
test('original Pauli strings derive exact angle repetitions even under different global phase', () => {
  const a = {
      id: 'z-angle',
      phaseZero: z(1),
      phaseOne: z(-1),
      scratchTCountPerUse: 2,
      scratchDeclaredApproximationUpperPerUse: f(0),
      cache: {
        exactReturn,
        declaredOfflinePreparationTCount: 1,
        declaredPreparationInfidelityUpper: f(1, 100),
        declaredPerUseTargetApproximationUpper: f(0),
      },
    },
    b = {
      id: 's-angle',
      phaseZero: z(1),
      phaseOne: z(0, 1),
      scratchTCountPerUse: 1,
      scratchDeclaredApproximationUpperPerUse: f(0),
      cache: null,
    };
  const r: FiniteThetaCacheOriginalRotationArtifactRequest = {
    logicalQubits: 3,
    maximumMatchingWork: 1000,
    rotations: [
      { id: 'a', pauli: 'XIZ', phaseZero: z(1), phaseOne: z(-1) },
      { id: 'b', pauli: 'IYZ', phaseZero: z(0, 1), phaseOne: z(0, -1) },
      { id: 'c', pauli: 'ZII', phaseZero: z(1), phaseOne: z(0, 1) },
    ],
    angleOptions: [a, b],
    limits: {
      maximumResidentCatalystQubits: 1,
      maximumDeclaredTotalError: f(1, 100),
      maximumSearchAssignments: 4,
      maxRationalBits: 512,
    },
  };
  const p = compileFiniteThetaCacheOriginalRotationArtifact(r);
  assert.ok(p.certificate);
  assert.deepEqual(
    p.certificate.resourceRequest.groups.map((g) => g.uses),
    [2, 1],
  );
  assert.deepEqual(
    p.certificate.rotationGroups.map((x) => x.angleId),
    ['z-angle', 'z-angle', 's-angle'],
  );
  assert.equal(p.certificate.selected?.totalDeclaredTGates, '2');
  assert.equal(
    verifyFiniteThetaCacheOriginalRotationArtifact(r, p).status,
    'verified-declared-original-Pauli-rotation-theta-cache-artifact',
  );
  assert.throws(
    () =>
      compileFiniteThetaCacheOriginalRotationArtifact({
        ...r,
        angleOptions: [a, { ...b, phaseOne: z(-1) }],
      }),
    /one declaration/,
  );
  assert.throws(
    () =>
      compileFiniteThetaCacheOriginalRotationArtifact({
        ...r,
        angleOptions: [
          { ...a, cache: { ...a.cache, exactReturn: { ...exactReturn, phaseOne: z(1) } } },
          b,
        ],
      }),
    /exact projective target/,
  );
  assert.equal(
    verifyFiniteThetaCacheOriginalRotationArtifact(
      { ...r, rotations: [r.rotations[1]!, r.rotations[0]!, r.rotations[2]!] },
      p,
    ).status,
    'proof-mismatch',
  );
  assert.equal(
    compileFiniteThetaCacheOriginalRotationArtifact({ ...r, maximumMatchingWork: 1 }).certificate,
    null,
  );
});
