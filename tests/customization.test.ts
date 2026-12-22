import test from 'node:test';
import assert from 'node:assert/strict';
import { registry, Registry, themes, themeNames, canonicalParams, InputError } from '../src/index.ts';
import { mergeColorSchemes } from '../src/core/registry.ts';
import { handle, displayable, deliver, imageError, resolveImage } from '../src/api/handler.ts';
import { normalizeColor, matchLanguage } from '../src/core/options.ts';
import { parseInvocation } from '../src/core/cli-options.ts';
import { validateCalendar, DataError } from '../src/core/data.ts';
import { percentages } from '../src/components/cards.ts';
import { directions, visualOrder } from '../src/components/typing.ts';
import { textWidth, fitText, graphemes, isWide, isRightToLeft } from '../src/renderers/svg.ts';
import { encodeGif } from '../src/renderers/gif.ts';
import worker from '../src/api/worker.ts';
import { galleryClientScript } from '../src/api/gallery-client.ts';
import { catalog, locales, messages } from '../src/i18n/index.ts';
import type { CalendarData, Component, DataProvider, ProfileData } from '../src/core/types.ts';

const day = (i: number) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10);
const days = Array.from({ length: 365 }, (_, i) => {
  const count = i % 5 === 0 ? 0 : (i * 7) % 11;
  return {
    date: day(i),
    count,
    level: (count === 0 ? 0 : Math.min(4, Math.ceil(count / 3))) as 0 | 1 | 2 | 3 | 4,
  };
});
const calendar: CalendarData = {
  login: 'Octo-Cat',
  total: days.reduce((n, d) => n + d.count, 0),
  days,
  summary: { commits: 1200, pullRequests: 34, issues: 5, reviews: 6, private: 7 },
};
const profile: ProfileData = {
  ...calendar,
  followers: 1234,
  repositories: 87,
  stars: 45678,
  languages: [
    { name: 'TypeScript', repositories: 1, color: '#3178c6' },
    { name: 'Python', repositories: 1, color: '#3572a5' },
    { name: 'Rust', repositories: 1, color: '#dea584' },
  ],
};
const provider: DataProvider = {
  calendar: async (_user, year) => ({ ...calendar, year }),
  overview: async () => profile,
  profile: async () => profile,
};
const request = (path: string, init?: RequestInit) => new Request(`https://forge.test${path}`, init);
async function svgOf(id: string, query: string, data: DataProvider = provider): Promise<string> {
  const options = registry.options(id, new URLSearchParams(query));
  const out = await registry.render(id, { options, provider: data });
  assert.equal(out.contentType, 'image/svg+xml');
  return out.body as string;
}
const texts = (svg: string) => Array.from(svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g), (m) => m[1]);
const svgWidth = (svg: string) => Number(/<svg[^>]*\swidth="(\d+)"/.exec(svg)![1]);

test('colors accept common spellings and normalize, so equal colors share one cache key', () => {
  assert.equal(normalizeColor('#ABC'), 'aabbcc');
  assert.equal(normalizeColor('aabbccff'), 'aabbcc');
  assert.equal(normalizeColor('#11223380'), '11223380');
  assert.equal(normalizeColor(' Transparent '), '00000000');
  assert.equal(normalizeColor(''), '');
  for (const bad of ['red', '#12', '12345', 'ggg', '#1234567'])
    assert.equal(normalizeColor(bad), undefined, bad);
  const stats = registry.get('stats')!;
  const a = registry.options('stats', new URLSearchParams('username=octo-cat&bg=%23FFF&fg=000'));
  const b = registry.options('stats', new URLSearchParams('username=octo-cat&fg=000000&bg=ffffff'));
  assert.equal(canonicalParams(stats, a).toString(), canonicalParams(stats, b).toString());
  assert.throws(() => registry.options('stats', new URLSearchParams('username=octo-cat&bg=red')), InputError);
});

test('color and level overrides reach the drawn card', async () => {
  const svg = await svgOf(
    'heatmap',
    'username=octo-cat&bg=101010&border=transparent&levels=111111,222222,333333,444444,555555',
  );
  assert.match(svg, /fill="#101010"/);
  assert.match(svg, /fill="#555555"/);
  assert.doesNotMatch(svg, new RegExp(themes.light.levels[4]));
  assert.throws(
    () => registry.options('heatmap', new URLSearchParams('username=octo-cat&levels=111111,222222')),
    InputError,
  );
});

test('stats rows are chosen with show, in a fixed order, and contribution kinds come from the summary', async () => {
  const stats = registry.get('stats')!;
  const a = registry.options('stats', new URLSearchParams('username=octo-cat&show=stars,commits'));
  const b = registry.options('stats', new URLSearchParams('username=octo-cat&show=COMMITS, stars,stars'));
  assert.equal(a.params?.show, 'commits,stars');
  assert.equal(canonicalParams(stats, a).toString(), canonicalParams(stats, b).toString());
  const svg = await svgOf('stats', 'username=octo-cat&show=stars,commits,reviews');
  const shown = texts(svg);
  assert.ok(shown.includes('1,200'));
  assert.ok(shown.includes('45,678'));
  assert.ok(shown.includes('6'));
  assert.ok(!shown.includes('1,234'), 'followers were not asked for');
  // Without a summary the row says so instead of inventing a number.
  const bare: DataProvider = { ...provider, calendar: async () => ({ ...calendar, summary: undefined }) };
  assert.ok(texts(await svgOf('stats', 'username=octo-cat&show=commits', bare)).includes('—'));
  assert.throws(
    () => registry.options('stats', new URLSearchParams('username=octo-cat&show=stars,nope')),
    InputError,
  );
  await assert.rejects(svgOf('stats', 'username=octo-cat&show='), InputError);
});

test('custom and hidden titles, and long logins stay inside the card', async () => {
  assert.ok(texts(await svgOf('stats', 'username=octo-cat&title=My%20numbers')).includes('My numbers'));
  const hidden = await svgOf('stats', 'username=octo-cat&hide_title=true');
  assert.ok(!texts(hidden).some((t) => t.includes('GitHub statistics')));
  const long = 'abcdefghijklmnopqrstuvwxyz-0123456789ab';
  const wide: DataProvider = {
    calendar: async () => ({ ...calendar, login: long }),
    overview: async () => ({ ...profile, login: long }),
    profile: async () => ({ ...profile, login: long }),
  };
  for (const id of ['stats', 'streak', 'heatmap', 'activity', 'languages', 'snake']) {
    const svg = await svgOf(id, `username=${long}`, wide);
    const width = svgWidth(svg);
    for (const m of svg.matchAll(
      /<text x="(\d+(?:\.\d+)?)" y="[^"]*" font-size="(\d+)"([^>]*)>([^<]*)<\/text>/g,
    )) {
      const [, x, size, attributes, value] = m;
      if (attributes.includes('text-anchor')) continue;
      assert.ok(Number(x) + textWidth(value, Number(size)) <= width - 10, `${id}: "${value}" overflows`);
    }
  }
});

