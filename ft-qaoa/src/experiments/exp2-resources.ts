import { Rng } from "../core/rng.js";
import { FtQaoaError } from "../core/errors.js";
import { randomIsing } from "../core/ising.js";
import type { IsingModel } from "../core/ising.js";
import { DEFAULT_FT_ASSUMPTIONS, estimateDeepQaoa, selectFtRoute } from "../ft/estimate.js";
import type { DeepQaoaEstimate, FtAssumptions, TFactoryAssumptions, FtRouteSelection } from "../ft/estimate.js";
import { grossCode } from "../ft/codes.js";
import {chooseTFactoryProvision,serialRotationFactoryDemand} from "../ft/factory-schedule.js";
import {chooseIndependentFactoryBank} from "../ft/stochastic-factory-schedule.js";
import {chooseStagedFactoryBank} from "../ft/staged-factory-schedule.js";
import { CONSTANTS_AUDIT, renderConstantsAudit, validateConstantsAudit } from "../ft/constants.js";
import { fmt, fmtInt, writeReport } from "./common.js";
import { pathToFileURL } from "node:url";

const SEED = 20260905;

const T_FACTORY_SCENARIOS: ReadonlyArray<{ id: string; factory: TFactoryAssumptions }> = [
  { id: "optimistic-100ns", factory: { physicalQubits: 5000, nsPerT: 100, epsilonPerT: 1e-12, source: "assumption (100 ns / T, 5k qubits per chain)" } },
  { id: "moderate-10us", factory: { physicalQubits: 5000, nsPerT: 10000, epsilonPerT: 1e-12, source: "assumption (10 us / T, 5k qubits per chain)" } },
  { id: "conservative-60us", factory: { physicalQubits: 12000, nsPerT: 60000, epsilonPerT: 1e-12, source: "assumption (60 us / T, 12k qubits per chain)" } },
];

function modelFor(logicalQubits: number): IsingModel {
  return randomIsing(new Rng(SEED + logicalQubits), logicalQubits, { fieldRange: [0, 0] });
}

interface Row {
  readonly L: number;
  readonly p: number;
  readonly codeId: string;
  readonly d: number;
  readonly blocks: number;
  readonly totalQubits: number;
  readonly wallTime: string;
  readonly wallTimeUs: number;
  readonly selectionStatus: FtRouteSelection["status"];
  readonly candidatesTried: number;
  readonly paretoRoutes: ReadonlyArray<{ codeId: string; d: number; totalQubits: number; wallTimeUs: number }>;
  readonly tGates: number;
  readonly factories: number;
  readonly meanFactoryCapacityProof:DeepQaoaEstimate["meanFactoryCapacityProof"];
  readonly factoryScenario: string;
  readonly epsilonTotal: number;
  readonly meetsBudget: boolean;
}

function rowOf(L: number, p: number, est: DeepQaoaEstimate, factoryId: string, selection: FtRouteSelection): Row {
  return {
    L,
    p,
    codeId: est.code.id,
    d: est.code.d,
    blocks: est.blocks,
    totalQubits: est.totalPhysicalQubits,
    wallTime: est.wallTimeHuman,
    wallTimeUs: est.wallTimeUs,
    selectionStatus: selection.status,
    candidatesTried: selection.candidatesTried,
    paretoRoutes: selection.pareto.map(route => ({
      codeId: route.code.id, d: route.code.d, totalQubits: route.totalPhysicalQubits, wallTimeUs: route.wallTimeUs,
    })),
    tGates: est.tGatesTotal,
    factories: est.factoriesNeeded,
    meanFactoryCapacityProof:est.meanFactoryCapacityProof,
    factoryScenario: factoryId,
    epsilonTotal: est.epsilonTotal,
    meetsBudget: est.meetsBudget,
  };
}

