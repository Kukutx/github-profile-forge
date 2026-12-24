import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { createNodeServer, nodeHandler } from '../src/api/node.ts';
import { Registry, registry, themes } from '../src/index.ts';
import { planAssets } from '../src/core/assets.ts';
import { svg, escapeXml } from '../src/renderers/svg.ts';
import type { Component, DataProvider } from '../src/core/types.ts';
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
const assets = {
  async fetch(req: Request) {
    const path = new URL(req.url).pathname,
      format = variants.get(path);
    if (!format) return new Response('Missing asset', { status: 404 });
    const body = await readFile(join('public', 'generated', basename(path)));
    return new Response(body, {
      headers: { 'content-type': format === 'svg' ? 'image/svg+xml' : `image/${format}` },
    });
  },
};
const server = createNodeServer({ assets });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
// A second deployment, set up as the public one: GitHub data present (in memory) and a first username.
// It has one more image, and a switch that drops image requests.
const days = [
  { date: '2026-01-01', count: 1, level: 4 as const },
  { date: '2026-01-20', count: 2, level: 1 as const },
];
const provider: DataProvider = {
  profile: async (login) => ({ login, total: 3, days, followers: 1, repositories: 2, stars: 3 }),
};
const fixture: Component = {
  id: 'gallery-fixture',
  title: 'Fixture [beta] <b>',
  category: 'decoration',
  formats: ['svg'],
  requiresProfile: false,
  parameters: { word: { type: 'string', label: 'Word', default: 'abc', maxLength: 12, pattern: 'b' } },
  render: ({ options }) => ({
    contentType: 'image/svg+xml',
    body: svg(160, 40, 'Fixture', `<text x="8" y="25">${escapeXml(String(options.params?.word))}</text>`),
  }),
};
const extended = registry
  .list()
  .reduce((r, c) => r.register(c), new Registry())
  .register(fixture);