test('languages: exclusions, compact layout, and shares that add up to 100%', async () => {
  for (const values of [[1, 1, 1], [2, 2, 1, 2], [1], [5, 3, 1, 1, 1, 1, 1], [0, 0]]) {
    const shares = percentages(values);
    const sum = Math.round(shares.reduce((a, b) => a + b, 0) * 10);
    assert.equal(sum, values.some(Boolean) ? 1000 : 0, values.join(','));
  }
  const svg = await svgOf('languages', 'username=octo-cat&exclude=python,%20RUST');
  assert.ok(texts(svg).includes('TypeScript'));
  assert.ok(!texts(svg).includes('Python') && !texts(svg).includes('Rust'));
  assert.ok(texts(svg).some((t) => t.startsWith('100.0%')));
  const compact = await svgOf('languages', 'username=octo-cat&layout=compact');
  assert.ok(compact.length > 0);
  const long: DataProvider = {
    ...provider,
    overview: async () => ({ ...profile, languages: [{ name: 'L'.repeat(60), repositories: 3 }] }),
  };
  const row = texts(await svgOf('languages', 'username=octo-cat', long)).find((t) => t.startsWith('LLL'))!;
  assert.ok(row.endsWith('…'), 'a long language name is shortened');
});

test('streak shows the dates of both streaks, and dates can be hidden', async () => {
  const withDates = texts(await svgOf('streak', 'username=octo-cat&year=2025'));
  assert.ok(withDates.some((t) => /\d/.test(t) && t.includes('–')));
  const without = texts(await svgOf('streak', 'username=octo-cat&year=2025&dates=false'));
  assert.ok(!without.some((t) => t.includes('–')));
});

test('every locale has every message, and locale changes words and number format', async () => {
  const english = Object.keys(messages('en')).sort();
  for (const locale of locales) {
    assert.deepEqual(Object.keys(messages(locale)).sort(), english, locale);
    assert.ok(catalog[locale].name.trim(), locale);
    for (const [key, value] of Object.entries(messages(locale)))
      if (typeof value === 'string') assert.ok(value.trim(), `${locale}.${key}`);
  }
  assert.equal(messages('xx').statsTitle, messages('en').statsTitle);
  const german = texts(await svgOf('stats', 'username=octo-cat&locale=de'));
  assert.ok(german.some((t) => t.includes(messages('de').statsTitle)));
  assert.ok(german.includes('45.678'));
  const english1 = texts(await svgOf('heatmap', 'username=octo-cat&year=2025'));
  assert.ok(english1.some((t) => t.includes('contributions')));
  assert.ok(english1.includes('Jan'));
  assert.throws(
    () => registry.options('stats', new URLSearchParams('username=octo-cat&locale=klingon')),
    InputError,
  );
});

test('theme=auto carries a light and a dark copy, with ids kept apart, and only for SVG', async () => {
  // Arabic lines are uncovered by clip paths, whose ids the two copies must keep apart.
  const svg = await svgOf('typing', `theme=auto&lines=${encodeURIComponent('مرحبا;سلام')}`);
  assert.match(svg, /prefers-color-scheme:dark/);
  assert.match(svg, new RegExp(themes.light.accent));
  assert.match(svg, new RegExp(themes.dark.accent));
  const ids = Array.from(svg.matchAll(/\sid="([^"]+)"/g), (m) => m[1]);
  assert.ok(ids.length > 0);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref), ref);
  const dark = svg.slice(svg.indexOf('class="pf-scheme-dark"'));
  assert.ok(Array.from(dark.matchAll(/url\(#([^)]+)\)/g)).every((m) => m[1].startsWith('pf-dark-')));
  assert.equal(svg.match(/<title>/g)?.length, 1);
  assert.throws(() => registry.options('balote', new URLSearchParams('theme=auto&format=png')), InputError);
  const res = await handle(request('/api/typing?theme=auto'), {});
  assert.equal(res.status, 200);
  const error = await (await handle(request('/api/stats?theme=auto&username='), {})).text();
  assert.match(error, /prefers-color-scheme:dark/);
});

test('every theme has readable text, and pixel scenes accept every theme', async () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  for (const name of themeNames) {
    const t = themes[name];
    assert.ok(contrast(t.fg, t.bg) >= 4.5, `${name} fg`);
    assert.ok(contrast(t.muted, t.bg) >= 4.5, `${name} muted`);
    assert.ok(contrast(t.accent, t.bg) >= 3, `${name} accent`);
    for (const color of [t.bg, t.fg, t.muted, t.border, t.accent, t.snake, t.pixelBackground, ...t.levels])
      assert.match(color, /^#[0-9a-f]{6}$/, `${name} ${color}`);
  }
});

test('pixel scenes take a background color or transparency', async () => {
  const plain = await registry.render('laundry', {
    options: registry.options('laundry', new URLSearchParams('format=svg')),
  });
  const red = await registry.render('laundry', {
    options: registry.options('laundry', new URLSearchParams('format=svg&bg=ff0000')),
  });
  const clear = await registry.render('laundry', {
    options: registry.options('laundry', new URLSearchParams('format=svg&bg=transparent')),
  });
  assert.match(red.body as string, /<rect width="100%" height="100%" fill="#ff0000"\/>/);
  assert.match(plain.body as string, /<rect width="100%" height="100%"/);
  assert.doesNotMatch(clear.body as string, /<rect width="100%" height="100%"/);
  const gif = await registry.render('laundry', {
    options: registry.options('laundry', new URLSearchParams('format=gif&bg=transparent&frames=2')),
  });
  const bytes = gif.body as Uint8Array;
  const at = bytes.findIndex((b, i) => b === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04);
  assert.ok(at > 0);
  assert.equal(bytes[at + 3] & 1, 1, 'transparency flag');
  assert.equal((bytes[at + 3] >> 2) & 7, 2, 'a frame is cleared where the scene moves on');
  // A half-transparent backdrop has no single meaning in PNG/GIF, so it is refused.
  await assert.rejects(
    registry.render('laundry', {
      options: registry.options('laundry', new URLSearchParams('format=png&bg=11223380')),
    }),
    InputError,
  );
});

test('GIF encoder lets the page show through only when asked', () => {
  const frame = Uint32Array.of(0x00000000, 0xff0000ff, 0xff00ff00, 0x00000000);
  const transparent = encodeGif([frame], 2, 2, 10, { transparent: true });
  const gce = (bytes: Uint8Array) => {
    const i = bytes.findIndex((b, j) => b === 0x21 && bytes[j + 1] === 0xf9);
    return bytes[i + 3];
  };
  assert.equal(gce(transparent) & 1, 1);
  const opaque = encodeGif([Uint32Array.of(0xff000000, 0xff0000ff, 0xff00ff00, 0xffffffff)], 2, 2, 10);
  assert.equal(gce(opaque) & 1, 0);
  assert.throws(() => encodeGif([frame], 2, 2, 10), /must be opaque/);
  assert.throws(
    () => encodeGif([Uint32Array.of(0x80ff0000)], 1, 1, 10, { transparent: true }),
    /must be opaque/,
  );
});

test('error images reach README readers through GitHub image proxy', async () => {
  const camo = { headers: { 'user-agent': 'github-camo (876de43e)' } };
  const failed = await handle(request('/api/stats?username=a--b', camo), {});
  assert.equal(failed.status, 200);
  assert.equal(failed.headers.get('x-profileforge-status'), '400');
  assert.equal((await handle(request('/api/stats?username=a--b'), {})).status, 400);
  const shown = deliver(request('/api/stats', camo), imageError('Bad input', 400, undefined, 'dark'));
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('x-profileforge-status'), '400');
  assert.equal(shown.headers.get('cache-control'), 'no-store');
  assert.match(await shown.text(), new RegExp(themes.dark.bg));
  const browser = displayable(request('/api/stats'), imageError('Bad input', 400));
  assert.equal(browser.status, 400);
  const json = displayable(
    request('/health', camo),
    new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } }),
  );
  assert.equal(json.status, 503);
  const ok = new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } });
  assert.equal(displayable(request('/api/typing', camo), ok), ok);
});