export function main(): void {
  const sizes = [12, 54, 80, 100];
  const depths = [8, 100, 128, 256];
  const rows: Row[] = [];

  for (const L of sizes) {
    const model = modelFor(L);
    for (const p of depths) {
      for (const scenario of T_FACTORY_SCENARIOS) {
        const assumptions: Partial<FtAssumptions> = { tFactory: scenario.factory };
        const selection = selectFtRoute(model, p, assumptions);
        rows.push(rowOf(L, p, selection.diagnostic, scenario.id, selection));
      }
    }
  }

  // Physical-error sensitivity of the fixed-distance gross code (d=12).
  const model80 = modelFor(80);
  const sensitivity: Array<{ pPhys: number; epsilonTotal: number; meetsBudget: boolean }> = [];
  for (const pPhys of [1e-3, 3e-4, 1e-4]) {
    const est = estimateDeepQaoa({
      model: model80,
      code: grossCode(),
      qaoaDepth: 128,
      assumptions: { pPhys },
    });
    sensitivity.push({ pPhys, epsilonTotal: est.epsilonTotal, meetsBudget: est.meetsBudget });
  }

  // Assumption-constants audit: every estimator constant with provenance, gated.
  const auditResult = validateConstantsAudit(CONSTANTS_AUDIT);
  if (!auditResult.valid) {
    throw new FtQaoaError(
      "CONSTANTS_AUDIT_REJECTED",
      `exp2: constants audit rejected rows — ${auditResult.rejected.map((r) => `[${r.id}] ${r.reason}`).join("; ")}`,
    );
  }
  const auditLines = renderConstantsAudit(CONSTANTS_AUDIT, auditResult);

  // A fully declared 16-rotation prefix (not a gate-level extracted T
  // schedule). Atomic rotation-start demand tests the average-capacity
  // heuristic with finite buffer and no unpriced initial inventory.
  const fixtureEstimate=estimateDeepQaoa({model:modelFor(12),code:grossCode(),qaoaDepth:8});
  const trace=serialRotationFactoryDemand(fixtureEstimate,DEFAULT_FT_ASSUMPTIONS.cycleTimeUs,16);
  const fixtureFactory=DEFAULT_FT_ASSUMPTIONS.tFactory,fixturePeriod=fixtureFactory.nsPerT;
  const bufferPhysicalQubitsPerState=fixtureEstimate.code.n+fixtureEstimate.code.ancilla;
  const base={periodNs:fixturePeriod,bufferCapacity:trace.statesPerRotation,physicalQubitsPerFactory:fixtureFactory.physicalQubits,
    physicalQubitsPerBufferedState:bufferPhysicalQubitsPerState,epsilonPerT:fixtureFactory.epsilonPerT};
  const phases=(count:number)=>Array.from({length:count},(_,i)=>Math.ceil(fixturePeriod*(i+1)/count));
  const declaredSerialBurstFixture=chooseTFactoryProvision({demands:trace.demands,initialInventory:0,
    // Explicit last-demand readiness deadline: 4 us after the unstalled final demand time.
    deadlineNs:trace.demands[trace.demands.length-1]!.nominalTimeNs+4000,targetDistillationError:DEFAULT_FT_ASSUMPTIONS.targetCircuitError,
    candidates:[{...base,id:"mean-capacity",firstReadyNs:phases(fixtureEstimate.factoriesNeeded)},
      {...base,id:"one-extra-staggered",firstReadyNs:phases(fixtureEstimate.factoriesNeeded+1)}]});

  // Synthetic, exactly enumerable abort fixture. Success probability is a
  // stress assumption, not a measured distillation yield or circuit model.
  const stochasticBase={periodNs:fixturePeriod,bufferCapacity:2,physicalQubitsPerFactory:fixtureFactory.physicalQubits,
    physicalQubitsPerBufferedState:bufferPhysicalQubitsPerState,epsilonPerDeliveredT:fixtureFactory.epsilonPerT,
    successNumerator:9,successDenominator:10};
  const declaredStochasticBurstFixture=chooseIndependentFactoryBank({
    candidates:[{...stochasticBase,id:"one-factory",firstReadyNs:[fixturePeriod]},
      {...stochasticBase,id:"two-factories",firstReadyNs:[fixturePeriod,fixturePeriod]}],
    initialInventory:0,demands:[{id:"synthetic-two-state-burst",nominalTimeNs:0,states:2}],
    tickNs:fixturePeriod,deadlineNs:2*fixturePeriod,requiredOnTimeNumerator:95,requiredOnTimeDenominator:100,
    maxDeclaredDistillationError:DEFAULT_FT_ASSUMPTIONS.targetCircuitError});
  // Compare identical final success and full-attempt latency with and
  // without immediate early restart (declared synthetic stage probabilities).
  const stagedBase={firstStartNs:[0],bufferCapacity:1,reservedPhysicalQubitsPerUnit:fixtureFactory.physicalQubits,
    physicalQubitsPerStoredT:bufferPhysicalQubitsPerState,epsilonPerDeliveredT:fixtureFactory.epsilonPerT};
  const declaredRestartFixture=chooseStagedFactoryBank({
    candidates:[{...stagedBase,id:"fixed-duration",stages:[{id:"all",durationNs:3*fixturePeriod,successNumerator:1,successDenominator:4}]},
      {...stagedBase,id:"early-restart",stages:[{id:"check",durationNs:fixturePeriod,successNumerator:1,successDenominator:2},
        {id:"escape",durationNs:2*fixturePeriod,successNumerator:1,successDenominator:2}]}],
    demands:[{id:"synthetic-one-output-burst",nominalTimeNs:0,states:1}],initialInventory:0,tickNs:fixturePeriod,
    deadlineNs:5*fixturePeriod,requiredOnTimeNumerator:2,requiredOnTimeDenominator:5,maxDeclaredDistillationError:DEFAULT_FT_ASSUMPTIONS.targetCircuitError});
  const payload = {
    experiment: "exp2-resources",
    seed: SEED,
    defaults: DEFAULT_FT_ASSUMPTIONS,
    factoryScenarios: T_FACTORY_SCENARIOS,
    rows,
    grossSensitivityP128L80: sensitivity,
    constantsAudit: auditResult,
    declaredSerialBurstFixture:{trace,bufferPhysicalQubitsPerState,provision:declaredSerialBurstFixture},
    declaredStochasticBurstFixture:{source:"synthetic independent 90% yield stress fixture; not hardware data",provision:declaredStochasticBurstFixture},
    declaredRestartFixture:{source:"synthetic two-stage conditional 50% checks; not hardware data",provision:declaredRestartFixture},
  };

  const lines: string[] = [
    "# Experiment 2 — Fault-tolerance resource estimates for deep QAOA",
    "",
    "Heuristic estimator; every constant lives in `FtAssumptions` and is swept here,",
    "nothing is hidden. Regenerate with `npm run exp:resources`.",
    "",
    "## Scenario-specific code selection (smallest-qubit feasible choice: surface d-search vs gross [[144,12,12]])",
    "",
    "Syndrome durations and mean factory capacity use exact upward integer ceilings; neither certifies finite inventory or gate-level T supply.",
    "Each factory scenario re-optimizes all 16 catalog routes. JSON records the feasible qubit-time Pareto front; minimizing qubits alone may increase wall time.",
    "",
    "| L | p | code | d | blocks | total phys qubits | wall time | T gates | factory scenario | factories | eps_total | budget | Pareto routes |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.L} | ${r.p} | ${r.codeId} | ${r.d} | ${r.blocks} | ${fmtInt(r.totalQubits)} | ${r.wallTime} | ${fmtInt(r.tGates)} | ${r.factoryScenario} | ${r.factories} | ${fmt(r.epsilonTotal, 3)} | ${r.selectionStatus === "feasible" ? "OK" : "NO FEASIBLE ROUTE"} | ${r.paretoRoutes.length} |`,
    ),
    "",
    "## Finite serial rotation-start demand fixture (L=12, p=8, first 16 rotations)",
    "",
    "Atomic demand at each rotation start is a declared conservative trace, not a gate-level synthesis schedule. No initial inventory; one entire gross-code block per buffered T state is a declared footprint assumption.",
    "| candidate | factories | physical qubits | total stall (ns) | last demand ready (ns) | deadline and error |",
    "|---|---|---|---|---|---|",
    ...declaredSerialBurstFixture.candidates.map(c=>`| ${c.id} | ${c.factories} | ${c.physicalQubits} | ${c.schedule.totalStallNs} | ${c.schedule.completionTimeNs??"unserved"} | ${c.deadlineFeasible?"OK":"FAIL"} |`),
    "",
    "## Exact finite stochastic factory chance-constraint fixture",
    "",
    "Two-state atomic burst, 2 production periods, independent 90% per-attempt success (synthetic stress assumption). Required on-time probability: 95%; the separate delivered-state error budget is unchanged.",
    "| candidate | physical qubits | exact on-time probability | admission |",
    "|---|---|---|---|",
    ...declaredStochasticBurstFixture.candidates.map(c=>`| ${c.id} | ${c.physicalQubits} | ${c.deadlineLaw.completionProbability.numerator}/${c.deadlineLaw.completionProbability.denominator} | ${c.admitted?"OK":"FAIL"} |`),
    "",
    "The exact finite reference counts failed attempts, inventory truncation and stalls. It does not certify correlated faults, routing, variable-duration cultivation, or hardware yield.",
    "",
    "## Variable-duration stage restart fixture",
    "",
    "Same declared full successful duration and 25% attempt yield; early failed stages restart immediately. One-state burst; deadline five production ticks, required on-time probability 40%.",
    "| candidate | mean time / accepted output (ns) | on-time probability | reserved qubits | admission |",
    "|---|---|---|---|---|",
    ...declaredRestartFixture.candidates.map(c=>`| ${c.id} | ${c.deadlineLaw.singleUnitMeanTimeToAcceptedOutputNs?.numerator}/${c.deadlineLaw.singleUnitMeanTimeToAcceptedOutputNs?.denominator} | ${c.deadlineLaw.completionProbability.numerator}/${c.deadlineLaw.completionProbability.denominator} | ${c.reservedPhysicalQubits} | ${c.admitted?"OK":"FAIL"} |`),
    "",
    "Synthetic independent conditional checks; no experimentally validated cultivation yield, fidelity, or patch reuse.",
    "",
    "## Gross-code (fixed d=12) physical-error sensitivity, L=80, p=128",
    "",
    "| p_phys | eps_total | budget |",
    "|---|---|---|",
    ...sensitivity.map((s) => `| ${s.pPhys.toExponential(0)} | ${fmt(s.epsilonTotal, 3)} | ${s.meetsBudget ? "OK" : "FAIL"} |`),
    "",
    "## Assumption-constants audit (provenance gate)",
    "",
    ...auditLines,
  ];

  writeReport("exp2-resources", payload, lines.join("\n"));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
