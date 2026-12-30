/** Isolated real-worker lifecycle and fallback correctness checks. */
import { strict as assert } from 'node:assert';
import { test, describe } from 'node:test';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';
import { buildSubspaceModel, annealSolveSubspace } from '../src/core/subspace-optimizer.js';
import { parallelAnnealEvolve, parallelAnnealEvolveAsync } from '../src/core/subspace-parallel.js';
import { largeModelEnergies, makeProblem, STEPS } from './helpers/subspace-parallel-fixtures.js';

describe('subspace-parallel（多线程确定性并行）', () => {
  test('sync and async reject a completed worker barrier after the total deadline, without another dispatch', async (t) => {
    const { model, energies } = largeModelEnergies();
    assert.ok(model);
    // The main-thread hook waits for the actual first barrier completion
    // before advancing the injected monotonic clock. A late, already-done
    // result must still not be admitted or trigger another mixer/cost ticket.
    const notify = Atomics.notify;
    let offset = 0,
      tickets = 0;
    const wallNow = Date.now;
    // Also advance the legacy elapsed clock so the negative control exercises
    // its own budget logic, not just the new clock-injection seam.
    t.mock.method(Date, 'now', () => wallNow() + offset);
    t.mock.method(Atomics, 'notify', ((
      array: Int32Array | BigInt64Array,
      index: number,
      count?: number,
    ) => {
      const result =
        array instanceof Int32Array ? notify(array, index, count) : notify(array, index, count);
      if (array instanceof Int32Array && index === 2 && [1, 2].includes(Atomics.load(array, 0))) {
        tickets++;
        if (tickets === 1) {
          const expected = Atomics.load(array, 5),
            end = performance.now() + 10_000;
          for (;;) {
            const done = Atomics.load(array, 3);
            if (done >= expected) break;
            if (performance.now() >= end) throw new Error('fixture worker did not finish');
            Atomics.wait(array, 3, done, 20);
          }
          offset = 60_001;
        }
      }
      return result;
    }) as typeof Atomics.notify);
    const clock = () => performance.now() + offset;
    const syncRejected = parallelAnnealEvolve(model, energies, 1, 1, clock) === null;
    const syncTickets = tickets;
    offset = 0;
    tickets = 0;
    const asyncRejected = (await parallelAnnealEvolveAsync(model, energies, 1, 1, clock)) === null;
    assert.deepEqual(
      { syncRejected, syncTickets, asyncRejected, asyncTickets: tickets },
      { syncRejected: true, syncTickets: 1, asyncRejected: true, asyncTickets: 1 },
    );
  });

  test('caller cancellation after a completed worker barrier revokes the trajectory without another ticket', async (t) => {
    const { model, energies } = largeModelEnergies();
    assert.ok(model);
    const controller = new AbortController();
    const notify = Atomics.notify,
      terminate = Worker.prototype.terminate;
    let tickets = 0;
    const terminated: Array<Promise<number>> = [];
    t.mock.method(Worker.prototype, 'terminate', function (this: Worker) {
      const result = terminate.call(this);
      terminated.push(result);
      return result;
    });
    // Observe an actual completed first ticket, so cancellation is deterministic
    // and the regression cannot pass merely because worker startup failed.
    t.mock.method(Atomics, 'notify', ((
      array: Int32Array | BigInt64Array,
      index: number,
      count?: number,
    ) => {
      const result =
        array instanceof Int32Array ? notify(array, index, count) : notify(array, index, count);
      if (array instanceof Int32Array && index === 2 && [1, 2].includes(Atomics.load(array, 0))) {
        tickets++;
        if (tickets === 1) {
          const expected = Atomics.load(array, 5),
            end = performance.now() + 10000;
          for (;;) {
            const done = Atomics.load(array, 3);
            if (done >= expected) break;
            if (performance.now() >= end) throw new Error('fixture worker did not finish');
            Atomics.wait(array, 3, done, 20);
          }
          controller.abort();
        }
      }
      return result;
    }) as typeof Atomics.notify);
    await assert.rejects(
      parallelAnnealEvolveAsync(model, energies, 1, 1, () => performance.now(), controller.signal),
      { name: 'AbortError' },
    );
    assert.equal(tickets, 1);
    assert.ok(terminated.length > 0);
    await Promise.allSettled(terminated);
  });

  test('partial Worker startup failure is cancelled and returns a serial-fallback signal', async (t) => {
    const { model, energies } = largeModelEnergies();
    assert.ok(model);
    const terminate = Worker.prototype.terminate;
    const terminated: Array<Promise<number>> = [];
    const created: Worker[] = [];
    // The test itself must clean up the deliberately broken negative control.
    t.after(async () => {
      await Promise.allSettled(created.map((w) => terminate.call(w)));
    });
    t.mock.method(Worker.prototype, 'terminate', function (this: Worker) {
      const pending = terminate.call(this);
      terminated.push(pending);
      return pending;
    });
    t.mock.method(Worker.prototype, 'postMessage', function (this: Worker) {
      created.push(this);
      throw new Error('fixture startup transport failure');
    });
    assert.equal(parallelAnnealEvolve(model, energies, 1, 1), null);
    assert.ok(terminated.length > 0, 'the already-created worker must be terminated');
    await Promise.allSettled(terminated);
    const before = terminated.length;
    assert.equal(await parallelAnnealEvolveAsync(model, energies, 1, 1), null);
    assert.ok(terminated.length > before);
    await Promise.allSettled(terminated);
  });

  test('大维度端到端退火命中最优（并行路径参与 annealSolveSubspace）', () => {
    const model = buildSubspaceModel(makeProblem(6, 9, 11, true));
    assert.ok(model);
    const solution = annealSolveSubspace(model, { anneal: { tau: 20, steps: 150 } });
    assert.ok(solution.optimalityRatio > 0.999, `应命中最优，ratio=${solution.optimalityRatio}`);
  });

  test('禁用开关回退串行（QUANTUM_DISABLE_PARALLEL=1 时返回 null）', () => {
    const { model, energies } = largeModelEnergies();
    const prev = process.env.QUANTUM_DISABLE_PARALLEL;
    process.env.QUANTUM_DISABLE_PARALLEL = '1';
    try {
      const disabled = parallelAnnealEvolve(model!, energies, 20, STEPS);
      assert.equal(disabled, null, '禁用后应返回 null（调用方回退串行）');
    } finally {
      if (prev === undefined) delete process.env.QUANTUM_DISABLE_PARALLEL;
      else process.env.QUANTUM_DISABLE_PARALLEL = prev;
    }
  });

  test('小维度不启用并行（低于阈值时返回 null，串行更快）', () => {
    const model = buildSubspaceModel(makeProblem(5, 7, 3, false));
    assert.ok(model);
    assert.ok(model.dimension < 1 << 19, '测试前提：该实例低于并行阈值');
    let emin = Infinity;
    let emax = -Infinity;
    for (const e of model.energies) {
      if (e < emin) emin = e;
      if (e > emax) emax = e;
    }
    const span = emax - emin;
    const energies = new Float64Array(model.energies.length);
    for (let k = 0; k < energies.length; k++) {
      energies[k] = ((model.energies[k]! - emin) / span) * 2 * 10;
    }
    assert.equal(parallelAnnealEvolve(model, energies, 20, 30), null);
  });

  test('简并谱（全等权重）退火不产生 NaN 且产出合法分配', () => {
    const m = 4;
    const n = 6;
    const problem = makeProblem(m, n, 5, false);
    // 全等权重 → 能量谱 span=0 → 归一化全零 → 相位恒等
    for (const row of problem.weights) row.fill(0.5);
    const model = buildSubspaceModel(problem);
    assert.ok(model);
    const solution = annealSolveSubspace(model, { seed: 5 });
    assert.ok(Number.isFinite(solution.welfare), '简并谱退火仍应产出有限福利');
    assert.ok(
      solution.optimalityRatio > 1 - 1e-9,
      `简并谱所有分配等价，ratio 应为 1，实际 ${solution.optimalityRatio}`,
    );
  });
});
