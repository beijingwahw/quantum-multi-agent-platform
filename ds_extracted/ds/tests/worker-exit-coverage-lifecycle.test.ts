import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('actual parallel worker close paths finish before a short-lived process exits, including native coverage writes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'quantum-worker-exit-'));
  try {
    const script = `
    import {Worker} from 'node:worker_threads';
    import {writeSync} from 'node:fs';
    import {buildSubspaceModel} from ${JSON.stringify(new URL('../src/core/subspace-optimizer.ts', import.meta.url).href)};
    import {parallelAnnealEvolve} from ${JSON.stringify(new URL('../src/core/subspace-parallel.ts', import.meta.url).href)};
    let started=0,exited=0,unrefs=0;
    const seen=new WeakSet(),post=Worker.prototype.postMessage,unref=Worker.prototype.unref;
    Worker.prototype.postMessage=function(...args){
      if(!seen.has(this)){seen.add(this);started++;this.once('exit',()=>exited++);}
      return post.apply(this,args);
    };
    Worker.prototype.unref=function(){unrefs++;return unref.call(this);};
    process.on('exit',()=>writeSync(1,'WORKER_EXIT_RESULT '+JSON.stringify({started,exited,unrefs})+'\\n'));
    const problem={taskIds:Array.from({length:7},(_,i)=>'t'+i),agentIds:Array.from({length:10},(_,i)=>'a'+i),
      weights:Array.from({length:7},(_,i)=>Array.from({length:10},(_,j)=>i+j)),
      ineligible:Array.from({length:7},()=>Array(10).fill(false)),couplings:new Map(),penaltyOneHot:0,penaltyCapacity:0};
    const model=buildSubspaceModel(problem);
    if(!model)throw new Error('fixture subspace unavailable');
    if(!parallelAnnealEvolve(model,model.energies,1,1))throw new Error('fixture actual parallel evolution unavailable');
  `;
    const entry = join(dir, 'worker-exit-fixture.mjs');
    await writeFile(entry, script);
    const run = spawnSync(process.execPath, ['--import', 'tsx', entry], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_V8_COVERAGE: dir,
        QUANTUM_PARALLEL_DEBUG: '1',
        QUANTUM_LOG_LEVEL: 'debug',
      },
      encoding: 'utf8',
      timeout: 60000,
    });
    assert.equal(run.status, 0, run.stderr);
    const line = run.stdout.split(/\r?\n/).find((x) => x.startsWith('WORKER_EXIT_RESULT '));
    assert.ok(line, 'missing worker exit witness');
    const result = JSON.parse(line.slice('WORKER_EXIT_RESULT '.length)) as {
      started: number;
      exited: number;
      unrefs: number;
    };
    assert.ok(result.started > 0, 'must execute actual workers');
    assert.equal(result.exited, result.started);
    assert.equal(result.unrefs, 0);
    const files = (await readdir(dir)).filter((x) => /^coverage-.*\.json$/.test(x));
    assert.ok(files.length > 0);
    for (const name of files) {
      const report = JSON.parse(await readFile(join(dir, name), 'utf8')) as { result?: unknown[] };
      assert.ok(Array.isArray(report.result), name);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