const withData = nodeHandler({ registry: extended, provider, assets, defaultUsername: 'Kukutx' });
let offline = false;
const dataServer = createServer((req, res) => {
  if (offline && req.url?.startsWith('/api/')) req.socket.destroy();
  else void withData(req, res);
});
dataServer.listen(0, '127.0.0.1');
await once(dataServer, 'listening');
const dataOrigin = `http://127.0.0.1:${(dataServer.address() as AddressInfo).port}`;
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
  // Anything the page's Content-Security-Policy refuses, and any error its script leaves uncaught, fails the run.
  const problems: string[] = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(String(event.data)) as {
      method?: string;
      params?: {
        entry?: { source: string; text: string };
        exceptionDetails?: { text: string; exception?: { description?: string } };
      };
    };
    const entry = msg.params?.entry,
      thrown = msg.params?.exceptionDetails;
    if (
      msg.method === 'Log.entryAdded' &&
      entry &&
      (entry.source === 'security' || /Content Security Policy/i.test(entry.text))
    )
      problems.push(entry.text);
    if (msg.method === 'Runtime.exceptionThrown' && thrown)
      problems.push(thrown.exception?.description ?? thrown.text);
  });
  await command('Runtime.enable');
  await command('Log.enable');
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
  // What the page does with the generated markup, which only a browser can show.
  const media = (scheme: string, motion: string) =>
    command('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: scheme },
        { name: 'prefers-reduced-motion', value: motion },
      ],
    });
  const screen = (width: number, height: number, mobile = false) =>
    command('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  async function until(expression: string, message: string) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate<boolean>(expression).catch(() => false)) return;
      await delay(100);
    }
    assert.fail(message);
  }
  /** Loads a page afresh and waits until its script has filled in the cards; previews below the fold load too. */
  async function open(url: string) {
    await evaluate('window.stale=true');
    await command('Page.navigate', { url });
    await until(
      '!window.stale&&document.readyState==="complete"&&!!document.querySelector("article[data-component] code")?.textContent',
      `Gallery did not initialize: ${url}`,
    );
    await evaluate('document.querySelectorAll("article img").forEach(img=>{img.loading="eager";})');
  }
  const rgb = (hex: string) =>
    `rgb(${[1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
  await command('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.pf={
    theme:()=>document.getElementById("theme"),username:()=>document.getElementById("username"),
    card:id=>document.querySelector('article[data-component="'+id+'"]'),
    field:(id,name)=>pf.card(id).querySelector('[data-param="'+name+'"]'),
    image:id=>pf.card(id).querySelector("img"),
    snippet:id=>pf.card(id).querySelector("code").textContent,
    query:id=>[...new URL(pf.card(id).querySelector(".open").href).searchParams].map(pair=>pair.join("=")).join("&"),
    commit(element,value){if(element.type==="checkbox")element.checked=value;else element.value=value;element.dispatchEvent(new Event("input",{bubbles:true}));element.dispatchEvent(new Event("change",{bubbles:true}));},
    live:()=>[...document.querySelectorAll("article[data-component]:not([data-unavailable])")],
    shown(card){const img=card.querySelector("img");return !img.hidden&&card.querySelector(".error").hidden&&!card.classList.contains("loading")&&img.complete&&img.naturalWidth>0;},
    failed(card){const error=card.querySelector(".error");return card.querySelector("img").hidden&&!error.hidden&&getComputedStyle(error).display!=="none"&&!card.classList.contains("loading");},
  };`,
  });

  // First visit: the light theme and animated previews, the page head mirrors the first live card, and
  // every card is live where GitHub data is.
  await screen(1280, 800);
  await media('light', 'no-preference');
  await open(dataOrigin);
  await until('pf.live().every(pf.shown)', 'Previews did not finish loading');
  const first = await evaluate<object>(`(()=>{
    const showcase=document.querySelector("[data-showcase]"),fixture=pf.card("gallery-fixture");
    return {cards:pf.live().length,theme:pf.theme().value,address:location.search,format:pf.field("balote","format").value,
      stats:pf.snippet("stats"),typing:pf.snippet("typing"),opens:pf.card("typing").querySelector(".open").href,
      showcase:showcase.dataset.showcase,mirrored:showcase.querySelector("img").src===pf.image("balote").src&&showcase.querySelector("code").textContent===pf.snippet("balote"),
      handle:document.querySelector("[data-handle]").textContent,
      fixture:pf.snippet("gallery-fixture"),markup:fixture.querySelector("code").childElementCount+fixture.querySelector("h3").childElementCount,
      options:document.querySelectorAll("details.options:not([open])").length,style:document.querySelectorAll("details.style[open]").length};
  })()`);
  assert.deepEqual(first, {
    cards: extended.list().length,
    theme: 'light',
    address: '',
    format: 'gif',
    stats: `![GitHub statistics](${dataOrigin}/api/stats?username=Kukutx)`,
    typing: `![Typing banner](${dataOrigin}/api/typing)`,
    opens: `${dataOrigin}/api/typing`,
    showcase: 'balote',
    mirrored: true,
    handle: 'Kukutx',
    fixture: `![Fixture beta <b>](${dataOrigin}/api/gallery-fixture)`,
    markup: 0,
    options: 0,
    style: 0,
  });

  // A committed change updates that card at once; an invalid value changes nothing and says which field it is.
  const live = await evaluate<object>(`(()=>{
    const balote=pf.image("balote").src,problem=()=>pf.card("typing").querySelector(".problem").textContent;
    pf.commit(pf.field("typing","text"),"Live [update]");
    const typed=pf.query("typing"),same=pf.snippet("typing").includes(pf.image("typing").src);
    pf.commit(pf.field("typing","duration"),"99");
    const refused=pf.query("typing"),said=problem();
    pf.card("typing").querySelector("form").requestSubmit();
    const submitted=pf.query("typing");
    pf.commit(pf.field("typing","duration"),"6");
    return {typed,same,refused,said:said.startsWith("Not updated. Seconds per line: "),submitted,accepted:pf.query("typing"),quiet:problem(),others:pf.image("balote").src===balote};
  })()`);
  assert.deepEqual(live, {
    typed: 'text=Live [update]',
    same: true,
    refused: 'text=Live [update]',
    said: true,
    submitted: 'text=Live [update]',
    accepted: 'text=Live [update]&duration=6',
    quiet: '',
    others: true,
  });
  // A declared pattern is checked as the server checks it: anywhere in the value, unless it says otherwise.
  const words = await evaluate<string[]>(`["xbx","xyz","","abc"].map(word=>{
    pf.commit(pf.field("gallery-fixture","word"),word);return pf.query("gallery-fixture");})`);
  assert.deepEqual(words, ['word=xbx', 'word=xbx', 'word=xbx', '']);
  // An invalid field in a folded group is unfolded when the visitor asks for the change.
  const unfolded = await evaluate<boolean[]>(`(()=>{
    const style=pf.card("typing").querySelector("details.style"),width=pf.field("typing","width"),before=style.open;
    width.value="5";pf.card("typing").querySelector("form").requestSubmit();
    const after=style.open;pf.commit(width,"480");style.open=false;return [before,after];})()`);
  assert.deepEqual(unfolded, [false, true]);

  // Style options: the swatch and the text field of a color follow each other, and unset colors look unset.
  const colors = await evaluate<object>(`(()=>{
    const text=pf.field("stats","bg"),picker=text.previousElementSibling,seen=()=>getComputedStyle(picker).opacity;
    const unset=seen();pf.commit(text,"#09D");const typed=[picker.value,pf.query("stats"),seen()];
    picker.value="#ff8800";picker.dispatchEvent(new Event("input",{bubbles:true}));picker.dispatchEvent(new Event("change",{bubbles:true}));
    const picked=[text.value,pf.query("stats")];pf.commit(text,"");
    return {unset,typed,picked,cleared:pf.query("stats")};
  })()`);
  assert.deepEqual(colors, {
    unset: '0',
    typed: ['#0099dd', 'username=Kukutx&bg=09d', '1'],
    picked: ['ff8800', 'username=Kukutx&bg=ff8800'],
    cleared: 'username=Kukutx',
  });
  // Rows are a set: unchecking one names the others.
  const rows = await evaluate<string>(`(()=>{
    pf.commit(pf.field("stats","show").querySelector('[value="stars"]'),false);return pf.query("stats");})()`);
  assert.equal(rows, 'username=Kukutx&show=contributions,repositories,followers');

  // The image theme reaches every card, the page head and the stage behind each preview, and the address.
  await evaluate('pf.commit(pf.theme(),"nord")');
  await until(
    `getComputedStyle(pf.card("balote").querySelector(".stage")).backgroundColor==="${rgb(themes.nord.bg)}"`,
    'Stage did not take the image theme background',
  );
  assert.deepEqual(
    await evaluate<object>(`({cards:pf.live().every(card=>new URL(card.querySelector("img").src).searchParams.get("theme")==="nord"),
      head:document.querySelector("[data-showcase] img").src===pf.image("balote").src,address:location.search})`),
    { cards: true, head: true, address: '?username=Kukutx&theme=nord' },
  );

  // The username is mirrored while typing, applied when committed, and ignored while invalid; without one,
  // data cards ask for it and the others stay.
  const named = await evaluate<object>(`(()=>{
    const name=pf.username(),handle=()=>document.querySelector("[data-handle]").textContent,advice=()=>document.querySelector(".advice").textContent,banner=pf.query("typing");
    name.value="octo-cat";name.dispatchEvent(new Event("input",{bubbles:true}));
    const typing=handle(),untouched=pf.query("stats").startsWith("username=Kukutx&");
    name.dispatchEvent(new Event("change",{bubbles:true}));
    const committed=pf.query("stats").startsWith("username=octo-cat&")&&pf.query("typing")===banner,address=location.search;
    pf.commit(name,"bad--name");
    const invalid=[handle(),pf.query("stats").startsWith("username=octo-cat&"),advice().startsWith("Enter a GitHub username"),location.search===address];
    pf.commit(name,"");
    const stats=pf.card("stats");
    return {typing,untouched,committed,address,invalid,empty:[advice(),stats.querySelector(".error").textContent,stats.querySelector("img").hidden,pf.image("typing").hidden]};
  })()`);
  assert.deepEqual(named, {
    typing: 'octo-cat',
    untouched: true,
    committed: true,
    address: '?username=octo-cat&theme=nord',
    invalid: ['you', true, true, true],
    empty: ['', 'Enter a GitHub username above to preview this card.', true, false],
  });
  await evaluate('pf.commit(pf.username(),"octocat")');
  await until('pf.live().every(pf.shown)', 'Data cards did not render for another username');

  // Markdown or HTML, by mouse or with the arrow keys; the button says which one it copies.
  const notation = `(()=>{const card=pf.card("typing"),tabs=[...card.querySelectorAll("[role=tab]")];
    return {selected:tabs.map(t=>t.getAttribute("aria-selected")+t.tabIndex).join(),focused:document.activeElement.textContent,label:card.querySelector(".copy .kind").textContent,
      code:pf.snippet("typing").slice(0,4),panel:card.querySelector("[role=tabpanel]").getAttribute("aria-labelledby")};})()`;
  await evaluate('pf.card("typing").querySelector("[role=tab]").focus()');
  for (const type of ['rawKeyDown', 'keyUp'])
    await command('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight' });
  assert.deepEqual(await evaluate<object>(notation), {
    selected: 'false-1,true0',
    focused: 'HTML',
    label: 'HTML',
    code: '<img',
    panel: 'html-typing',
  });
  await evaluate('pf.card("typing").querySelector("[data-kind=markdown]").click()');
  assert.deepEqual(await evaluate<object>(notation), {
    selected: 'true0,false-1',
    focused: 'HTML',
    label: 'Markdown',
    code: '![Ty',
    panel: 'markdown-typing',
  });

  // Copying confirms on the button; without clipboard access the snippet is selected and the page says what to do.
  const copied = await evaluate<{ snippet: string; written: string; selected: string }>(`(async()=>{
    const card=pf.card("typing"),copy=card.querySelector(".copy"),status=card.querySelector(".status"),snippet=pf.snippet("typing"),settle=()=>new Promise(r=>setTimeout(r,50));
    let written="";
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{written=text;}}});
    copy.click();await settle();
    const success={written,confirmed:copy.classList.contains("copied"),announced:status.textContent,quiet:status.classList.contains("sr")};
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{throw new Error("denied");}}});
    copy.click();await settle();
    const fallback={selected:getSelection().toString().trim(),explained:status.textContent,visible:!status.classList.contains("sr")&&getComputedStyle(status).display!=="none"};
    pf.commit(pf.field("typing","motion"),false);
    return {snippet,...success,...fallback,cleared:status.textContent};
  })()`);
  assert.deepEqual(copied, {
    snippet: copied.snippet,
    written: copied.snippet,
    confirmed: true,
    announced: 'Copied to the clipboard.',
    quiet: true,
    selected: copied.snippet,
    explained: 'The clipboard is out of reach. The snippet is selected: press Ctrl+C or Cmd+C.',
    visible: true,
    cleared: '',
  });
  await until(
    '!pf.card("typing").querySelector(".copy").classList.contains("copied")',
    'Copy button did not return to its idle label',
  );

  // On a wide screen the preview and the copy button stay in view beside the last option of an open card.
  const beside = await evaluate<boolean[]>(`(async()=>{
    document.documentElement.style.scrollBehavior="auto";
    const card=pf.card("stats"),bar=document.querySelector(".toolbar").getBoundingClientRect().height;
    card.querySelectorAll("details").forEach(d=>{d.open=true;});
    card.querySelector(".apply").scrollIntoView({block:"end"});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return ["img",".copy",".apply button"].map(s=>{const r=card.querySelector(s).getBoundingClientRect();return r.top>=bar&&r.bottom<innerHeight+1;});
  })()`);
  assert.deepEqual(beside, [true, true, true], 'image, copy button and Apply are in view together');

  // A preview that cannot be loaded says so, and the next update tries again although its address is the same.
  offline = true;
  await evaluate('pf.commit(pf.theme(),"dracula")');
  await until('pf.live().every(pf.failed)', 'A failed preview did not show its message');
  assert.match(
    await evaluate<string>('pf.card("balote").querySelector(".error").textContent'),
    /could not be loaded/,
  );
  offline = false;
  await evaluate('document.getElementById("global").requestSubmit()');
  await until('pf.live().every(pf.shown)', 'Updating did not retry the failed previews');

  // A visitor who prefers dark and reduced motion starts on the dark theme with still previews; an address
  // that names a theme wins.
  await media('dark', 'reduce');
  await open(origin);
  const preferred = `({theme:pf.theme().value,balote:pf.query("balote"),animated:[...document.images].filter(img=>/format=gif/.test(img.getAttribute("src")??"")).length,
    stage:getComputedStyle(pf.card("balote").querySelector(".stage")).backgroundColor,scroll:getComputedStyle(document.documentElement).scrollBehavior,page:getComputedStyle(document.body).backgroundColor})`;
  const dark = {
    theme: 'dark',
    balote: 'theme=dark',
    animated: 0,
    stage: rgb(themes.dark.bg),
    scroll: 'auto',
    page: 'rgb(13, 17, 23)',
  };
  assert.deepEqual(await evaluate<object>(preferred), dark);
  await open(`${origin}/?theme=light`);
  assert.deepEqual(await evaluate<object>(preferred), {
    ...dark,
    theme: 'light',
    balote: '',
    stage: rgb(themes.light.bg),
  });
  await media('light', 'no-preference');

  // Phones, with and without GitHub data, folded and with every option open: nothing wider than the screen,
  // no snippet cut off, room to type a username, and controls large enough to touch.
  for (const [url, width] of [
    [origin, 320],
    [dataOrigin, 320],
    [dataOrigin, 390],
  ] as const) {
    await screen(width, 640, true);
    await open(url);
    assert.equal(await evaluate<number>('document.querySelectorAll("article details[open]").length'), 0);
    for (const unfold of [false, true]) {
      if (unfold) await evaluate('document.querySelectorAll("details").forEach(d=>{d.open=true;})');
      // Measured against the device width: a phone browser widens its viewport to fit content that is too wide.
      const fit =
        await evaluate<object>(`({overflow:document.documentElement.scrollWidth-${width},username:pf.username().getBoundingClientRect().width>=72,
        small:[...document.querySelectorAll("button,select,input:not([type=hidden]):not([type=checkbox]),summary,a.open,a.btn,.links a")].filter(e=>e.checkVisibility()&&e.getBoundingClientRect().height<44).map(e=>e.tagName+"."+e.className),
        clipped:[...document.querySelectorAll("article code")].filter(code=>code.checkVisibility()&&code.scrollWidth>code.clientWidth).map(code=>code.closest("article").dataset.component),
        outside:[...document.querySelectorAll("header *,.toolbar *,main *,aside *,footer *")].filter(e=>e.checkVisibility()&&!e.closest("svg,.sr")&&e.getBoundingClientRect().right>${width}+.5).map(e=>e.tagName+"."+e.className)})`);
      assert.deepEqual(
        fit,
        { overflow: 0, username: true, small: [], clipped: [], outside: [] },
        `${url} at ${width}px${unfold ? ', unfolded' : ''}`,
      );
    }
  }
  assert.deepEqual(problems, [], 'no refused resource and no uncaught error');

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
    'Chrome gallery integration passed: metadata-driven controls, available image decoding, disabled previews, independent form updates, card languages, canonical gallery addresses, live updates, colors, copying, theme and motion preferences, load failures, phone screens, the content security policy and typing banner lines',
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
  for (const s of [server, dataServer]) {
    s.closeAllConnections();
    await new Promise<void>((r) => s.close(() => r()));
  }
  // Chrome may hold profile files briefly after exit; a leftover temp folder must not fail the check.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch((error: Error) =>
    console.warn(`Could not remove ${dir}: ${error.message}`),
  );
}
