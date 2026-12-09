import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createNodeServer } from '../src/api/node.ts';
import { matchesEntityTag, conditionalResponse, handle } from '../src/api/handler.ts';
import { Registry } from '../src/index.ts';
import { createWorker } from '../src/api/worker.ts';
import type { Component } from '../src/core/types.ts';
test('real Node HTTP adapter preserves conditional headers, HEAD, and unsupported methods', async () => {
  const server = createNodeServer({ allowPixelRender: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const first = await fetch(`${origin}/api/typing?motion=false`);
    assert.equal(first.status, 200);
    const etag = first.headers.get('etag');
    assert.ok(etag);
    await first.text();
    const next = await fetch(`${origin}/api/typing?motion=false`, {
      headers: { 'if-none-match': `W/${etag}` },
    });
    assert.equal(next.status, 304);
    assert.equal(await next.text(), '');
    const head = await fetch(`${origin}/api/typing?motion=false`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('etag'), etag);
    assert.equal(await head.text(), '');
    const post = await fetch(`${origin}/api/typing`, { method: 'POST', body: 'ignored' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.get('allow'), 'GET, HEAD');
    await post.text();
    const missing = await fetch(`${origin}/api/no-such-component`, { method: 'HEAD' });
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), '');
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve())));
  }
});
test('conditional entity tags preserve commas, weak matching, and method semantics', async () => {
  assert.equal(matchesEntityTag('"other", W/"a,b"', '"a,b"'), true);
  assert.equal(matchesEntityTag('W/"a,b"', '"a"'), false);
  assert.equal(matchesEntityTag('garbage "a"', '"a"'), false);
  assert.equal(matchesEntityTag('*', null), true);
  const post = conditionalResponse(
    new Request('https://test', { method: 'POST', headers: { 'if-none-match': '*' } }),
    new Response('body'),
  );
  assert.equal(post.status, 200);
  const get = conditionalResponse(
    new Request('https://test', { headers: { 'if-none-match': '*' } }),
    new Response('body', { headers: { 'content-length': '4' } }),
  );
  assert.equal(get.status, 304);
  assert.equal(get.headers.has('content-length'), false);
});
test('pre-rendered assets obey component cache policy and no-store assets never enter the Worker cache', async () => {
  const component: Component = {
    id: 'static-policy',
    title: 'Static policy',
    formats: ['svg'],
    requiresProfile: false,
    execution: 'pre-rendered',
    cacheMaxAgeSeconds: 0,
    render: () => ({ contentType: 'image/svg+xml', body: '<svg></svg>' }),
  };
  const registry = new Registry().register(component);
  const assets = {
    fetch: async () =>
      new Response('<svg></svg>', { headers: { 'content-type': 'image/svg+xml', etag: '"static"' } }),
  };
  const request = new Request('https://test/api/static-policy');
  const response = await handle(request, { registry, assets });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  let cacheCalls = 0;
  const worker = createWorker({
    registry,
    getCache: () => {
      cacheCalls++;
      return undefined;
    },
  });
  const result = await worker.fetch(request, { ASSETS: assets }, { waitUntil() {} });
  assert.equal(result.status, 200);
  assert.equal(cacheCalls, 0);
  assert.equal(result.headers.get('cache-control'), 'no-store');
});
