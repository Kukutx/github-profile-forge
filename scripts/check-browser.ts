import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createNodeServer } from '../src/api/node.ts';
import { registry } from '../src/index.ts';
import { planAssets } from '../src/core/assets.ts';
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const dir = await mkdtemp(join(tmpdir(), 'pf-chrome-'));
const variants = new Map(planAssets(registry).map((v) => [v.path, v.options.format]));
const server = createNodeServer({
  assets: {
    async fetch(req) {
      const path = new URL(req.url).pathname,
        format = variants.get(path);
      if (!format) return new Response('Missing asset', { status: 404 });
      const body = await readFile(join('public', 'generated', basename(path)));
      return new Response(body, {
        headers: { 'content-type': format === 'svg' ? 'image/svg+xml' : `image/${format}` },
      });
    },
  },
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const chrome = spawn(
  process.env.CHROME_BIN ?? 'google-chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);
let chromeError: Error | undefined;
chrome.on('error', (e) => {
  chromeError = e;
});
let socket: WebSocket | undefined;
try {
  let port = '';
  for (let i = 0; i < 100 && !port; i++) {
    if (chromeError) throw chromeError;
    try {
      port = (await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0].trim();
    } catch {
      await delay(100);
    }
  }
  assert.ok(port, 'Chrome DevTools port is unavailable');
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const page = pages.find((p) => p.type === 'page');
  assert.ok(page);
  socket = new WebSocket(page.webSocketDebuggerUrl);
  const ws = socket;
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', () => reject(Error('DevTools socket failed')), { once: true });
  });
  let id = 0;
  function command<T>(method: string, params: object = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      const requestId = ++id;
      const timer = setTimeout(() => {
        ws.removeEventListener('message', receive);
        reject(Error(`DevTools timeout: ${method}`));
      }, 15000);
      function receive(event: MessageEvent) {
        const msg = JSON.parse(String(event.data)) as { id?: number; result?: T; error?: unknown };
        if (msg.id !== requestId) return;
        clearTimeout(timer);
        ws.removeEventListener('message', receive);
        if (msg.error) reject(Error(JSON.stringify(msg.error)));
        else resolve(msg.result as T);
      }
      ws.addEventListener('message', receive);
      ws.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function evaluate<T>(expression: string): Promise<T> {
    const out = await command<{ result: { value: T }; exceptionDetails?: unknown }>('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (out.exceptionDetails) throw Error(JSON.stringify(out.exceptionDetails));
    return out.result.value;
  }
  await command('Page.enable');
  await command('Page.navigate', { url: origin });
  let ready = false;
  for (let i = 0; i < 100 && !ready; i++) {
    ready = await evaluate<boolean>(
      'document.readyState==="complete" && !!document.querySelector("article[data-component=typing] code")?.textContent',
    ).catch(() => false);
    if (!ready) await delay(100);
  }
  assert.ok(ready, 'Gallery did not initialize');
  const initial = await evaluate<{
    count: number;
    profiles: number;
    hidden: boolean;
    disabled: boolean;
    manifest: boolean;
  }>(`(()=>{
    const cards=[...document.querySelectorAll("article")],profiles=cards.filter(c=>c.dataset.profile==="true");
    const balote=document.querySelector('[data-component="balote"]');
    return {count:cards.length,profiles:profiles.length,hidden:profiles.every(c=>!c.querySelector("img").hasAttribute("src")&&getComputedStyle(c.querySelector("img")).display==="none"&&!c.querySelector(".error").hidden),
      disabled:balote.querySelector('[data-param="seed"]').disabled&&!balote.querySelector('[data-param="format"]').disabled,
      manifest:!!document.querySelector('a[href="/api/manifest"]')};
  })()`);
  assert.equal(initial.count, registry.list().length);
  assert.equal(initial.profiles, registry.list().filter((c) => c.requiresProfile).length);
  assert.ok(initial.hidden);
  assert.ok(initial.disabled);
  assert.ok(initial.manifest);
  const loaded = await evaluate<boolean>(`(async()=>{
    const images=[...document.querySelectorAll("article img[src]")];images.forEach(i=>i.loading="eager");
    for(let i=0;i<100;i++){if(images.every(img=>img.complete&&img.naturalWidth>0))return true;await new Promise(r=>setTimeout(r,100));}
    return false;
  })()`);
  assert.ok(loaded, 'Available preview images did not decode');
  const update = await evaluate<{ markdown: string; url: string; valid: boolean }>(`(()=>{
    const name=document.getElementById("username"),theme=document.getElementById("theme"),card=document.querySelector('[data-component="typing"]');
    name.value="";theme.value="nord";card.querySelector('[data-param="text"]').value="Hello <world>";
    card.querySelector('[data-param="motion"]').checked=false;
    document.getElementById("global").requestSubmit();
    return {markdown:card.querySelector("code").textContent,url:card.querySelector("img").src,valid:name.checkValidity()};
  })()`);
  assert.equal(update.valid, false);
  const url = new URL(update.url);
  assert.equal(url.searchParams.get('theme'), 'nord');
  assert.equal(url.searchParams.get('text'), 'Hello <world>');
  assert.equal(url.searchParams.get('motion'), 'false');
  assert.ok(update.markdown.includes(update.url));
  assert.equal(
    await evaluate<boolean>(
      'document.querySelector(\'[data-component="typing"] code\').querySelector("world")===null',
    ),
    true,
  );
  console.log(
    'Chrome gallery integration passed: metadata-driven controls, available image decoding, disabled previews, and independent form updates',
  );
} finally {
  socket?.close();
  chrome.kill();
  if (chrome.exitCode === null && chrome.pid)
    await Promise.race([once(chrome, 'exit'), delay(2000)]).catch(() => {});
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