test('error cards use the requested theme and wrap long messages inside the card', async () => {
  const dark = await imageError('x', 400, undefined, 'dracula').text();
  assert.match(dark, new RegExp(themes.dracula.bg));
  assert.match(await imageError('x', 400, undefined, 'nope').text(), new RegExp(themes.light.bg));
  const long = await imageError('word '.repeat(40), 400).text();
  const width = svgWidth(long);
  for (const m of long.matchAll(/<text x="(\d+)" y="\d+"[^>]*font-size="(\d+)"[^>]*>([^<]*)<\/text>/g))
    assert.ok(Number(m[1]) + textWidth(m[3], Number(m[2])) <= width, m[3]);
});

test('typing banner: lines, pause, scripts, emoji, right-to-left text and empty text', async () => {
  const single = await svgOf('typing', '');
  assert.match(single, /dur="4s"/);
  assert.match(await svgOf('typing', 'pause=2'), /dur="6s"/);
  const many = await svgOf('typing', 'lines=one;two;three&pause=1');
  assert.match(many, /dur="15s"/);
  // SMIL: key times start at 0 and increase; animations other than discrete ones end at 1.
  for (const m of many.matchAll(/<animate ([^>]*)keyTimes="([^"]+)"([^>]*)>/g)) {
    const times = m[2].split(';').map(Number);
    assert.equal(times[0], 0);
    if (!`${m[1]}${m[3]}`.includes('discrete')) assert.equal(times.at(-1), 1, m[0]);
    for (let i = 1; i < times.length; i++) assert.ok(times[i] > times[i - 1], m[2]);
  }
  for (const m of many.matchAll(/<animate [^>]*values="([^"]+)"[^>]*keyTimes="([^"]+)"/g))
    assert.equal(m[1].split(';').length, m[2].split(';').length);
  // Monospace: a Cyrillic or accented line is as wide as a Latin line of the same length.
  const width = (svg: string) => Number(/textLength="(\d+)"/.exec(svg)![1]);
  const latin = width(await svgOf('typing', 'text=Privet'));
  assert.equal(width(await svgOf('typing', `text=${encodeURIComponent('Привет')}`)), latin);
  assert.equal(width(await svgOf('typing', `text=${encodeURIComponent('Prívét')}`)), latin);
  // An emoji sequence counts as one wide character.
  const family = '\u{1F468}‍\u{1F469}‍\u{1F467}';
  assert.deepEqual(graphemes(`a${family}b`), ['a', family, 'b']);
  assert.ok(isWide(family));
  assert.equal(textWidth(family, 10), 10);
  // Right-to-left text is revealed from the right.
  assert.ok(isRightToLeft('مرحبا بالعالم'));
  assert.ok(isRightToLeft('  שלום'));
  assert.ok(!isRightToLeft('Hello مرحبا'));
  const rtl = await svgOf('typing', `text=${encodeURIComponent('مرحبا بالعالم')}&cursor=true`);
  assert.match(rtl, /<animate attributeName="x"[^>]*values="(\d+);/);
  assert.doesNotMatch(single, /attributeName="x"/);
  await assert.rejects(svgOf('typing', 'text=%20%20'), /text is empty/);
  await assert.rejects(svgOf('typing', 'lines=%3B%3B'), /non-empty line/);
  await assert.rejects(svgOf('typing', `lines=${'a;'.repeat(9)}`), /at most 8/);
  assert.doesNotMatch(await svgOf('typing', 'motion=false'), /<animate/);
});

/** The values of the first animation of an attribute, as numbers when they are. */
function animated(svg: string, attribute: string, from = 0): (number | string)[] | undefined {
  return new RegExp(`<animate attributeName="${attribute}" values="([^"]+)"`)
    .exec(svg.slice(from))?.[1]
    .split(';')
    .map((v) => (/^-?\d+$/.test(v) ? Number(v) : v));
}

test('typing shows one whole character more at each step, and the cursor follows them', async () => {
  const svg = await svgOf('typing', 'text=Hello&cursor=true');
  // Each character is its own element, hidden until its step: 5 steps over 3/4 of the 4 s loop.
  const steps = Array.from(
    svg.matchAll(
      /<tspan>([^<]+)<animate attributeName="visibility" values="hidden;visible" keyTimes="0;([.\d]+)" calcMode="discrete" dur="4s" repeatCount="indefinite"\/><\/tspan>/g,
    ),
    (m) => [m[1], Number(m[2])],
  );
  assert.deepEqual(steps, [
    ['H', 0.15],
    ['e', 0.3],
    ['l', 0.45],
    ['l', 0.6],
    ['o', 0.75],
  ]);
  assert.doesNotMatch(svg, /clipPath/);
  // The cursor stands 2 px after the estimated end of each typed character (exact for monospace Latin).
  const width = Number(/textLength="(\d+)"/.exec(svg)![1]);
  const ends = [1, 2, 3, 4, 5].map((k) => Math.round((k / 5) * width));
  assert.deepEqual(animated(svg, 'x'), [20, ...ends.map((end) => 20 + end + 2), 20 + width + 2]);
  // An emoji sequence or a letter with a combining accent is one character.
  const family = await svgOf('typing', `text=${encodeURIComponent('a\u{1F468}‍\u{1F469}‍\u{1F467}be\u0301')}`);
  assert.equal(family.match(/<tspan>/g)?.length, 4);
  // Without animation the line is one plain text element.
  assert.match(
    await svgOf('typing', 'text=Hello&motion=false'),
    /lengthAdjust="spacingAndGlyphs">Hello<\/text>/,
  );
});

