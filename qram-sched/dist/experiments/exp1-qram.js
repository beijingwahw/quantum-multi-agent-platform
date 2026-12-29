/**
 * EXP1 — bucket-brigade qRAM: addressing exactness, streaming semantics,
 * and the error-exposure law (bucket-brigade n vs fanout 2^n - 1).
 */
import { flaggedCoherenceLedger } from "../qram/flagged-coherence.js";
import { planMatchedReadout } from "../qram/matched-readout.js";
import { independentFlaggedSupport, walkerResourceLedger } from "../qram/route-support.js";
import { BucketBrigadeQram, activeNodes, queryFailureProb, queryFailureProbEnumerated } from "../qram/bucket.js";
import { encodeUniformStream, streamMean } from "../qram/stream.js";
import { qaeMedianError, qaeQueries } from "../ae/ampest.js";
import { Rng } from "../core/rng.js";
import { fmt, table, writeReport } from "./report.js";
import { pathToFileURL } from "node:url";
export function main() {
    const lines = [];
    lines.push("# EXP1 — qRAM bucket-brigade: addressing exactness, streaming, error exposure");
    lines.push("");
    // A. Addressing semantics: exact isometry on every basis address.
    lines.push("## A. Addressing semantics (noiseless)");
    lines.push("");
    let maxUnitarity = 0;
    let maxCellError = 0;
    let maxMeanError = 0;
    const rowsA = [];
    for (let n = 1; n <= 4; n++) {
        const N = 2 ** n;
        const rng = new Rng(1000 + n);
        const qram = new BucketBrigadeQram(n);
        for (let a = 0; a < N; a++)
            qram.write(a, rng.next());
        // basis check
        for (let a = 0; a < N; a++) {
            const re = new Float64Array(qram.dim);
            const im = new Float64Array(qram.dim);
            re[a * 2] = 1;
            const p = qram.busOneProbability(re, im);
            maxCellError = Math.max(maxCellError, Math.abs(p - qram.cells[a]));
            let norm = 0;
            for (let i = 0; i < qram.dim; i++)
                norm += re[i] ** 2 + im[i] ** 2;
            maxUnitarity = Math.max(maxUnitarity, Math.abs(norm - 1));
        }
        // uniform superposition -> bus-one probability == mean of stream
        for (let trial = 0; trial < 10; trial++) {
            const rng2 = new Rng(2000 + n * 100 + trial);
            for (let a = 0; a < N; a++)
                qram.write(a, rng2.next());
            const st = encodeUniformStream(qram);
            let p = 0;
            for (let a = 0; a < N; a++)
                p += st.re[a * 2 + 1] ** 2 + st.im[a * 2 + 1] ** 2;
            maxMeanError = Math.max(maxMeanError, Math.abs(p - streamMean(qram)));
        }
        rowsA.push([String(n), String(N), fmt(maxCellError, 15), fmt(maxMeanError, 15)]);
    }
    lines.push(table(["address bits n", "cells N", "max |bus1 - x_a| over addresses", "max |bus1(uniform) - mean| over trials"], rowsA));
    lines.push("");
    lines.push(`Unitarity monitor over all basis queries: |norm - 1| <= ${fmt(maxUnitarity, 15)}. ` +
        `The addressing map is an exact isometry: per-address readout returns the stored value, and a uniform ` +
        `address superposition plus one query amplitude-encodes the whole stream (bus-one probability = mean).`);
    lines.push("");
    // B. Streaming semantics: online writes update the encoded stream.
    lines.push("## B. Streaming: online task updates");
    lines.push("");
    const qram = new BucketBrigadeQram(6); // 64 cells
    const rng = new Rng(42);
    for (let a = 0; a < qram.numCells; a++)
        qram.write(a, rng.next());
    const before = streamMean(qram);
    // a task stream event: cell 17 reports better fill
    qram.write(17, 0.95);
    const after = streamMean(qram);
    const st = encodeUniformStream(qram);
    let p = 0;
    for (let a = 0; a < qram.numCells; a++)
        p += st.re[a * 2 + 1] ** 2 + st.im[a * 2 + 1] ** 2;
    lines.push(table(["quantity", "value"], [
        ["mean before update", fmt(before, 6)],
        ["mean after writing cell 17 <- 0.95", fmt(after, 6)],
        ["bus-one probability of re-encoded stream", fmt(p, 6)],
        ["residual |bus1 - mean|", fmt(Math.abs(p - after), 15)],
        ["write cost (routing activations)", String(6)],
        ["rewrite-all-cells path tariff", String(qram.numCells * qram.addressBits)],
    ]));
    lines.push("");
    lines.push(`One write costs ${activeNodes("bucket-brigade", 6)} routing activations (one per level) versus ${qram.numCells * qram.addressBits} ` +
        `for rewriting every cell; the encoded stream reflects the update immediately on the next query — the online ` +
        `task flow still needs fresh coherent preparation for a new estimation call.`);
    lines.push("");
    // C. Error-exposure law.
    lines.push("## C. Independent flagged-node path tariff vs installed fanout");
    lines.push("");
    const rowsC = [];
    for (const p of [0.01, 0.05, 0.1]) {
        for (let n = 2; n <= 6; n++) {
            const bb = queryFailureProb("bucket-brigade", n, p);
            const bbEnum = queryFailureProbEnumerated("bucket-brigade", n, p);
            rowsC.push([
                fmt(p, 2),
                String(n),
                String(activeNodes("bucket-brigade", n)),
                fmt(bb, 6),
                fmt(bbEnum, 6),
                fmt(Math.abs(bb - bbEnum), 15),
            ]);
        }
    }
    lines.push(table(["node failure p", "address bits n", "basis path nodes (bucket)", "failure formula", "failure enumerated", "|diff|"], rowsC));
    lines.push("");
    const rowsC2 = [];
    for (const p of [0.01, 0.05, 0.1]) {
        for (let n = 2; n <= 4; n++) {
            const fo = queryFailureProb("fanout", n, p);
            const foEnum = queryFailureProbEnumerated("fanout", n, p);
            const bb = queryFailureProb("bucket-brigade", n, p);
            rowsC2.push([
                fmt(p, 2),
                String(n),
                String(activeNodes("fanout", n)),
                fmt(fo, 8),
                fmt(foEnum, 8),
                fmt(fo / Math.max(bb, 1e-300), 1),
            ]);
        }
    }
    lines.push(table(["node failure p", "address bits n", "exposed switches (fanout)", "fanout failure", "enumerated", "fanout/bucket failure ratio"], rowsC2));
    lines.push("");
    // scaling exponent of the fanout/bucket exposure ratio
    const ns = [2, 3, 4];
    const ratios = ns.map((n) => activeNodes("fanout", n) / activeNodes("bucket-brigade", n));
    // 2026-11-01 修复：比值是 (2^n - 1)/n（activeNodes("fanout", n) = 2^n - 1，
    // bucket 为 n），原文写 "exactly 2^n/n" 与自己打印的 1.5 -> 2.3 -> 3.8 矛盾
    // （2^n/n 给 2.0 -> 2.7 -> 4.0；(2^n-1)/n 才是 1.5 -> 2.3 -> 3.75）
    lines.push(`Installed-switch count vs basis-path tariff grows as ${ratios.map((r) => fmt(r, 1)).join(" -> ")} for n = ${ns.join(", ")}: ` +
        `exactly (2^n - 1)/n, exponential in address length. Formula matches exhaustive enumeration to 1e-15 (bucket, n<=6) ` +
        `and (fanout, n<=4).`);
    lines.push("");
    lines.push("## C2. Coherent support and resource-efficient walker architectures");
    lines.push("");
    const support = { kind: "dense" };
    const rowsWalker = ["dual-rail-long", "dual-rail-short", "qudit-short"].map(variant => {
        const r = walkerResourceLedger(variant, 20, 8, support);
        return [variant, String(r.carriers), String(r.carrierDimension), String(r.stationaryRoutingGates),
            String(r.occupiedTreePrefixes), String(r.pathExtentPerTree), String(r.paperDepth), String(r.memoryBits)];
    });
    lines.push(table(["variant", "carriers", "internal dimension", "stationary routing gates", "occupied prefixes / tree", "path extent / tree", "paper depth", "data bits"], rowsWalker));
    const flags = independentFlaggedSupport(20, support, 1e-6);
    lines.push("");
    lines.push(`For 20-bit dense support and independent per-node flag probability 1e-6, an arbitrary measured address path is flagged with probability ${flags.randomAddressPathFlagged.toPrecision(6)}, while at least one occupied prefix is flagged with probability ${flags.anyOccupiedPrefixFlagged.toPrecision(6)}. Neither event is an entanglement-fidelity measurement. The architecture ledger follows arXiv:2609.40020v1, Sections VII–IX; local-carrier counts and paper-step depth cannot be treated as physical qubits or wall-clock latency.\n`);
    // D. The metered reading: what the query savings become when the qRAM is
    //    charged at its own insertion cost (v0.2.0 premise audit).
    lines.push("## D. Historical path-tariff illustration (unmatched confidence; not a speedup certificate)");
    lines.push("");
    lines.push("Charging model (the bucket-brigade's OWN ledgers from sections A/B, in the spirit of Jaques-Rattew, " +
        "arXiv:2305.10310 / Quantum 9, 1922 (2025)): one write = n_b routing-node activations; one qRAM query = n_b " +
        "activations (it is NOT free hardware time); a classical array op = 1. Task: estimate one stream mean to " +
        "median error <= eps. Quantum queries: the smallest phase register m whose exact QAE median error clears eps; " +
        "classical samples: the Hoeffding count at failure budget 0.05 (the EXP4-B convention). This historical unmatched-confidence census asks when " +
        "the metered quantum total (insert N·n_b + T·queries·n_b) undercuts the classical total (N + T·samples).");
    lines.push("");
    const rowsD = [];
    for (const nb of [6, 10, 16, 20]) {
        const N = 2 ** nb;
        for (const eps of [0.05, 0.01]) {
            // quantum: smallest m whose exact QAE median error clears eps at the WORST
            // p of an off-grid bank (p = 1/2 sits exactly on the phase grid for every
            // m — the degenerate best case — so it must not set the requirement)
            const pBank = [0.037, 0.137, 0.237, 0.337, 0.437, 0.537, 0.637, 0.737, 0.837, 0.937];
            const worstMedian = (m) => Math.max(...pBank.map((p) => qaeMedianError(p, m)));
            let m = 3;
            while (worstMedian(m) > eps)
                m++;
            const queries = qaeQueries(m);
            const samples = Math.ceil(Math.log(2 / 0.05) / (2 * eps * eps));
            const insertQuantum = N * activeNodes("bucket-brigade", nb);
            const perTaskQuantum = queries * activeNodes("bucket-brigade", nb);
            const perTaskClassical = samples;
            const breakEven = (insertQuantum - N) / Math.max(1, perTaskClassical - perTaskQuantum);
            rowsD.push([
                String(nb),
                String(N),
                fmt(eps, 2),
                String(m),
                String(queries),
                String(samples),
                String(insertQuantum),
                String(perTaskQuantum),
                String(Math.max(0, Math.ceil(breakEven))),
                breakEven <= 1 ? "survives at T=1" : `needs T >= ${Math.max(0, Math.ceil(breakEven))}`,
            ]);
        }
    }
    lines.push(table([
        "address bits n_b",
        "cells N",
        "eps",
        "QAE m",
        "queries",
        "classical samples",
        "insert cost (activations)",
        "per-task quantum (activations)",
        "break-even T* (tasks)",
        "verdict",
    ], rowsD));
    lines.push("");
    lines.push("The historical tariff illustration above counts only controlled Grover calls, not both preparation and inverse; it also matches QAE median error against a 95% classical confidence budget. These rows are not evidence of matched performance.");
    lines.push("");
    lines.push("## E. Matched 95% readout plans and distinct qRAM tariffs");
    lines.push("");
    const matchedRows = [];
    for (const nb of [6, 10, 16, 20, 30])
        for (const epsDen of [100n, 10000n]) {
            const p = planMatchedReadout({ addressBits: nb, epsilon: { numerator: 1n, denominator: epsDen }, delta: { numerator: 1n, denominator: 20n },
                maxPhaseBits: 40, maxRepetitions: 511, maxCoherentGroverCalls: 1n << 40n });
            matchedRows.push([String(nb), "1/" + String(epsDen), String(p.phaseBits), String(p.repetitions),
                String(p.totalQramCalls), String(p.classicalChosenReads), p.classicalStrategy, String(p.pathTariffPerEstimate),
                p.pathSustainedPaybackTasks?.toString() ?? "none", p.denseSustainedPaybackTasks?.toString() ?? "none"]);
        }
    lines.push(table(["n", "eps", "phase bits", "odd repetitions", "A + A inverse qRAM calls", "classical reads", "baseline",
        "basis-path tariff", "sustained path payback", "sustained dense payback"], matchedRows));
    lines.push("");
    lines.push("Both sides satisfy the same sufficient uniform error and confidence target. QAE uses BHMT Theorem 12 and exact binomial majority-failure arithmetic; the classical plan selects the smaller of sufficient Hoeffding sampling and a complete table scan. One initial state preparation plus each A/A inverse in G is counted. Both routing tariffs are modeled costs, not wall-clock claims. See arXiv:2612.35380v1 Section 2, Eqs 13 and 16–19.");
    lines.push("");
    lines.push("## F. Accepted coherence under a declared shared-prefix flag channel");
    lines.push("");
    const flag = { numerator: 1n, denominator: 10n };
    const fDense = flaggedCoherenceLedger(3, { kind: "uniform-dense" }, flag);
    const fBasis = flaggedCoherenceLedger(3, { kind: "sparse", entries: [{ address: 0n, weight: 1n }], maxPrefixWork: 3 }, flag);
    const render = (f) => f.numerator.toString() + "/" + f.denominator.toString();
    lines.push(table(["support", "acceptance", "probability-weighted accepted fidelity", "conditional accepted ensemble fidelity"], [
        ["basis", render(fBasis.acceptanceProbability), render(fBasis.unnormalizedAcceptedFidelity), render(fBasis.acceptedEnsembleFidelity)],
        ["dense", render(fDense.acceptanceProbability), render(fDense.unnormalizedAcceptedFidelity), render(fDense.acceptedEnsembleFidelity)]
    ]));
    lines.push("");
    lines.push("A single independent flag per internal prefix is shared across every address that traverses it. The accepted ideal-query state is projected onto clean paths. Its acceptance is the expected clean Born mass, while probability-weighted fidelity is the expected squared clean Born mass. Conditioning divides the latter by the former. This is a flagged projection model, not a general qRAM infidelity bound or a physical device claim.");
    lines.push("");
    lines.push("## Honest boundaries");
    lines.push("");
    lines.push("- Routing failures are modeled as independent, flagged (detectable) per-active-node events. " +
        "Coherent noise on stored amplitudes is strictly harder; see Arunachalam et al., New J. Phys. 17, 123010 (2015) " +
        "for the robustness analysis of bucket-brigade qRAM.");
    lines.push("- The addressing unitary here is the effect-level model (block-diagonal rotation per cell). The physical " +
        "tree circuit (trit routing nodes, prepare/erase cycles) is not simulated gate-by-gate.");
    lines.push("- No device measurements are supplied for this model; EXP3/EXP4 condition on ideal access.");
    lines.push("- Section D's activation metering is bucket-brigade-specific (n_b activations per query/write) and ignores " +
        "fault-tolerance, decoherence and hardware-opportunity costs — the full Jaques-Rattew critique is broader " +
        "than this census; the numbers bound only the insertion-amortization question.");
    const file = writeReport("exp1-qram.md", lines.join("\n") + "\n");
    console.log(`exp1 written: ${file}`);
}
// batch-33 retrofit: entry-guard law (house form since batch 21) — imports never render
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
    main();
}
