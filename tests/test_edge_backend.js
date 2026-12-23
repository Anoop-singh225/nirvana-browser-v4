import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import worker, { computeInstantWidget } from '../edge-backend/src/worker.js';

// Ensure Node crypto matches Web Crypto global if needed
if (!globalThis.crypto) {
  globalThis.crypto = crypto.webcrypto;
}

function createMockKv() {
  const store = new Map();
  return {
    async get(key, type) {
      if (!store.has(key)) return null;
      const val = store.get(key);
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
    _store: store,
  };
}

function createMockCtx() {
  const promises = [];
  return {
    waitUntil(p) {
      promises.push(p);
    },
    async flush() {
      await Promise.all(promises);
    },
  };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log('[PASS] ' + name);
}

await test('computeInstantWidget evaluates math, units, and rejects code injection', () => {
  assert.equal(computeInstantWidget('25*48')?.value, '1200');
  assert.equal(computeInstantWidget('(10 + 5) * 4')?.value, '60');
  assert.equal(computeInstantWidget('100 km to miles')?.value, '62.1371 miles');
  assert.equal(computeInstantWidget('100 c to f')?.value, '212 °F');
  assert.equal(computeInstantWidget('process.exit(1)'), null);
  assert.equal(computeInstantWidget('1/0'), null);
  assert.equal(computeInstantWidget('42'), null);
});

await test('GET / returns ok index and endpoint directory', async () => {
  const env = { NIRVANA_KV: createMockKv(), DAILY_AI_LIMIT: '25', DAILY_SEARCH_LIMIT: '80', SERVICE_VERSION: '4.0.2' };
  const ctx = createMockCtx();
  const res = await worker.fetch(new Request('https://nirvana-edge-api.test/'), env, ctx);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.endpoints.health, '/health');
  assert.equal(body.endpoints.search, '/api/search?q=pytorch');
  assert.equal(body.endpoints.aiStream, 'POST /api/aji/text_stream');
});

await test('GET /health returns ok, kvBound, and limits', async () => {
  const env = { NIRVANA_KV: createMockKv(), DAILY_AI_LIMIT: '25', DAILY_SEARCH_LIMIT: '80', SERVICE_VERSION: '4.0.2' };
  const ctx = createMockCtx();
  const res = await worker.fetch(new Request('https://nirvana-edge-api.test/health'), env, ctx);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.kvBound, true);
  assert.equal(body.limits.dailyAi, 25);
  assert.equal(body.limits.dailySearch, 80);
});

await test('OPTIONS preflight returns CORS headers', async () => {
  const res = await worker.fetch(new Request('https://nirvana-edge-api.test/api/search', { method: 'OPTIONS' }), {}, createMockCtx());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.ok(res.headers.get('Access-Control-Allow-Headers').includes('X-Nirvana-Device'));
});

await test('GET /api/search instant calc returns without consuming quota', async () => {
  const env = { NIRVANA_KV: createMockKv(), DAILY_SEARCH_LIMIT: '1' };
  const ctx = createMockCtx();
  const res = await worker.fetch(new Request('https://nirvana-edge-api.test/api/search?q=25*48'), env, ctx);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Nirvana-Cache'), 'INSTANT');
  const body = await res.json();
  assert.equal(body.instant_widget.value, '1200');
});

await test('Per-device daily rate limit enforces 429 on AI quota exceeded', async () => {
  const kv = createMockKv();
  const env = { NIRVANA_KV: kv, DAILY_AI_LIMIT: '2' };

  for (let i = 0; i < 2; i++) {
    const ctx = createMockCtx();
    const res = await worker.fetch(
      new Request('https://nirvana-edge-api.test/api/aji/text_stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Nirvana-Device': 'device-test-1234' },
        body: JSON.stringify({ mode: 'chat', prompt: 'Hello' }),
      }),
      env,
      ctx
    );
    assert.equal(res.status, 200);
    const sse = await res.text();
    assert.ok(sse.includes('"done":true'));
    await ctx.flush();
  }

  const ctx3 = createMockCtx();
  const res3 = await worker.fetch(
    new Request('https://nirvana-edge-api.test/api/aji/text_stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Nirvana-Device': 'device-test-1234' },
      body: JSON.stringify({ mode: 'chat', prompt: 'Third call' }),
    }),
    env,
    ctx3
  );
  assert.equal(res3.status, 429);
  assert.equal(res3.headers.get('X-Nirvana-Quota-Remaining'), '0');
});

await test('POST /api/aji/text_stream serves cached URL TL;DR with X-Nirvana-Cache: HIT', async () => {
  const kv = createMockKv();
  const url = 'https://arxiv.org/abs/2401.00001';
  const digest = await crypto.webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  await kv.put('tldr:' + hex, '- **Cached:** Summary served straight from edge KV!');

  const env = { NIRVANA_KV: kv, DAILY_AI_LIMIT: '1' };
  const ctx = createMockCtx();
  const res = await worker.fetch(
    new Request('https://nirvana-edge-api.test/api/aji/text_stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Nirvana-Device': 'device-cache-9999' },
      body: JSON.stringify({ mode: 'tldr', context_url: url, context_text: 'Sample paper text' }),
    }),
    env,
    ctx
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('X-Nirvana-Cache'), 'HIT');
  const text = await res.text();
  assert.ok(text.includes('Cached:'));
  await ctx.flush();
});

console.log('\n=== ALL ' + passed + '/' + passed + ' EDGE BACKEND TESTS PASSED ===');
