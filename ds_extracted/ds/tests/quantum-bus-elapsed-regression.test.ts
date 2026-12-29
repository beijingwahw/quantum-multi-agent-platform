import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { QuantumBus } from '../src/communication/quantum-bus.js';

test('bus uptime is determined by elapsed time rather than wall-clock adjustments', async (t) => {
  let elapsed = 2000;
  let wall = Date.now();
  t.mock.method(performance, 'now', () => elapsed);
  t.mock.method(Date, 'now', () => wall);
  const bus = new QuantumBus({ communication: { port: 0 } });
  await bus.start();
  try {
    elapsed += 1250;
    wall += 1_000_000;
    assert.equal(bus.getMetrics().uptime, 1.25);
    wall -= 2_000_000;
    assert.equal(bus.getMetrics().uptime, 1.25);
  } finally {
    bus.shutdown();
  }
  assert.equal(bus.getMetrics().uptime, 0);
});

test(
  'heartbeat timeout follows private elapsed liveness rather than display timestamp',
  { timeout: 2000 },
  async (t) => {
    let elapsed = 0;
    t.mock.method(performance, 'now', () => elapsed);
    const bus = new QuantumBus({
      communication: { port: 0, heartbeatIntervalMs: 20, heartbeatTimeoutMs: 100 },
    });
    await bus.start();
    const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`, { autoPong: false });
    try {
      await once(ws, 'open');
      const connection = bus.getActiveConnections()[0]!;
      assert.equal(bus.getConnectionCount(), 1);
      connection.lastPing.setTime(Date.now() + 1_000_000);
      const ping = once(ws, 'ping');
      elapsed = 100;
      await ping;
      const close = once(ws, 'close');
      elapsed = 101;
      await close;
      assert.equal(bus.getConnectionCount(), 0);
    } finally {
      ws.terminate();
      bus.shutdown();
    }
  },
);

test(
  'elapsed rate-window expiry admits ordinary traffic even when wall time is frozen',
  { timeout: 3000 },
  async (t) => {
    let elapsed = 0;
    const wall = Date.now();
    t.mock.method(performance, 'now', () => elapsed);
    t.mock.method(Date, 'now', () => wall);
    const bus = new QuantumBus({ communication: { port: 0 } });
    await bus.start();
    const ws = new WebSocket(`ws://127.0.0.1:${bus.getPort()!}/quantum-bus`);
    try {
      await once(ws, 'open');
      const frame = JSON.stringify({
        id: 'fixture',
        type: 'heartbeat',
        sourceAgentId: 'fixture-client',
        targetAgentId: 'fixture-offline',
        content: {},
        timestamp: new Date().toISOString(),
        priority: 'medium',
        quantumState: { id: 'q', amplitude: 1, phase: 0, collapsed: true },
      });
      const batch = async () => {
        let received = 0;
        let markComplete!: () => void;
        let markClosed!: () => void;
        const complete = new Promise<void>((resolve, reject) => {
          markComplete = resolve;
          markClosed = () => reject(new Error('ordinary fixture connection closed'));
        });
        ws.once('close', markClosed);
        const onQueued = () => {
          if (++received === 600) markComplete();
        };
        bus.on('message_queued', onQueued);
        try {
          for (let i = 0; i < 600; i++) ws.send(frame);
          await complete;
        } finally {
          bus.off('message_queued', onQueued);
          ws.off('close', markClosed);
        }
      };
      await batch();
      elapsed = 1000;
      await batch();
      assert.equal(bus.getMetrics().security.rateLimitDisconnects, 0);
      assert.equal(bus.getMessageQueueSize(), 1000);
    } finally {
      ws.terminate();
      bus.shutdown();
    }
  },
);