test('typing shows each line only in its own slot, by the opacity of its group', async () => {
  const svg = await svgOf('typing', 'lines=First;Second;Third&cursor=true');
  // A line group must not animate visibility: a character's own visibility="visible" shows through a
  // hidden group in Chrome and WebKit, so every typed line would stay drawn under the next ones.
  assert.match(svg, /<tspan>F<animate attributeName="visibility"/);
  assert.doesNotMatch(svg, /<g[^>]*><animate attributeName="visibility"/);
  const groups = Array.from(
    svg.matchAll(/<g( opacity="0")?><animate attributeName="(\w+)" values="([^"]+)" keyTimes="([^"]+)"/g),
    (m) => [m[1] ?? '', m[2], m[3], m[4]],
  );
  assert.deepEqual(groups, [
    ['', 'opacity', '1;0', '0;.33333'],
    [' opacity="0"', 'opacity', '0;1;0', '0;.33333;.66667'],
    [' opacity="0"', 'opacity', '0;1;0', '0;.66667;1'],
  ]);
});

test('typing right-to-left text: Hebrew steps from the right, joining scripts are swept from the right', async () => {
  // Hebrew: whole characters in logical order; the browser places them right to left. The cursor
  // stands 4 px left of each typed character's estimated end, measured from the right edge.
  const hebrew = await svgOf('typing', `text=${encodeURIComponent('שלום עולם')}&cursor=true`);
  assert.equal(hebrew.match(/<tspan>/g)?.length, 9);
  const x = Number(/<text x="(\d+)"/.exec(hebrew)![1]),
    width = Number(/textLength="(\d+)"/.exec(hebrew)![1]),
    right = x + width;
  // Eight letters of 0.5 em and a space of 0.65.
  const typedEm = [0.5, 1, 1.5, 2, 2.65, 3.15, 3.65, 4.15, 4.65];
  const lefts = typedEm.map((em) => x + Math.round((1 - em / 4.65) * width));
  assert.deepEqual(animated(hebrew, 'x'), [right, ...lefts.map((left) => left - 4), x - 4]);
  // Arabic letters change shape with their neighbours, so the line is uncovered by a clip that grows
  // leftwards from the right edge, and the cursor glides with it.
  const arabic = await svgOf('typing', `text=${encodeURIComponent('مرحبا بالعالم')}&cursor=true`);
  assert.doesNotMatch(arabic, /<tspan>/);
  const ax = Number(/<text x="(\d+)"/.exec(arabic)![1]),
    aw = Number(/textLength="(\d+)"/.exec(arabic)![1]),
    ar = ax + aw;
  assert.match(arabic, new RegExp(`<clipPath id="typing"><rect x="${ar - 440}" `));
  assert.deepEqual(animated(arabic, 'width'), [0, aw + 4, 440]);
  assert.deepEqual(animated(arabic, 'x'), [ar, ar - aw - 4, ar - 440]);
  assert.deepEqual(animated(arabic, 'x', arabic.indexOf(`<rect x="${ar}`)), [ar, ax - 4, ax - 4]);
});

test('typing steps one element per character only in scripts drawn alike that way, and sweeps the rest', async () => {
  // Seen drawn alike one element per character and in one piece in Chrome, Firefox and WebKit.
  for (const text of [
    'Hello, world!',
    'Привет',
    'Γειά σου',
    'שלום עולם',
    'ދިވެހި',
    '你好，世界',
    'カタカナー',
    '한국어',
    'สวัสดี',
    'ພາສາລາວ',
    'ខ្មែរ',
    'བོད་ཡིག',
    'नमस्ते',
    'ক্ষমা',
    'ക്ഷേത്രം',
    'Hi 👋 👨‍👩‍👧 🇮🇹',
  ]) {
    const svg = await svgOf('typing', `text=${encodeURIComponent(text)}`);
    assert.match(svg, /<tspan>/, text);
    assert.doesNotMatch(svg, /clipPath/, text);
  }
  // Devanagari, Bengali and Malayalam conjuncts are one character each.
  for (const conjunct of ['क्ष', 'ক্ষ', 'ക്ഷ'])
    assert.equal(
      (await svgOf('typing', `text=${encodeURIComponent(conjunct)}`)).match(/<tspan>/g)?.length,
      1,
    );
  // Letters that join or combine across characters would be drawn apart, so the line is swept.
  for (const text of ['مرحبا', 'ಕನ್ನಡ', 'ਪ੍ਰਧਾਨ', 'ஸ்ரீ தமிழ்', 'ශ්‍රී ලංකා', 'မြန်မာ', 'తెలుగు', 'Hello ಕನ್ನಡ']) {
    const svg = await svgOf('typing', `text=${encodeURIComponent(text)}`);
    assert.doesNotMatch(svg, /<tspan>/, text);
    assert.match(svg, /<clipPath id="typing">/, text);
  }
});

test('typing collapses runs of spaces as SVG draws them, and scales right-to-left glyphs', async () => {
  assert.equal(
    await svgOf('typing', `text=${encodeURIComponent('a \t  b')}&cursor=true`),
    await svgOf('typing', 'text=a%20b&cursor=true'),
  );
  assert.equal(
    await svgOf('typing', `lines=${encodeURIComponent(' one   two ;  three')}`),
    await svgOf('typing', `lines=${encodeURIComponent('one two;three')}`),
  );
  // Firefox applies a spacing adjustment to right-to-left text from the wrong end; scaling is drawn
  // alike everywhere. Left-to-right text in a proportional font keeps its glyph shapes.
  for (const font of ['sans-serif', 'serif']) {
    for (const text of ['שלום עולם', 'Hello مرحبا world'])
      assert.match(
        await svgOf('typing', `text=${encodeURIComponent(text)}&font=${font}`),
        /lengthAdjust="spacingAndGlyphs"/,
        text,
      );
    assert.match(await svgOf('typing', `text=Hello&font=${font}`), /lengthAdjust="spacing"/);
  }
});

