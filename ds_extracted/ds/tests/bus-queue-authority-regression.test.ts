import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { QuantumBus, type WebSocketConnection } from '../src/communication/quantum-bus.js';

function fixture() {
  const bus = new QuantumBus({
    communication: {
      port: 0,
      maxQueuedMessages: 3,
      slowConsumerDegradation: {
        tiers: [{ thresholdBytes: 1000, recoverBytes: 400, action: 'quarantine' }],
      },
    },
  });
  const sent: number[] = [];
  const ws = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 1500,
    send: (s: string) => {
      sent.push((JSON.parse(s) as { content: { seq: number } }).content.seq);
    },
    close: () => {},
  };
  const connection: WebSocketConnection = {
    id: 'fixture-connection',
    agentId: 'fixture',
    ws: ws as unknown as WebSocket,
    lastPing: new Date(),
    subscriptions: [],
  };
  const internal = bus as unknown as {
    connections: Map<string, WebSocketConnection>;
    connectionsByAgent: Map<string, WebSocketConnection[]>;
  };
  internal.connections.set(connection.id, connection);
  internal.connectionsByAgent.set(connection.agentId, [connection]);
  const add = (seq: number) => bus.createMessage('source', 'request', { seq }, 'fixture');
  return { bus, ws, connection, sent, add };
}
test('explicit offline flush crossing a recovery tier does not deliver the same entries twice', () => {
  const { bus, ws, sent, add } = fixture();
  add(1);
  add(2);
  assert.equal(bus.getMessageQueueSize(), 2);
  ws.bufferedAmount = 0;
  assert.equal(bus.processQueuedMessages('fixture'), 2);
  assert.deepEqual(sent, [1, 2]);
  assert.equal(bus.getMessageQueueSize(), 0);
});
test('reentrant same-agent arrivals remain queued after the captured flush and preserve order', () => {
  const { bus, ws, sent, add } = fixture();
  add(1);
  add(2);
  ws.bufferedAmount = 0;
  bus.on('slow_consumer_tier_changed', () => {
    add(3);
    add(4);
  });
  assert.equal(bus.processQueuedMessages('fixture'), 2);
  assert.deepEqual(sent, [1, 2]);
  assert.equal(bus.getMessageQueueSize(), 2);
  assert.equal(bus.processQueuedMessages('fixture'), 2);
  assert.deepEqual(sent, [1, 2, 3, 4]);
});
test('snapshot of connection metadata cannot rewrite the routing table', () => {
  const { bus, connection } = fixture();
  const copy = bus.getActiveConnections()[0]!;
  copy.id = 'other';
  copy.agentId = 'other';
  copy.subscriptions.push('custom');
  copy.lastPing.setTime(0);
  assert.equal(connection.id, 'fixture-connection');
  assert.equal(connection.agentId, 'fixture');
  assert.equal(connection.subscriptions.length, 0);
  assert.ok(connection.lastPing.getTime() > 0);
  assert.deepEqual(bus.getAgentsOnline(), ['fixture']);
});

test('reentrant arrivals are bounded and diagnostic listener errors do not interrupt committed delivery', () => {
  const { bus, ws, sent, add } = fixture();
  add(1);
  add(2);
  ws.bufferedAmount = 0;
  let seen: number | undefined;
  bus.on('slow_consumer_tier_changed', (event: { to: number }) => {
    for (let i = 3; i <= 7; i++) add(i);
    event.to = 99;
    throw new Error('observer');
  });
  bus.on('slow_consumer_tier_changed', (event: { to: number }) => {
    seen = event.to;
  });
  assert.equal(bus.processQueuedMessages('fixture'), 2);
  assert.equal(seen, 0);
  assert.deepEqual(sent, [1, 2]);
  assert.equal(bus.getMessageQueueSize(), 3);
  assert.equal(bus.getMetrics().droppedMessages, 2);
  assert.equal(bus.processQueuedMessages('fixture'), 3);
  assert.deepEqual(sent, [1, 2, 5, 6, 7]);
});
