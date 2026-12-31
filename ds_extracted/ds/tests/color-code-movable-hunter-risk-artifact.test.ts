import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact.js';
import {
  describeColorCodeMovableFixedRouteRisk,
  compileColorCodeMovableHunterRiskArtifact,
} from '../src/core/qpu/color-code-movable-hunter-risk-artifact.js';
import { verifyColorCodeMovableHunterRiskArtifact } from '../src/core/qpu/color-code-movable-hunter-risk-artifact-replay.js';
test('fixed three-edge movable route joint proof certifies 2.5% target while Boole does not', () => {
  const edges = [
      ['c', 'x'],
      ['x', 'y'],
      ['y', 't'],
    ] as const,
    route = {
      program: {
        edges,
        logicalPlacement: [
          { logicalId: 'C', vertex: 'c' },
          { logicalId: 'T', vertex: 't' },
        ],
        operations: [{ id: 'g', controlId: 'C', targetId: 'T' }],
        allowMovement: true,
        maxUnionEdges: 3,
        maxPathExpansions: 100,
        maxPairTrials: 100,
        maxCandidates: 100,
        maxStates: 128,
        maxMenus: 128,
        maxTransitionNodes: 10000,
      },
      phase0Ticks: 3,
      phase1Ticks: 4,
      movementCommitTicks: 2,
      maxTotalTicks: 20,
    },
    routeProof = compileColorCodeMovableTimePlanningArtifact(route),
    denominator = 1000,
    edgeBounds = edges.map((edge) => ({ edge, xxUpperUnits: 10, zzUpperUnits: 10 })),
    fixed = { route, routeProof, denominator, edgeBounds },
    manifest = describeColorCodeMovableFixedRouteRisk(fixed);
  assert.ok(manifest.certificate);
  assert.equal(manifest.certificate.events.length, 3);
  const [A, B, C] = manifest.certificate.events.map((x) => x.id);
  const jointEvidence = {
      routeArtifactDigest: manifest.certificate.routeArtifactDigest,
      modelId: 'declared-same-fixed-route',
      jointPopulation: [
        { id: 'A', massUnits: 4, occurredEventIds: [A!] },
        { id: 'C', massUnits: 6, occurredEventIds: [C!] },
        { id: 'AB', massUnits: 6, occurredEventIds: [A!, B!] },
        { id: 'BC', massUnits: 4, occurredEventIds: [B!, C!] },
        { id: 'none', massUnits: 980, occurredEventIds: [] },
      ],
      pairLowerBounds: [
        { firstEventId: A!, secondEventId: B!, lowerUnits: 6 },
        { firstEventId: B!, secondEventId: C!, lowerUnits: 4 },
      ],
      targetRiskUpperUnits: 25,
      maximumWork: 1000,
    },
    r = { ...fixed, jointEvidence },
    p = compileColorCodeMovableHunterRiskArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.booleUpperUnits, 30);
  assert.equal(p.certificate.hunterUpperUnits, 20);
  assert.equal(p.certificate.targetEstablished, true);
  assert.equal(
    verifyColorCodeMovableHunterRiskArtifact(r, p).status,
    'verified-fixed-color-code-Hunter-risk-artifact',
  );
  assert.equal(
    compileColorCodeMovableHunterRiskArtifact({
      ...r,
      jointEvidence: { ...jointEvidence, routeArtifactDigest: 'wrong' },
    }).status,
    'color-code-Hunter-route-binding-withheld',
  );
  const fallback = compileColorCodeMovableHunterRiskArtifact({
    ...r,
    jointEvidence: { ...jointEvidence, pairLowerBounds: [] },
  });
  assert.equal(fallback.certificate?.hunterUpperUnits, 30);
  assert.equal(fallback.certificate?.targetEstablished, false);
});
