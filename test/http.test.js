import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.js';

async function openApi(context) {
  const server = createApp().listen(0, '127.0.0.1');
  context.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  return {
    request: (path, options) => fetch(base + path, options),
    post: (path, body) => fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  };
}

test('adding and removing participants through HTTP returns the complete queue', async (context) => {
  const { request, post } = await openApi(context);
  const empty = await request('/api/queue');
  assert.equal(empty.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await empty.json(), { service: 'kebuzmicdrop', current: null, waiting: [] });

  const first = await post('/api/queue', { name: ' Маша ' });
  assert.equal(first.status, 201);
  const [masha] = (await first.json()).waiting;
  assert.equal(masha.name, 'Маша');
  const [, sasha] = (await (await post('/api/queue', { name: 'Саша' })).json()).waiting;
  const removed = await request(`/api/queue/${sasha.id}`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.deepEqual((await removed.json()).waiting, [masha]);
  const missing = await request(`/api/queue/${sasha.id}`, { method: 'DELETE' });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).code, 'participant_not_waiting');
});

test('two simultaneous transitions with the same current ID only advance once', async (context) => {
  const { request, post } = await openApi(context);
  await post('/api/queue', { name: 'Маша' });
  await post('/api/queue', { name: 'Саша' });
  await post('/api/queue', { name: 'Женя' });
  const { current } = await (await post('/api/next', { expectedCurrentId: null })).json();

  const results = await Promise.all([
    post('/api/next', { expectedCurrentId: current.id }),
    post('/api/next', { expectedCurrentId: current.id }),
  ]);
  assert.deepEqual(results.map((response) => response.status).sort(), [200, 409]);
  const conflict = await results.find((response) => response.status === 409).json();
  const state = await (await request('/api/queue')).json();
  assert.equal(conflict.code, 'stale_queue');
  assert.deepEqual(conflict.state, state);
  assert.equal(state.current.name, 'Саша');
  assert.deepEqual(state.waiting.map(({ name }) => name), ['Женя']);
});

test('bad bodies, media types, oversized requests and IDs return actionable errors', async (context) => {
  const { request, post } = await openApi(context);
  const malformed = await request('/api/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"name":',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).code, 'invalid_json');
  const emptyJson = await request('/api/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
  assert.equal(emptyJson.status, 400);
  assert.equal((await emptyJson.json()).code, 'invalid_body');
  assert.equal((await request('/api/queue', { method: 'POST', body: 'name' })).status, 415);
  assert.equal((await post('/api/queue', { name: 'М'.repeat(5000) })).status, 413);
  assert.equal((await post('/api/queue', { name: 18 })).status, 400);
  assert.equal((await post('/api/queue', { name: ' ', admin: true })).status, 400);
  assert.equal((await post('/api/next', {})).status, 400);
  assert.equal((await post('/api/next', { expectedCurrentId: 'invalid' })).status, 400);
  assert.equal((await request('/api/queue/bad-id', { method: 'DELETE' })).status, 400);
  assert.equal((await request('/api/other')).status, 404);
  assert.deepEqual((await (await request('/api/queue')).json()).waiting, []);
});

test('the Pages and local origins can preflight, while unrelated websites cannot mutate the queue', async (context) => {
  const { request } = await openApi(context);
  for (const origin of ['https://kebuzya.github.io', 'http://localhost:5173', 'http://[::1]:5173']) {
    const preflight = await request('/api/queue', {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
    assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  }

  const rejected = await request('/api/queue', {
    method: 'POST',
    headers: { Origin: 'https://other.invalid', 'Content-Type': 'application/json' },
    body: '{"name":"Саша"}',
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
  assert.deepEqual((await (await request('/api/queue')).json()).waiting, []);
});