test('typing: the cursor follows each letter where a line of mixed directions draws it', async () => {
  // Which way each character runs, and the order from left to right, as Chrome, Firefox and WebKit draw them.
  const drawn = (text: string) => {
    const parts = graphemes(text),
      level = directions(parts);
    return [
      level.join(''),
      visualOrder(level)
        .map((i) => parts[i])
        .join(''),
    ];
  };
  assert.deepEqual(drawn('Hi, you 12'), ['0000000000', 'Hi, you 12']);
  assert.deepEqual(drawn('שלום'), ['1111', 'םולש']);
  assert.deepEqual(drawn('Hi שלום you'), ['00011110000', 'Hi םולש you']);
  // The space between two words of one run belongs to it; punctuation at the end follows the line.
  assert.deepEqual(drawn('שלום עולם!'), ['1111111110', 'םלוע םולש!']);
  assert.deepEqual(drawn('(שלום) ok'), ['011110000', '(םולש) ok']);
  // A number inside right-to-left text keeps its own direction, with its separators and signs.
  assert.deepEqual(drawn('שלום 12.5% עולם'), ['111112222211111', 'םלוע 12.5% םולש']);
  assert.deepEqual(drawn('a שלום $5'), ['001111122', 'a $5 םולש']);
  assert.deepEqual(drawn('a 12 שלום'), ['000001111', 'a 12 םולש']);
  assert.deepEqual(drawn('של 12:30'), ['11122222', '12:30 לש']);
  assert.deepEqual(drawn('של 2024-2025'), ['111222222222', '2024-2025 לש']);
  assert.deepEqual(drawn('של 1€°'), ['111222', '1€° לש']);
  assert.deepEqual(drawn('a 1-2 של'), ['00000011', 'a 1-2 לש']);
  // Thaana, as Arabic, keeps separators with a number, but neither signs nor a hyphen.
  assert.deepEqual(drawn('ދި 1.5'), ['11222', '1.5 ދި']);
  assert.deepEqual(drawn('ދި 1-5%'), ['112120', '5-1 ދި%']);
  // Brackets go with right-to-left text before them, unless they hold text that runs left to right.
  assert.deepEqual(drawn('של (לש)'), ['1111111', ')של( לש']);
  assert.deepEqual(drawn('של [12]'), ['1111221', ']12[ לש']);
  assert.deepEqual(drawn('של (a)'), ['110000', 'לש (a)']);
  assert.deepEqual(drawn('של ((ל) a)'), ['1100010000', 'לש ((ל) a)']);
  assert.deepEqual(drawn('ש () (ל)'), ['11111111', ')ל( )( ש']);
  assert.deepEqual(drawn('של (ל'), ['11111', 'ל( לש']);
  // Flags and letters in squares run left to right; other emoji follow the text around them.
  assert.deepEqual(drawn('ש 🇮🇱 ל'), ['10001', 'ש 🇮🇱 ל']);
  assert.deepEqual(drawn('ש 🆕 ל'), ['10001', 'ש 🆕 ל']);
  assert.deepEqual(drawn('ש 👋 ל'), ['11111', 'ל 👋 ש']);
  assert.deepEqual(drawn(''), ['', '']);

  // "ab", two Hebrew letters from the right, then "c": the cursor jumps to the far side of the run and back.
  const svg = await svgOf('typing', `text=${encodeURIComponent('abשלc')}&cursor=true`);
  const x = Number(/<text x="(\d+)"/.exec(svg)![1]),
    width = Number(/textLength="(\d+)"/.exec(svg)![1]),
    at = (em: number) => x + Math.round((em / 2.95) * width);
  const steps = [at(0.65) + 2, at(1.3) + 2, at(1.8) - 4, at(1.3) - 4, at(2.95) + 2];
  assert.deepEqual(animated(svg, 'x'), [x, ...steps, steps[4]]);
  // A line that begins with a right-to-left run: the cursor waits at the right edge of that run.
  const first = await svgOf('typing', `text=${encodeURIComponent('שלabc')}&cursor=true`);
  assert.equal(animated(first, 'x')![0], x + Math.round((1 / 2.95) * width));
});

test('typing fits a line to about its real width in scripts wider or narrower than Latin', async () => {
  // Widths in em measured in Chrome on Windows, in the monospace and the sans-serif font.
  const measured: [text: string, mono: number, sans: number][] = [
    ['বাংলাদেশের খবর', 7.56, 7.29],
    ['ਸਾਫਟਵੇਅਰ ਇੰਜੀਨੀਅਰ', 8.91, 8.64],
    ['കേരളത്തിലെ വാർത്ത', 12.67, 12.4],
    ['កម្ពុជាថ្ងៃនេះ', 5.5, 5.5],
    ['ဆော့ဖ်ဝဲ အင်ဂျင်နီယာ', 8.97, 8.69],
    ['भारत के समाचार', 7.12, 6.57],
    ['ગુજરાતી ભાષા', 5.98, 5.71],
    ['தமிழ்நாட்டு செய்தி', 10.77, 10.5],
    ['తెలుగు భాష', 5.71, 5.43],
    ['ಕನ್ನಡ ಭಾಷೆ', 5.8, 5.52],
    ['සිංහල භාෂාව', 7, 6.73],
    ['ଓଡ଼ିଆ ଭାଷା', 4.6, 4.33],
    ['ሰላም ዓለም', 4.91, 4.64],
    ['བཀྲ་ཤིས་བདེ་ལེགས།', 4.4, 4.4],
    ['مرحبا بالعالم', 4.29, 4.01],
    ['שלום עולם', 4.05, 4.12],
  ];
  for (const [text, mono, sans] of measured)
    for (const [font, em] of [
      ['monospace', mono],
      ['sans-serif', sans],
    ] as const) {
      const svg = await svgOf('typing', `text=${encodeURIComponent(text)}&font=${font}&size=40&width=1200`);
      const ratio = Number(/textLength="(\d+)"/.exec(svg)![1]) / 40 / em;
      // Monospace fonts differ most in Arabic: it is narrow in some and one cell a letter in others.
      const most = font === 'monospace' && text.startsWith('م') ? 1.5 : 1.35;
      assert.ok(ratio > 0.8 && ratio < most, `${text}, ${font}: ${ratio.toFixed(2)} of its real width`);
      // Scaling makes up the rest: with spacing, letters would overlap or stand apart.
      assert.match(svg, /lengthAdjust="spacingAndGlyphs"/, text);
    }
  assert.match(
    await svgOf('typing', `text=${encodeURIComponent('สวัสดี')}&font=serif`),
    /lengthAdjust="spacingAndGlyphs"/,
  );
  // The other cards measure text by the same estimate.
  assert.ok(textWidth('കേരളത്തിലെ വാർത്ത', 10) > 95);
  // Scripts that bear spacing keep the shape of their letters.
  for (const text of ['Hello', 'Привет', 'Γειά', '你好', 'こんにちは', '안녕', 'Hi 👋 5%'])
    assert.match(
      await svgOf('typing', `text=${encodeURIComponent(text)}&font=serif`),
      /lengthAdjust="spacing"/,
      text,
    );
});

