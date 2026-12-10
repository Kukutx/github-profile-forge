import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createNodeServer } from '../src/api/node.ts';
import { registry } from '../src/index.ts';
import { planAssets } from '../src/core/assets.ts';
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * CHROME_BIN when set. On Windows and macOS, where Chrome is rarely on the PATH, its usual install
 * location (or Edge, Chromium); elsewhere google-chrome from the PATH.
 */
function chromePath(): string {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const env = process.env;
  const candidates =
    process.platform === 'win32'
      ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
          .filter(Boolean)
          .flatMap((base) => [
            join(base!, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            join(base!, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
          ])
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [];
  return candidates.find((path) => existsSync(path)) ?? 'google-chrome';
}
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
  chromePath(),
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${dir}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);
// The end of Chrome's own error output, to explain a start-up failure.
let chromeLog = '';
chrome.stderr?.on('data', (chunk) => {
  chromeLog = (chromeLog + String(chunk)).slice(-2000);
});
let chromeError: Error | undefined;
chrome.on('error', (e) => {
  chromeError = e;
});
let socket: WebSocket | undefined;
try {
  let port = '';
  for (let i = 0; i < 200 && !port; i++) {
    if (chromeError) throw chromeError;
    try {
      port = (await readFile(join(dir, 'DevToolsActivePort'), 'utf8')).split('\n')[0].trim();
    } catch {
      await delay(100);
    }
  }
  assert.ok(
    port,
    `Chrome DevTools port is unavailable (${chromePath()}${chrome.exitCode === null ? '' : `, exited ${chrome.exitCode}`}): ${chromeLog.trim()}`,
  );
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
  const update = await evaluate<{ markdown: string; url: string; valid: boolean; hint: string }>(`(()=>{
    const name=document.getElementById("username"),theme=document.getElementById("theme"),card=document.querySelector('[data-component="typing"]');
    name.value="";theme.value="nord";card.querySelector('[data-param="text"]').value="Hello <world>";
    card.querySelector('[data-param="motion"]').checked=false;
    document.getElementById("global").requestSubmit();
    return {markdown:card.querySelector("code").textContent,url:card.querySelector("img").src,valid:name.checkValidity(),
      hint:document.querySelector('[data-component="stats"] .error').textContent};
  })()`);
  // The username is optional: cards that need one say so instead of blocking the others.
  assert.equal(update.valid, true);
  // This check server has no GitHub token, so data cards explain that instead.
  assert.match(update.hint, /not configured/);
  // A theme change applies at once, without pressing Update.
  const switched = await evaluate<string>(`(()=>{
    const theme=document.getElementById("theme");theme.value="dracula";theme.dispatchEvent(new Event("change"));
    return document.querySelector('[data-component="typing"] img').src;
  })()`);
  assert.equal(new URL(switched).searchParams.get('theme'), 'dracula');
  // Repeated buttons have names that tell them apart.
  const names = await evaluate<string[]>(
    `[...document.querySelectorAll("article button:not([role=tab])")].map(b=>b.getAttribute("aria-label")||b.textContent)`,
  );
  assert.equal(new Set(names).size, names.length);
  // theme=auto on a pre-built scene where custom rendering is off: a <picture> of the light and dark
  // files, since a merged SVG would need rendering, and the preview loads.
  const auto = await evaluate<{ code: string; loaded: boolean }>(`(async()=>{
    const theme=document.getElementById("theme");theme.value="auto";theme.dispatchEvent(new Event("change"));
    const card=document.querySelector('[data-component="balote"]'),format=card.querySelector('[data-param="format"]');
    format.value="svg";format.dispatchEvent(new Event("change",{bubbles:true}));
    const img=card.querySelector("img");
    for(let i=0;i<50&&!(img.complete&&img.naturalWidth>0);i++)await new Promise(r=>setTimeout(r,100));
    return {code:card.querySelector("code").textContent,loaded:img.naturalWidth>0&&!img.hidden};
  })()`);
  assert.match(auto.code, /<picture>/);
  assert.match(auto.code, /theme=dark/);
  assert.ok(auto.loaded, 'auto preview of a pre-built scene loads');
  // An invalid custom option: the preview shows the server's themed error card with the reason.
  const explained = await evaluate<{ decoded: boolean; status: number; body: string }>(`(async()=>{
    const card=document.querySelector('[data-component="typing"]'),img=card.querySelector("img");
    card.querySelector('[data-param="text"]').value="   ";card.querySelector("form").requestSubmit();
    for(let i=0;i<50&&!(img.complete&&img.naturalWidth>0&&img.src.includes("text="));i++)await new Promise(r=>setTimeout(r,100));
    const response=await fetch(img.src);
    return {decoded:img.naturalWidth>0&&!img.hidden,status:response.status,body:await response.text()};
  })()`);
  assert.ok(explained.decoded, 'error card is shown as the preview');
  assert.equal(explained.status, 400);
  assert.match(explained.body, /text is empty/);
  await evaluate(`(()=>{const theme=document.getElementById("theme");theme.value="nord";theme.dispatchEvent(new Event("change"));
    const card=document.querySelector('[data-component="typing"]');card.querySelector('[data-param="text"]').value="Hello <world>";card.querySelector("form").requestSubmit();})()`);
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
  // A language chosen on one card stays when the theme or the username changes; the page's language
  // applies to every card.
  const languages = await evaluate<string[]>(`(()=>{
    const select=document.querySelector('[data-component="stats"] [data-param="locale"]'),seen=[];
    select.value="de";select.dispatchEvent(new Event("change",{bubbles:true}));
    const theme=document.getElementById("theme");theme.value="dark";theme.dispatchEvent(new Event("change"));
    seen.push(select.value);
    document.getElementById("global").requestSubmit();
    seen.push(select.value,document.querySelector('[data-component="stats"] code').textContent);
    const locale=document.getElementById("locale");locale.value="ja";locale.dispatchEvent(new Event("change"));
    seen.push(select.value);
    return seen;
  })()`);
  assert.equal(languages[0], 'de', 'a theme change keeps the language of a card');
  assert.equal(languages[1], 'de', 'Update all keeps the language of a card');
  assert.match(languages[2], /locale=de/);
  assert.equal(languages[3], 'ja', 'the page language applies to every card');
  // The gallery's address takes the theme and language as images do, and shows the canonical spelling.
  await command('Page.navigate', { url: `${origin}/?locale=zh_cn&theme=Dark` });
  let spelled = '';
  for (let i = 0; i < 100 && !spelled; i++) {
    spelled = await evaluate<string>(
      'document.readyState==="complete"&&location.search.includes("zh-CN")?[location.search,document.getElementById("locale").value,document.getElementById("theme").value].join(" "):""',
    ).catch(() => '');
    if (!spelled) await delay(100);
  }
  assert.equal(spelled, '?locale=zh-CN&theme=dark zh-CN dark');
  // A typing banner of several lines draws one line at a time, as an image (as GitHub shows it) and
  // inline. Each line ends left of the one before, so a line still drawn under a later one shows as
  // ink right of the later line's end. Slots of 3 s: each line is typed by 1.5 s into its slot.
  const banner = `${origin}/api/typing?lines=Typing%20banner%20first%20line;Second%20line;Third&cursor=true&size=20&duration=2&pause=1`;
  const svgText = await (await fetch(banner)).text();
  const ends = Array.from(
    svgText.matchAll(/<text x="(\d+)"[^>]*textLength="(\d+)"/g),
    (m) => Number(m[1]) + Number(m[2]),
  ).slice(0, 3);
  assert.ok(ends[0] > ends[1] + 40 && ends[1] > ends[2] + 40, `line ends ${ends}`);
  await command('Emulation.setDeviceMetricsOverride', {
    width: 600,
    height: 400,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // An empty page of the check server's origin (from about:blank, Chrome did not load the images).
  await command('Page.navigate', { url: `${origin}/health` });
  let blank = false;
  for (let i = 0; i < 100 && !blank; i++) {
    blank = await evaluate<boolean>(`document.readyState==="complete"&&location.pathname==="/health"&&
      (document.open(),document.write("<!doctype html><body style=margin:0></body>"),document.close(),true)`).catch(
      () => false,
    );
    if (!blank) await delay(100);
  }
  assert.ok(blank, 'Blank page did not load');
  // The rightmost column with ink in the text band of the 480×78 banner whose top is at `top`.
  async function inkEnd(top: number): Promise<number> {
    const shot = await command<{ data: string }>('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: top, width: 480, height: 78, scale: 1 },
    });
    return evaluate<number>(`(async()=>{
      const img=new Image();img.src="data:image/png;base64,${shot.data}";await img.decode();
      const c=document.createElement("canvas");c.width=img.width;c.height=img.height;
      const ctx=c.getContext("2d");ctx.drawImage(img,0,0);const d=ctx.getImageData(0,0,c.width,c.height).data;
      const bg=(22*c.width+c.width-20)*4;let end=-1;
      for(let y=20;y<62;y++)for(let x=8;x<c.width-10;x++){const p=(y*c.width+x)*4;
        if(Math.max(Math.abs(d[p]-d[bg]),Math.abs(d[p+1]-d[bg+1]),Math.abs(d[p+2]-d[bg+2]))>64)end=Math.max(end,x);}
      return end;
    })()`);
  }
  const showsOnly = (end: number, line: number, where: string) =>
    assert.ok(
      end > ends[line] - 30 && end <= ends[line] + 6,
      `${where}: ink ends at ${end}, line ${line + 1} at ${ends[line]}`,
    );
  // Inline, at chosen moments of the paused animation; typed once, the last line stays alone.
  for (const [repeat, moments] of [
    ['true', [2.5, 5.5, 8.5]],
    ['false', [2.5, 5.5, 8.5, 12]],
  ] as const) {
    const markup = await (await fetch(`${banner}&repeat=${repeat}`)).text();
    await evaluate(`document.body.style.margin="0";document.body.innerHTML=${JSON.stringify(markup)};
      document.querySelector("svg").pauseAnimations()`);
    for (const t of moments) {
      await evaluate(`(async()=>{document.querySelector("svg").setCurrentTime(${t});
        for(let i=0;i<2;i++)await new Promise(r=>requestAnimationFrame(r));})()`);
      showsOnly(await inkEnd(0), Math.min(2, Math.floor(t / 3)), `inline, repeat=${repeat}, ${t} s`);
    }
  }
  // As an image, as GitHub shows it: an image's animation clock cannot be set, and headless Chrome
  // starts it only when the image is first drawn, so the check waits for the state typed once ends
  // in. Every line stacked would show as ink right of the last line. The last line must show alone in
  // six samples in a row, half a second apart: longer than it shows before the animation ends.
  await evaluate(`(async()=>{document.body.innerHTML='<img src="${banner}&repeat=false" style="display:block">';
    await document.images[0].decode();})()`);
  let alone = 0,
    last = -1;
  for (let i = 0; i < 60 && alone < 6; i++) {
    last = await inkEnd(0);
    alone = last > ends[2] - 30 && last <= ends[2] + 6 ? alone + 1 : 0;
    await delay(500);
  }
  assert.equal(alone, 6, `image, repeat=false: ink ends at ${last}, the last line at ${ends[2]}`);
  console.log(
    'Chrome gallery integration passed: metadata-driven controls, available image decoding, disabled previews, independent form updates, card languages, canonical gallery addresses and typing banner lines',
  );
} finally {
  // Ask Chrome to close with all its helper processes, then force it if it does not.
  const exited = chrome.exitCode !== null ? Promise.resolve() : once(chrome, 'exit').then(() => {});
  try {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ id: 1e9, method: 'Browser.close' }));
  } catch {
    /* fall back to kill */
  }
  await Promise.race([exited, delay(3000)]);
  socket?.close();
  if (chrome.exitCode === null && chrome.signalCode === null) {
    chrome.kill();
    await Promise.race([exited, delay(2000)]);
  }
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  // Chrome may hold profile files briefly after exit; a leftover temp folder must not fail the check.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((error: Error) =>
    console.warn(`Could not remove ${dir}: ${error.message}`),
  );
}
