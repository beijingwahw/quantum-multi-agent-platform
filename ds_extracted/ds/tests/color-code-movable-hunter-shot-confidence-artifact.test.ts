import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileColorCodeMovableTimePlanningArtifact } from '../src/core/qpu/color-code-movable-time-planning-artifact.js';
import { describeColorCodeMovableFixedRouteRisk } from '../src/core/qpu/color-code-movable-hunter-risk-artifact.js';
import { compileColorCodeMovableHunterShotConfidenceArtifact } from '../src/core/qpu/color-code-movable-hunter-shot-confidence-artifact.js';
import { verifyColorCodeMovableHunterShotConfidenceArtifact } from '../src/core/qpu/color-code-movable-hunter-shot-confidence-artifact-replay.js';
test('fixed three-edge route binds exact conditional joint-shot Hunter confidence', () => {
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
    denominator = 4096,
    edgeBounds = edges.map((edge) => ({ edge, xxUpperUnits: 500, zzUpperUnits: 500 })),
    fixed = { route, routeProof, denominator, edgeBounds },
    manifest = describeColorCodeMovableFixedRouteRisk(fixed);
  assert.ok(manifest.certificate);
  assert.equal(manifest.certificate.events.length, 3);

  const eventIds = manifest.certificate.events.map((x) => x.id);
  const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
  const jointShots = {
    routeArtifactDigest: manifest.certificate.routeArtifactDigest,
    modelId: 'declared-same-route-joint-shots',
    shots: Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      occurredEventIds: i < 100 ? eventIds : [],
    })),
    selectedPairs: [
      { firstEventId: eventIds[0]!, secondEventId: eventIds[1]! },
      { firstEventId: eventIds[1]!, secondEventId: eventIds[2]! },
    ],
    alphaPerEndpoint: f(1, 100),
    maximumFamilyAlpha: f(1, 20),
    gridBits: 12,
    targetRiskUpperUnits: 1000,
    maxIntegerBits: 20000,
    maximumWork: 1000000,
    assumption: 'fixed-iid-joint-event-outcome-shots' as const,
  };
  const r = { ...fixed, jointShots },
    p = compileColorCodeMovableHunterShotConfidenceArtifact(r);
  assert.ok(p.certificate);
  assert.ok(
    p.certificate.shotConfidenceHunterUpperUnits < p.certificate.shotConfidenceBooleUpperUnits,
  );
  assert.deepEqual(p.certificate.conditionalJointConfidenceLower, f(19, 20));
  assert.equal(
    verifyColorCodeMovableHunterShotConfidenceArtifact(r, p).status,
    'verified-fixed-color-code-Hunter-shot-confidence-artifact',
  );
  assert.equal(
    compileColorCodeMovableHunterShotConfidenceArtifact({
      ...r,
      jointShots: { ...jointShots, routeArtifactDigest: 'wrong' },
    }).status,
    'color-code-Hunter-shot-route-binding-withheld',
  );
});