test('typing with repeat=false types once and keeps the last line', async () => {
  const once = await svgOf('typing', 'lines=Hi;There&repeat=false&cursor=true');
  // Only the cursors still blink for ever; every other animation plays once and keeps its last value.
  const animations = once.match(/<animate [^>]*>/g)!;
  const blinks = animations.filter((a) => a.includes('values="1;0" dur="1s"'));
  assert.equal(blinks.length, 2);
  for (const a of animations.filter((a) => !blinks.includes(a))) {
    assert.match(a, /fill="freeze"/);
    assert.doesNotMatch(a, /repeatCount/);
  }
  // The first line hides when the second starts; the second stays.
  const lineOpacity = (svg: string) =>
    Array.from(
      svg.matchAll(/<g(?: opacity="0")?><animate attributeName="opacity" values="([^"]+)"/g),
      (m) => m[1],
    );
  assert.deepEqual(lineOpacity(once), ['1;0', '0;1']);
  // Readers who ask for reduced motion see the line the others end on.
  assert.match(once, /<g class="pf-typing-static"><text [^>]*>There<\/text>/);
  // By default the banner starts again, so the last line hides at the end of the loop.
  const repeating = await svgOf('typing', 'lines=Hi;There&cursor=true');
  assert.deepEqual(lineOpacity(repeating), ['1;0', '0;1;0']);
  assert.doesNotMatch(repeating, /fill="freeze"/);
  assert.match(repeating, /<g class="pf-typing-static"><text [^>]*>Hi<\/text>/);
});

test('fitting text never splits a character and keeps short text unchanged', () => {
  assert.deepEqual(fitText('short', 12, 200), { text: 'short', size: 12 });
  const family = '\u{1F468}‍\u{1F469}‍\u{1F467}';
  const fit = fitText(`${family.repeat(30)}`, 12, 100, 10);
  assert.ok(fit.text.endsWith('…'));
  assert.ok(graphemes(fit.text.slice(0, -1)).every((g) => g === family));
  assert.ok(textWidth(fit.text, fit.size) <= 100);
});

test('calendar summary is validated as all or nothing', () => {
  const base = { login: 'x', total: 1, days: [{ date: '2026-01-01', count: 1, level: 4 as const }] };
  assert.deepEqual(validateCalendar(base, 'x').summary, undefined);
  const summary = { commits: 1, pullRequests: 2, issues: 3, reviews: 4, private: 5 };
  assert.deepEqual(validateCalendar({ ...base, summary }, 'x').summary, summary);
  for (const bad of [{ ...summary, commits: -1 }, { ...summary, issues: 1.5 }, { commits: 1 }, null])
    assert.throws(() => validateCalendar({ ...base, summary: bad as never }, 'x'), DataError);
});

test('gallery script parses, and the gallery offers every theme and new parameter', async () => {
  assert.doesNotThrow(() => new Function(galleryClientScript));
  const html = await (await handle(request('/'), { provider, defaultUsername: 'octo-cat' })).text();
  for (const name of [...themeNames, 'auto'])
    assert.ok(html.includes(`>${name}<`) || html.includes(`value="${name}"`), name);
  for (const name of ['show', 'locale', 'levels', 'hide_title', 'pause', 'lines', 'bg'])
    assert.ok(html.includes(`data-param="${name}"`), name);
  assert.ok(html.includes('octo-cat'));
  const none = await (await handle(request('/'), { provider })).text();
  assert.match(none, /<input id="username" value=""/, 'no built-in username');
});

test('the gallery takes theme and locale spelled as images take them, and shows the canonical spelling', async () => {
  // Its controls hold one spelling each, so other spellings go to the address with that spelling.
  const goes = async (query: string, init?: RequestInit) => {
    const response = await handle(request(`/${query}`, init));
    return response.status === 302 ? response.headers.get('location') : response.status;
  };
  assert.equal(
    await goes('?theme=Dark&locale=zh_cn&username=octocat'),
    '/?theme=dark&locale=zh-CN&username=octocat',
  );
  assert.equal(await goes('?locale=zh'), '/?locale=zh-CN');
  assert.equal(await goes('?locale=cn'), '/?locale=zh-CN');
  assert.equal(await goes('?locale=zh-Hant'), '/?locale=zh-TW');
  assert.equal(await goes('?locale=pt'), '/?locale=pt-BR');
  assert.equal(await goes('?theme=AUTO&v=2'), '/?theme=auto&v=2');
  assert.equal(await goes('?locale=zh', { method: 'HEAD' }), '/?locale=zh-CN');
  // A value no image takes is left out, so the address says what the gallery shows.
  assert.equal(await goes('?locale=klingon&theme=nord'), '/?theme=nord');
  assert.equal(await goes('?theme=neon'), '/');
  // The canonical spelling, or none, is the gallery itself.
  for (const query of ['', '?theme=dark&locale=zh-CN', '?username=octocat&locale=pt-BR'])
    assert.equal(await goes(query), 200, query);
  const viaWorker = await worker.fetch(
    request('/?locale=zh_TW'),
    { ASSETS: { fetch: async () => new Response('') } },
    {
      waitUntil() {},
    },
  );
  assert.equal(viaWorker.headers.get('location'), '/?locale=zh-TW');
  assert.equal(viaWorker.headers.get('cache-control'), 'no-store');
});

test('registry rejects malformed new parameter kinds', () => {
  const base: Component = {
    id: 'kinds',
    title: 'Kinds',
    formats: ['svg'],
    requiresProfile: false,
    render: () => ({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
  };
  const bad = [
    { c: { type: 'color', label: 'C', default: 'FFF' } },
    { c: { type: 'color', label: 'C', default: 'red' } },
    { s: { type: 'set', label: 'S', default: 'b,a', values: ['a', 'b'] } },
    { s: { type: 'set', label: 'S', default: '', values: ['A'] } },
    { s: { type: 'set', label: 'S', default: '', values: [] } },
    { g: { type: 'boolean', label: 'G', default: false, group: 'other' } },
    { f: { type: 'boolean', label: 'F', default: false, formats: ['jpeg'] } },
    { f: { type: 'boolean', label: 'F', default: false, formats: [] } },
  ];
  for (const parameters of bad)
    assert.throws(
      () => new Registry().register({ ...base, parameters } as unknown as Component),
      JSON.stringify(parameters),
    );
  const good = new Registry().register({
    ...base,
    parameters: {
      c: { type: 'color', label: 'C', default: 'ffffff' },
      s: { type: 'set', label: 'S', default: 'a,b', values: ['a', 'b'], group: 'content' },
      f: { type: 'boolean', label: 'F', default: false, formats: ['svg'] },
    },
  });
  assert.ok(resolveImage(new URL('https://forge.test/api/kinds?s=b'), { registry: good }));
});

test('CLI accepts bare and negated booleans, dash values and folders, and refuses a mismatched extension', () => {
  const render = (args: string[]) => {
    const invocation = parseInvocation(registry, args);
    assert.equal(invocation.kind, 'render');
    return invocation as Extract<typeof invocation, { kind: 'render' }>;
  };
  assert.equal(render(['typing', '--cursor']).options.params?.cursor, true);
  assert.equal(render(['typing', '--no-motion']).options.params?.motion, false);
  assert.equal(render(['typing', '--motion', 'false']).options.params?.motion, false);
  assert.equal(render(['typing', '--text', '-dash']).options.params?.text, '-dash');
  assert.equal(render(['typing', '--out', 'images/']).out, 'images/typing.svg');
  assert.equal(render(['balote', '--format', 'gif', '--out', 'x.GIF']).out, 'x.GIF');
  // The advice names a format the image has.
  assert.throws(
    () => parseInvocation(registry, ['typing', '--out', 'x.png']),
    /typing makes only svg; end it in \.svg/,
  );
  assert.throws(() => parseInvocation(registry, ['balote', '--out', 'x.gif']), /pass --format gif/);
  assert.throws(() => parseInvocation(registry, ['typing', '--text']), InputError);
  assert.throws(() => parseInvocation(registry, ['typing', '--nope', '1']), InputError);
  assert.throws(() => parseInvocation(registry, ['typing', '--no-text']), InputError);
});

test('an empty calendar says so on the snake, and a bad cache namespace keeps health readable', async () => {
  const empty: DataProvider = {
    ...provider,
    calendar: async () => ({ login: 'Octo-Cat', total: 0, days: [] }),
  };
  assert.ok(texts(await svgOf('snake', 'username=octo-cat', empty)).includes(messages('en').noDays));
  const env = {
    CACHE_NAMESPACE: 'invalid space',
    ASSETS: { fetch: async () => new Response('', { status: 404 }) },
  };
  const ctx = { waitUntil() {} };
  const health = await worker.fetch(request('/health'), env, ctx);
  assert.equal(health.status, 503);
  assert.equal(((await health.json()) as { ok: boolean }).ok, false);
  const image = await worker.fetch(request('/api/typing'), env, ctx);
  assert.equal(image.status, 503);
  assert.equal(image.headers.get('content-type'), 'image/svg+xml');
});

test('health names the deployed Worker version when the runtime provides it', async () => {
  const ctx = { waitUntil() {} };
  const assets = { fetch: async () => new Response('', { status: 404 }) };
  const health = async (env: Parameters<typeof worker.fetch>[1]) =>
    (await (await worker.fetch(request('/health'), env, ctx)).json()) as Record<string, unknown>;
  const deployed = await health({
    ASSETS: assets,
    VERSION_METADATA: { id: '3f2a9c1e-0b7d-4c55-9e10-2d4b6a8f1c33' },
  });
  assert.equal(deployed.versionId, '3f2a9c1e-0b7d-4c55-9e10-2d4b6a8f1c33');
  assert.equal(deployed.ok, true);
  // Without the binding (Node, or a Worker without version_metadata) the field is left out.
  assert.ok(!('versionId' in (await health({ ASSETS: assets }))));
  assert.ok(!('versionId' in ((await (await handle(request('/health'), {})).json()) as object)));
});

test('choices match regardless of case and share the canonical cache key', () => {
  const c = registry.get('languages')!;
  const a = registry.options(
    'languages',
    new URLSearchParams('username=octo-cat&theme=Dark&layout=COMPACT&locale=zh-cn&hide_title=TRUE'),
  );
  const b = registry.options(
    'languages',
    new URLSearchParams('username=octo-cat&theme=dark&layout=compact&locale=zh-CN&hide_title=true'),
  );
  assert.equal(a.theme, 'dark');
  assert.equal(a.params?.locale, 'zh-CN');
  assert.equal(canonicalParams(c, a).toString(), canonicalParams(c, b).toString());
  assert.equal(registry.options('balote', new URLSearchParams('format=GIF')).format, 'gif');
  assert.throws(
    () => registry.options('languages', new URLSearchParams('username=x&layout=wide')),
    InputError,
  );
});

test('language matching prefers the same region, and ignores names an object inherits', () => {
  assert.equal(matchLanguage('pt-PT', ['pt-BR', 'pt-PT']), 'pt-PT');
  assert.equal(matchLanguage('pt', ['pt-BR', 'pt-PT']), 'pt-BR');
  assert.equal(matchLanguage('en-GB', ['en', 'en-GB']), 'en-GB');
  assert.equal(matchLanguage('en-US', ['en', 'en-GB']), 'en');
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty'])
    assert.equal(matchLanguage(name, ['en', 'zh-CN']), undefined, name);
});

test('language matching works out a published list once, with the same results as before', () => {
  // The matching of 0.4.5, which maximized every declared tag on every request.
  function before(raw: string, values: readonly string[]): string | undefined {
    const tag = raw.trim().replaceAll('_', '-');
    if (!tag || tag.length > 64) return undefined;
    const maximized = (value: string) => {
      try {
        return new Intl.Locale(value).maximize();
      } catch {
        return undefined;
      }
    };
    const aliases: Record<string, string> = { cn: 'zh-CN', kr: 'ko', jp: 'ja' };
    const alias = tag.toLowerCase();
    const wanted = maximized(Object.hasOwn(aliases, alias) ? aliases[alias] : tag);
    if (!wanted) return undefined;
    const same = values.flatMap((value) => {
      const locale = maximized(value);
      return locale?.language === wanted.language && locale.script === wanted.script
        ? [{ value, locale }]
        : [];
    });
    return (same.find(({ locale }) => locale.region === wanted.region) ?? same[0])?.value;
  }
  const published = registry.get('stats')!.parameters!.locale;
  assert.ok(published.type === 'enum' && Object.isFrozen(published.values));
  const lists = [
    published.values,
    Object.freeze(['en', 'en-GB', 'pt-PT', 'pt-BR', 'zh-Hant-HK', 'zh-Hans', 'sr-Latn', 'sr-Cyrl', 'und']),
    Object.freeze(['de', 'not a tag', 'x-private', 'es-419']),
    ['fr', 'zh-TW'], // Not frozen: worked out on each call.
  ];
  const inputs = [' zh ', 'zh--CN', 'en-', '-en', 'en-US-u-nu-arab', 'zh-CN-x-a', 'i-klingon', 'art-lojban'];
  inputs.push('x-private', 'a'.repeat(65), '__proto__', 'en;de', 'sgn-BE-FR', 'zh-Hant-CN', '419', 'root');
  for (const language of ['zh', 'ZH', 'en', 'pt', 'ja', 'jp', 'ko', 'kr', 'cn', 'de', 'es', 'sr', 'az', 'pa'])
    for (const script of ['', 'Hans', 'hant', 'Latn', 'Cyrl', 'Arab'])
      for (const region of ['', 'CN', 'tw', 'HK', 'SG', 'US', 'GB', 'PT', 'BR', 'AT', '419', 'XK'])
        for (const separator of ['-', '_'])
          inputs.push([language, script, region].filter(Boolean).join(separator));
  for (const language of [
    'fr',
    'it',
    'ru',
    'ar',
    'he',
    'iw',
    'nb',
    'no',
    'tl',
    'fil',
    'und',
    'qaa',
    'xx',
    '',
  ])
    inputs.push(language, `${language}-US`, `${language}_419`);
  for (const values of lists)
    for (const input of inputs)
      assert.equal(matchLanguage(input, values), before(input, values), `${input} in ${values.join(',')}`);
  // After the first request on a published list, a request maximizes only its own tag.
  const maximize = Intl.Locale.prototype.maximize;
  let calls = 0;
  Intl.Locale.prototype.maximize = function (this: Intl.Locale) {
    calls++;
    return maximize.call(this);
  };
  try {
    for (const input of ['zh', 'zh_HK', 'pt', 'en-US', 'nl']) matchLanguage(input, published.values);
    assert.equal(calls, 5);
  } finally {
    Intl.Locale.prototype.maximize = maximize;
  }
});

test('locale takes other spellings and regions of a language, with one cache key', () => {
  const c = registry.get('stats')!;
  const pick = (locale: string) =>
    registry.options('stats', new URLSearchParams({ username: 'octo-cat', locale }));
  const expected: Record<string, string> = {
    zh: 'zh-CN',
    zh_CN: 'zh-CN',
    'zh-hans': 'zh-CN',
    'zh-SG': 'zh-CN',
    'zh-Hant': 'zh-TW',
    'zh-HK': 'zh-TW',
    zh_tw: 'zh-TW',
    pt: 'pt-BR',
    'pt-PT': 'pt-BR',
    'en-US': 'en',
    'en-GB': 'en',
    'ja-JP': 'ja',
    'de-AT': 'de',
    // As github-readme-stats writes them.
    cn: 'zh-CN',
    kr: 'ko',
    'pt-br': 'pt-BR',
  };
  const canonical = (locale: string) => canonicalParams(c, pick(locale)).toString();
  for (const [given, locale] of Object.entries(expected)) {
    assert.equal(pick(given).params?.locale, locale, given);
    assert.equal(canonical(given), canonical(locale), given);
  }
  // A language without cards, or no language at all, is refused with the choices.
  for (const given of ['nl', 'klingon', 'sr-Latn', 'zh-', '', 'en;de'])
    assert.throws(() => pick(given), /locale must be en, zh-CN, .* or ru/, given);
  // A list of choices declared as language tags must use their canonical spelling.
  const component = (values: string[]): Component => ({
    id: 'langs',
    title: 'Languages',
    formats: ['svg'],
    requiresProfile: false,
    parameters: {
      lang: { type: 'enum', label: 'Language', default: values[0], values, match: 'language' },
    },
    render: () => ({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }),
  });
  assert.doesNotThrow(() => new Registry().register(component(['en', 'pt-BR'])));
  assert.throws(() => new Registry().register(component(['en', 'pt_br'])), /Invalid enum schema/);
  // The manifest and the gallery see how the list matches.
  const published = new Registry().register(component(['en', 'pt-BR'])).get('langs')!.parameters!.lang;
  assert.ok(published.type === 'enum' && published.match === 'language');
});

test('a value outside a list says which values work', () => {
  const message = (id: string, query: string) => {
    try {
      registry.options(id, new URLSearchParams(query));
    } catch (error) {
      return (error as Error).message;
    }
    assert.fail(`${id}?${query} was accepted`);
  };
  assert.match(message('stats', 'username=x&theme=nope'), /^theme must be light, dark, .*solarized or auto$/);
  assert.equal(message('stats', 'username=x&format=png'), 'format must be svg');
  assert.equal(message('balote', 'format=webp'), 'format must be png, gif or svg');
  assert.equal(message('languages', 'username=x&layout=wide'), 'layout must be list or compact');
  assert.match(
    message('stats', 'username=x&show=stars,foo'),
    /^Invalid show value: foo; use contributions, .* or followers$/,
  );
});

test('options a component does not use are ignored, whatever their value', () => {
  // username on a component without profile data, and a repeated GIF-only option on a PNG.
  assert.equal(registry.options('typing', new URLSearchParams('username=bad--name')).username, undefined);
  assert.doesNotThrow(() => registry.options('balote', new URLSearchParams('format=png&frames=2&frames=3')));
  assert.throws(
    () => registry.options('balote', new URLSearchParams('format=gif&frames=2&frames=3')),
    /Duplicate parameter: frames/,
  );
  assert.throws(() => registry.options('stats', new URLSearchParams('username=bad--name')), /username/);
});

test('error cards follow the theme in any case', async () => {
  assert.match(await imageError('x', 400, undefined, 'DARK').text(), new RegExp(themes.dark.bg));
  assert.match(await imageError('x', 400, undefined, ' Dracula ').text(), new RegExp(themes.dracula.bg));
});

test('theme=auto renames ids in tags only, including SMIL references, never in text', async () => {
  const text = 'see url(#typing) and href="#typing" here';
  const out = await registry.render('typing', {
    options: registry.options('typing', new URLSearchParams({ theme: 'auto', text: text.slice(0, 40) })),
  });
  const body = String(out.body);
  assert.ok(!body.includes('pf-dark-typing) and'), 'text in the dark copy is left as written');
  const merged = mergeColorSchemes(
    '<svg width="1"><rect id="a"/><animate begin="a.end; 1s" href="#a"/><text>url(#a) a.end</text></svg>',
    '<svg width="1"><rect id="a"/><animate begin="a.end; 1s" href="#a"/><text>url(#a) a.end</text></svg>',
  );
  const dark = merged.slice(merged.indexOf('pf-scheme-dark">'));
  assert.match(dark, /<rect id="pf-dark-a"\/>/);
  assert.match(dark, /begin="pf-dark-a\.end; 1s" href="#pf-dark-a"/);
  assert.match(dark, /<text>url\(#a\) a\.end<\/text>/);
});

test('enum choices may not differ only in case', () => {
  const component: Component = {
    id: 'case-fixture',
    title: 'Case fixture',
    formats: ['svg'],
    requiresProfile: false,
    parameters: { mode: { type: 'enum', label: 'Mode', default: 'A', values: ['A', 'a'] } },
    render: () => ({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
  };
  assert.throws(() => new Registry().register(component), /Invalid enum schema: mode/);
});

test('theme=auto on a pre-built scene explains what to write instead', async () => {
  const res = await handle(new Request('https://forge.test/api/balote?theme=auto&format=svg'), {
    assets: { fetch: async () => new Response('') },
  });
  assert.equal(res.status, 422);
  const body = await res.text();
  assert.match(body, /theme=light and theme=dark in a &lt;picture&gt;/);
  assert.ok(!body.includes('<picture>'));
});

test('theme=auto messages suggest a <picture> only where its files exist', async () => {
  const runtime = { assets: { fetch: async () => new Response('') } };
  const message = async (query: string) =>
    /ProfileForge error: ([^<]*)/.exec(
      await (await handle(new Request(`https://forge.test/api/balote?${query}`), runtime)).text(),
    )?.[1];
  assert.match(
    (await message('theme=auto')) ?? '',
    /for PNG or GIF use theme=light and theme=dark in a &lt;picture&gt;/,
  );
  assert.match((await message('theme=auto&format=svg')) ?? '', /&lt;picture&gt;/);
  assert.match((await message('theme=auto&format=svg&seed=7')) ?? '', /Custom pixel rendering is disabled/);
});
