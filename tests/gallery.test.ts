import test from 'node:test';
import assert from 'node:assert/strict';
import { Registry, registry, themes, themeNames } from '../src/index.ts';
import { gallery } from '../src/api/gallery.ts';
import type { GalleryConfiguration } from '../src/api/gallery.ts';
import { handle } from '../src/api/handler.ts';
import { localeNames } from '../src/components/kit.ts';
import { escapeXml } from '../src/renderers/svg.ts';
import type { Component, DataProvider, ParameterSpec } from '../src/core/types.ts';
import { extensionFixture } from './fixtures/extension.ts';

const repository = 'https://github.com/Kukutx/github-profile-forge';
/** The deployments the page has to explain: without a GitHub token, the public instance, and a self-hosted server. */
const launch: GalleryConfiguration = { customPixels: false, profileAvailable: false };
const configured: GalleryConfiguration = { customPixels: false, profileAvailable: true };
const selfHosted: GalleryConfiguration = { customPixels: true, profileAvailable: true };
const deployments = [launch, configured, selfHosted];

const blank = { contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' };
const component = (id: string, extra: Partial<Component> = {}): Component => ({
  id,
  title: `Title of ${id}`,
  formats: ['svg'],
  requiresProfile: false,
  render: () => blank,
  ...extra,
});
const registryOf = (...components: Component[]) => components.reduce((r, c) => r.register(c), new Registry());
const builtIns = registry.list();

type Attributes = Map<string, string>;
const entities: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const decode = (text: string) =>
  text.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => entities[name]);
/** Attributes of one opening tag, decoded; a bare attribute maps to ''. Escaped values never contain a quote or `>`. */
function attributes(tag: string): Attributes {
  const out: Attributes = new Map();
  for (const m of tag.matchAll(/\s([a-z][a-z-]*)(?:="([^"]*)")?/g)) out.set(m[1], decode(m[2] ?? ''));
  return out;
}
const elements = (html: string, names: string) =>
  Array.from(html.matchAll(new RegExp(`<(?:${names})\\b[^>]*>`, 'g')), (m) => attributes(m[0]));
function card(html: string, id: string): string {
  const match = new RegExp(`<article data-component="${id}"[^>]*>.*?</article>`, 's').exec(html);
  assert.ok(match, `card ${id}`);
  return match[0];
}
const articleOf = (html: string, id: string) => attributes(/<article[^>]*>/.exec(card(html, id))![0]);
/** The page's only script, and the markup around it. */
function scriptOf(html: string): { script: string; markup: string } {
  const start = html.indexOf('<script>'),
    end = html.indexOf('</script>');
  assert.ok(start > 0 && end > start, 'inline script');
  return {
    script: html.slice(start + '<script>'.length, end),
    markup: html.slice(0, start) + html.slice(end),
  };
}
const sectionIds = (html: string) =>
  Array.from(html.matchAll(/<section class="category" id="cat-([^"]+)"/g), (m) => m[1]);
function section(html: string, category: string): string {
  const match = new RegExp(`<section class="category" id="cat-${category}".*?</section>`, 's').exec(html);
  assert.ok(match, `section ${category}`);
  return match[0];
}

test('gallery keeps its Content-Security-Policy and loads nothing from outside its origin', async () => {
  const response = await handle(new Request('https://profile-forge.test/'));
  assert.equal(
    response.headers.get('content-security-policy'),
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  assert.equal(await response.text(), gallery(registry, launch));
  for (const deployment of deployments) {
    const html = gallery(registry, deployment);
    assert.equal(html.match(/<script\b/g)?.length, 1);
    assert.equal(html.match(/<style\b/g)?.length, 1);
    // Nothing the policy would block: no external or data: resource, no inline handler, no image source in markup.
    const refused =
      /<(?:link|iframe|object|embed|base|meta[^>]+http-equiv)\b|@import|url\(|data:|javascript:|<[^>]+\s(?:on[a-z]+|src|srcset|action|formaction|poster)=/i;
    assert.equal(refused.exec(scriptOf(html).markup)?.[0], undefined);
    const links = elements(html, '[a-z0-9]+')
      .map((a) => a.get('href'))
      .filter((href) => href !== undefined);
    for (const href of links)
      assert.ok(
        /^[/#](?!\/)/.test(href) ||
          href === 'https://pixelplays.games/' ||
          href === repository ||
          href.startsWith(`${repository}#`) ||
          href.startsWith(`${repository}/`),
        href,
      );
    assert.ok(links.some((href) => href === repository));
    assert.ok(html.includes('<a href="https://pixelplays.games/">Pixel Plays</a> (MIT)'));
    assert.ok(html.includes('<a href="/api/manifest">'));
  }
});

test('the page script does not depend on the deployment and writes generated text as text only', () => {
  const scripts = new Set(deployments.map((deployment) => scriptOf(gallery(registry, deployment)).script));
  assert.equal(scripts.size, 1);
  const [script] = scripts;
  assert.ok(script);
  // Parsed, not run: a syntax error would leave every card without a preview or a snippet.
  assert.doesNotThrow(() => new Function(script));
  assert.doesNotMatch(
    script,
    /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|<\/script|<!--/i,
  );
});

function assertControl(html: string, c: Component, name: string, spec: ParameterSpec) {
  const own = card(html, c.id),
    id = `f-${c.id}.${name}`,
    where = `${c.id}.${name}`;
  const found = elements(own, 'input|select|fieldset').filter((a) => a.get('data-param') === name);
  assert.equal(found.length, 1, where);
  const [control] = found;
  assert.equal(control.get('id'), id, where);
  // The page script leaves a value equal to this one out of the address.
  assert.equal(control.get('data-default'), String(spec.default), where);
  if (spec.type === 'set') assert.ok(own.includes(`<legend>${escapeXml(spec.label)}</legend>`), where);
  else assert.ok(own.includes(`<label for="${id}">${escapeXml(spec.label)}</label>`), `${where} label`);
  switch (spec.type) {
    case 'integer':
      assert.deepEqual(
        ['type', 'min', 'max', 'step', 'value'].map((key) => control.get(key)),
        ['number', String(spec.min), String(spec.max), '1', String(spec.default)],
        where,
      );
      assert.ok(control.has('required'), where);
      break;
    case 'boolean':
      assert.deepEqual([control.get('type'), control.has('checked')], ['checkbox', spec.default], where);
      break;
    case 'enum': {
      const options = new RegExp(`<select id="${id}"[^>]*>(.*?)</select>`, 's').exec(own)?.[1];
      assert.ok(options !== undefined, where);
      const listed = [...options.matchAll(/<option value="([^"]*)"( selected)?>([^<]*)<\/option>/g)];
      const names = name === 'locale' ? localeNames : {};
      assert.deepEqual(
        listed.map((m) => decode(m[1])),
        [...spec.values],
        where,
      );
      assert.deepEqual(
        listed.map((m) => decode(m[3])),
        spec.values.map((v) => names[v] ?? v),
        where,
      );
      assert.deepEqual(
        listed.filter((m) => m[2]).map((m) => decode(m[1])),
        [spec.default],
        where,
      );
      break;
    }
    case 'color': {
      assert.deepEqual(
        [control.get('type'), control.get('data-type'), control.get('value')],
        ['text', 'color', spec.default],
        where,
      );
      const accepts = new RegExp(`^(?:${control.get('pattern')})$`, 'v');
      for (const given of ['09d', '#09d', '0969da', '#0969dacc', 'transparent'])
        assert.ok(accepts.test(given), `${where} ${given}`);
      for (const given of ['blue', '#09', '0969d', 'url(x)'])
        assert.ok(!accepts.test(given), `${where} ${given}`);
      break;
    }
    case 'set': {
      const fieldset = own.slice(own.indexOf(`<fieldset class="field wide" id="${id}"`));
      const boxes = elements(fieldset.slice(0, fieldset.indexOf('</fieldset>')), 'input');
      assert.deepEqual(
        boxes.map((box) => box.get('value')),
        [...spec.values],
        where,
      );
      assert.equal(
        boxes
          .filter((box) => box.has('checked'))
          .map((box) => box.get('value'))
          .join(),
        spec.default,
        where,
      );
      break;
    }
    case 'string':
      assert.deepEqual(
        [control.get('type'), control.get('maxlength'), control.get('value'), control.get('data-pattern')],
        ['text', String(spec.maxLength), spec.default, spec.pattern],
        where,
      );
      // A pattern attribute is anchored and compiled with the v flag; the server does neither.
      assert.ok(!control.has('pattern'), where);
  }
}
test('every declared parameter becomes exactly one labelled control carrying its declaration', () => {
  const declared = registryOf(
    ...builtIns,
    extensionFixture(),
    component('patterns', {
      parameters: {
        anywhere: { type: 'string', label: 'Found anywhere', default: 'abc', maxLength: 16, pattern: 'b' },
        optional: { type: 'string', label: 'May be empty', default: '', maxLength: 16, pattern: '^[a-z]*$' },
        free: { type: 'string', label: 'Free text', default: 'Hello, world!', maxLength: 16 },
        signed: { type: 'integer', label: 'Signed', default: -3, min: -9, max: -1 },
        tint: { type: 'color', label: 'Tint', default: '0969da' },
        rows: { type: 'set', label: 'Rows', default: 'a,c_d', values: ['a', 'b', 'c_d'] },
      },
    }),
  );
  for (const deployment of deployments) {
    const html = gallery(declared, deployment);
    for (const c of declared.list()) {
      const parameters = Object.entries(c.parameters ?? {});
      for (const [name, spec] of parameters) assertControl(html, c, name, spec);
      assert.deepEqual(
        elements(card(html, c.id), 'input|select|fieldset')
          .map((a) => a.get('data-param'))
          .filter((name) => name !== undefined)
          .sort(),
        ['format', ...parameters.map(([name]) => name)].sort(),
        c.id,
      );
    }
    const ids = elements(html, '[a-z0-9]+')
      .map((a) => a.get('id'))
      .filter((id) => id !== undefined);
    assert.equal(new Set(ids).size, ids.length, 'element ids are unique');
    // Every field a visitor can see has a name; the single-format field is hidden and needs none.
    for (const field of elements(html, 'input|select'))
      if (field.get('type') === 'color') assert.ok(field.get('aria-label'));
      else if (field.get('type') !== 'hidden')
        assert.ok(html.includes(`<label for="${escapeXml(field.get('id')!)}">`), `label ${field.get('id')}`);
  }
});

test('style options stay folded away, and the other options are open', () => {
  const html = gallery(registry, selfHosted);
  for (const c of builtIns) {
    const own = card(html, c.id),
      style = /<details class="style"><summary>Style<\/summary>.*?<\/details>/s.exec(own)?.[0] ?? '';
    assert.ok(own.includes('<details class="options" open><summary>Options</summary>'), c.id);
    for (const [name, spec] of Object.entries(c.parameters ?? {}))
      assert.equal(style.includes(`data-param="${name}"`), spec.group === 'style', `${c.id}.${name}`);
  }
});

test('format is a choice only where a component offers one, starting on its preview format', () => {
  const formats = registryOf(
    component('single'),
    component('preview', { formats: ['png', 'gif', 'svg'], defaultFormat: 'png', previewFormat: 'gif' }),
    component('fallback', { formats: ['svg', 'png'], defaultFormat: 'png' }),
    component('first', { formats: ['gif', 'png'] }),
  );
  const html = gallery(formats, selfHosted);
  const format = (id: string) =>
    elements(card(html, id), 'input|select').filter((a) => a.get('data-param') === 'format');
  assert.deepEqual(
    [...format('single')[0]],
    [
      ['type', 'hidden'],
      ['data-param', 'format'],
      ['value', 'svg'],
    ],
  );
  for (const [id, listed, selected] of [
    ['preview', 'png,gif,svg', 'gif'],
    ['fallback', 'svg,png', 'png'],
    ['first', 'gif,png', 'gif'],
  ]) {
    assert.equal(format(id).length, 1);
    assert.equal(format(id)[0].get('id'), `f-${id}.format`);
    const options = [
      ...card(html, id).matchAll(/<option value="(svg|png|gif)"( selected)?>([A-Z]+)<\/option>/g),
    ];
    assert.equal(options.map((m) => m[1]).join(), listed);
    assert.deepEqual(
      options.filter((m) => m[2]).map((m) => m[1]),
      [selected],
    );
    assert.deepEqual(
      options.map((m) => m[3]),
      options.map((m) => m[1].toUpperCase()),
    );
  }
});

test('each deployment shows what it can render and explains what it cannot', () => {
  for (const deployment of deployments) {
    const html = gallery(registry, deployment),
      body = attributes(/<body[^>]*>/.exec(html)![0]);
    assert.equal(body.get('data-custom-pixels'), String(deployment.customPixels));
    assert.equal(body.get('data-profile-available'), String(deployment.profileAvailable));
    for (const c of builtIns) {
      const own = card(html, c.id),
        article = articleOf(html, c.id),
        images = elements(own, 'img'),
        errors = [...own.matchAll(/<p class="error"( hidden)?>([^<]*)<\/p>/g)];
      assert.equal(article.get('data-profile'), String(c.requiresProfile));
      assert.equal(article.get('data-execution'), c.execution ?? 'dynamic');
      assert.equal(images.length, 1);
      assert.equal(errors.length, 1);
      for (const part of [
        '<code></code>',
        'class="copy primary"',
        '<a class="open" ',
        '<small class="status" role="status"></small>',
        '<form class="config" novalidate>',
        '<div role="tablist" aria-label="Snippet format">',
      ])
        assert.equal(own.split(part).length, 2, `${c.id} ${part}`);
      const blocked = c.requiresProfile && !deployment.profileAvailable;
      assert.equal(article.get('data-unavailable'), blocked ? 'profile' : undefined, c.id);
      // An unavailable card shows its reason instead of an image, with its options folded away but still there.
      assert.equal(images[0].has('hidden'), blocked, c.id);
      assert.equal(errors[0][1] === undefined, blocked, c.id);
      assert.equal(errors[0][2], blocked ? 'GitHub data is not configured on this deployment.' : '', c.id);
      assert.equal(own.includes('<summary>Options and snippet</summary>'), blocked, c.id);
      // Pre-rendered scenes take custom options only where custom rendering is on; the format always stays free.
      const locked = c.execution === 'pre-rendered' && !deployment.customPixels;
      for (const control of elements(own, 'input|select|fieldset'))
        if (control.has('data-param'))
          assert.equal(
            control.has('disabled'),
            locked && control.get('data-param') !== 'format',
            `${c.id}.${control.get('data-param')}`,
          );
      assert.equal(
        own.includes(`${Object.keys(c.parameters ?? {}).length} more options when self-hosted</summary>`),
        locked,
        c.id,
      );
      assert.equal(own.includes('serves the default pixel scenes as prepared images'), locked, c.id);
      // The button that applies typed values is there wherever something can be changed.
      assert.equal(own.includes('<button>Apply'), !locked, c.id);
    }
  }
  const atLaunch = gallery(registry, launch),
    withData = gallery(registry, configured);
  assert.deepEqual(sectionIds(withData), ['pixel', 'data', 'decoration'], 'registry order');
  assert.deepEqual(
    sectionIds(atLaunch),
    ['pixel', 'decoration', 'data'],
    'a category with nothing to show goes last',
  );
  for (const html of [atLaunch, withData])
    assert.deepEqual(
      Array.from(html.matchAll(/<a href="#cat-([^"]+)">/g), (m) => m[1]),
      sectionIds(html),
      'jump links follow the sections',
    );
  assert.equal(atLaunch.split('<div class="notice" role="note">').length, 2);
  assert.match(
    section(atLaunch, 'data'),
    /<div class="notice" role="note">.*<strong>Not live on this server yet<\/strong>.*no API token connected/s,
  );
  assert.ok(
    !withData.includes('class="notice"') && !gallery(registry, selfHosted).includes('class="notice"'),
  );
});

test('compute-heavy components and the image in the page head follow the deployment', () => {
  const heavy = registryOf(
    component('profile-scene', { category: 'pixel', requiresProfile: true, execution: 'compute' }),
    component('local-scene', { category: 'pixel', execution: 'compute' }),
    component('banner', { category: 'decoration', dimensions: { width: 480, height: 78 } }),
  );
  const unavailable = (deployment: GalleryConfiguration) =>
    heavy.list().map((c) => articleOf(gallery(heavy, deployment), c.id).get('data-unavailable'));
  assert.deepEqual(unavailable(launch), ['profile', 'compute', undefined]);
  assert.deepEqual(unavailable(configured), ['compute', 'compute', undefined]);
  assert.deepEqual(unavailable(selfHosted), [undefined, undefined, undefined]);
  assert.deepEqual(unavailable({ customPixels: true, profileAvailable: false }), [
    'profile',
    undefined,
    undefined,
  ]);
  const mixed = gallery(heavy, launch);
  assert.match(
    card(mixed, 'local-scene'),
    /<p class="error">Compute-heavy previews are disabled on this deployment\.<\/p>/,
  );
  assert.equal(
    section(mixed, 'pixel').split('<div class="notice" role="note">').length,
    3,
    'one notice per reason',
  );
  assert.deepEqual(sectionIds(mixed), ['decoration', 'pixel']);
  // The page head mirrors the first image this deployment can render, and is left out when there is none.
  const showcase = (html: string) => /<figure class="readme" data-showcase="([^"]+)"/.exec(html)?.[1];
  assert.equal(showcase(mixed), 'banner');
  assert.equal(showcase(gallery(heavy, selfHosted)), 'profile-scene');
  assert.match(
    mixed,
    /<figure class="readme" data-showcase="banner" aria-hidden="true">.*?<img loading="lazy" decoding="async" alt="" width="480" height="78">/s,
  );
  assert.equal(showcase(gallery(registry, launch)), 'balote');
  assert.equal(showcase(gallery(registry, configured)), 'balote');
  const dataOnly = registryOf(...builtIns.filter((c) => c.requiresProfile));
  assert.equal(showcase(gallery(dataOnly, launch)), undefined);
  assert.ok(!gallery(dataOnly, launch).includes('<figure'));
  assert.equal(showcase(gallery(dataOnly, configured)), 'stats');
});

test('sections come from each declared category, with no special case for an unknown one', () => {
  const html = gallery(
    registryOf(
      component('a', { category: 'constructor' }),
      component('b', { category: 'future-feature' }),
      component('c'),
      component('d', { category: 'future-feature' }),
      component('e', { category: 'pixel' }),
    ),
    launch,
  );
  assert.deepEqual(sectionIds(html), ['constructor', 'future-feature', 'component', 'pixel']);
  const title = (category: string) =>
    new RegExp(`<h2 id="h-${category}">([^<]*)<span class="count">(\\d+)<`).exec(html)?.slice(1);
  assert.deepEqual(title('constructor'), ['Constructor', '1']);
  assert.deepEqual(title('future-feature'), ['Future feature', '2']);
  assert.deepEqual(title('component'), ['Component', '1']);
  assert.deepEqual(title('pixel'), ['Pixel scenes', '1']);
  assert.match(section(html, 'future-feature'), /<article data-component="b".*<article data-component="d"/s);
  const empty = gallery(new Registry(), launch);
  assert.ok(empty.includes('<p class="empty">No images are registered on this server.</p>'));
  assert.equal(/<section|<article|<figure/.exec(empty)?.[0], undefined);
  for (const part of ['<form id="global"', '<input id="username"', '<select id="theme">', '<script>'])
    assert.ok(empty.includes(part), part);
});

test('component metadata is escaped everywhere it is printed', () => {
  const hostile = '"><script>alert(1)</script><img src=x onerror=alert(2)>&\'</style>';
  const declare = (text: string, pattern: string) =>
    component('hostile', {
      title: text,
      description: text,
      category: 'decoration',
      formats: ['svg', 'png'],
      parameters: {
        pick: { type: 'enum', label: text, default: text, values: [text, 'plain'] },
        text: { type: 'string', label: text, default: text, maxLength: 200, pattern },
        flag: { type: 'boolean', label: text, default: true },
        size: { type: 'integer', label: text, default: 1, min: 0, max: 2 },
        tint: { type: 'color', label: text, default: '', group: 'style' },
        rows: { type: 'set', label: text, default: 'a', values: ['a', 'b'] },
      },
    });
  const c = declare(hostile, '"><script>');
  // Tag by tag the same page as with harmless text: nothing in the metadata was read as markup.
  const tagNames = (page: string) => Array.from(page.matchAll(/<\/?([a-z0-9]+)/g), (m) => m[1]).join(' ');
  for (const deployment of deployments) {
    const html = gallery(registryOf(c), deployment);
    assert.equal(tagNames(html), tagNames(gallery(registryOf(declare('harmless', 'harmless')), deployment)));
    assert.ok(!html.includes(hostile));
    assert.equal(articleOf(html, 'hostile').get('data-title'), hostile);
    const own = card(html, 'hostile');
    assert.equal(attributes(/<img[^>]*>/.exec(own)![0]).get('alt'), hostile);
    assert.ok(own.includes(`<h3 id="t-hostile">${escapeXml(hostile)}</h3><p>${escapeXml(hostile)}</p>`));
    for (const [name, spec] of Object.entries(c.parameters!)) assertControl(html, c, name, spec);
  }
});

test('the page names every region, image and control, and reserves the space of each image', () => {
  for (const deployment of deployments) {
    const html = gallery(registry, deployment);
    assert.match(html, /^<!doctype html><html lang="en">/);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
    assert.match(html, /<title>[^<]+<\/title><meta name="description" content="[^"]+">/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.ok(html.includes('<a class="skip" href="#images">') && html.includes('<main id="images"'));
    const all = elements(html, '[a-z0-9]+'),
      ids = new Set(all.map((a) => a.get('id')));
    for (const element of all)
      for (const reference of ['aria-labelledby', 'aria-controls', 'for'])
        if (element.has(reference))
          assert.ok(ids.has(element.get(reference)), `${reference} ${element.get(reference)}`);
    for (const anchor of elements(html, 'a')) {
      const href = anchor.get('href');
      if (href?.startsWith('#')) assert.ok(ids.has(href.slice(1)), href);
      // New tabs cannot reach back into the page.
      if (anchor.has('target')) assert.equal(anchor.get('rel'), 'noopener noreferrer');
    }
    for (const region of elements(html, 'section|article')) assert.ok(region.has('aria-labelledby'));
    for (const region of elements(html, 'nav|form id="global"')) assert.ok(region.get('aria-label'));
    for (const image of elements(html, 'img')) assert.ok(image.has('alt'));
    for (const c of builtIns) {
      const image = elements(card(html, c.id), 'img')[0];
      assert.equal(image.get('alt'), c.title);
      // Declared dimensions reserve the image's box before it loads.
      assert.deepEqual(
        [image.get('width'), image.get('height')],
        c.dimensions ? [String(c.dimensions.width), String(c.dimensions.height)] : [undefined, undefined],
        c.id,
      );
    }
    const username = elements(html, 'input').find((a) => a.get('id') === 'username')!;
    assert.deepEqual(
      ['value', 'placeholder', 'maxlength', 'pattern'].map((key) => username.get(key)),
      ['', 'octocat', '39', '(?!.*--)[a-zA-Z0-9](?:[a-zA-Z0-9\\-]{0,37}[a-zA-Z0-9])?'],
    );
    assert.ok(!username.has('required'));
  }
});

type Rgb = readonly [number, number, number];
function rgb(color: string): Rgb {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  assert.ok(hex, `opaque hex color: ${color}`);
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as unknown as Rgb;
}
function contrast(a: Rgb, b: Rgb): number {
  const luminance = (color: Rgb) => {
    const [r, g, bl] = color
      .map((v) => v / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
test('interface colors meet WCAG AA in light and dark, and on every image theme', () => {
  const css = /<style>(.*?)<\/style>/s.exec(gallery(registry, launch))![1];
  const tokens = (block: string | undefined) => {
    assert.ok(block);
    return new Map(Array.from(block.matchAll(/--([a-z-]+):([^;}]+)/g), (m) => [m[1], m[2]] as const));
  };
  const light = tokens(/:root\{([^}]*)\}/.exec(css)?.[1]);
  const dark = new Map([
    ...light,
    ...tokens(/@media\(prefers-color-scheme:dark\)\{:root\{([^}]*)\}/.exec(css)?.[1]),
  ]);
  assert.match(css, /:focus-visible\{outline:2px solid var\(--accent\)/);
  for (const [scheme, t] of [
    ['light', light],
    ['dark', dark],
  ] as const) {
    const color = (name: string) => rgb(t.get(name) ?? '');
    const overlay = /^rgba\((\d+),(\d+),(\d+),(\.\d+)\)$/.exec(t.get('hover') ?? '');
    assert.ok(overlay, 'hover overlay');
    const hovered = (base: Rgb) =>
      base.map((v, i) => v + (Number(overlay[i + 1]) - v) * Number(overlay[4])) as unknown as Rgb;
    const reaches = (least: number, a: Rgb, b: Rgb, pair: string) =>
      assert.ok(contrast(a, b) >= least, `${scheme} ${pair} ${contrast(a, b).toFixed(2)}`);
    // Text, including text on hovered and tinted surfaces.
    for (const [text, surfaces] of [
      ['ink', ['bg', 'surface', 'sunken', 'field']],
      ['muted', ['bg', 'surface', 'sunken', 'field']],
      ['accent', ['bg', 'surface', 'tint']],
      ['on-solid', ['solid']],
      ['danger', ['bg', 'surface']],
    ] as const)
      for (const surface of surfaces) reaches(4.5, color(text), color(surface), `${text} on ${surface}`);
    for (const surface of ['bg', 'surface'])
      reaches(4.5, color('muted'), hovered(color(surface)), `muted on hovered ${surface}`);
    // Control boundaries and the focus ring.
    for (const surface of ['bg', 'surface', 'field'])
      for (const edge of ['edge', 'accent'])
        reaches(3, color(edge), color(surface), `${edge} against ${surface}`);
  }
  // A preview stage takes the image theme's own colors; its message and caption must stay readable on it.
  const stage = (name: keyof typeof themes) => {
    const t = themes[name];
    return `{--stage:${t.bg};--stage-ink:${t.fg};--stage-muted:${t.muted};--stage-line:${t.border}}`;
  };
  for (const name of themeNames) {
    const t = themes[name];
    assert.ok(css.includes(`[data-theme="${name}"]${stage(name)}`), name);
    for (const text of [t.fg, t.muted]) assert.ok(contrast(rgb(text), rgb(t.bg)) >= 4.5, name);
  }
  // With theme=auto the stage follows the visitor, as the image does.
  assert.ok(
    css.includes(
      `[data-theme="auto"]${stage('light')}@media(prefers-color-scheme:dark){[data-theme="auto"]${stage('dark')}}`,
    ),
  );
  assert.match(
    css,
    /@media\(prefers-reduced-motion:reduce\)\{\*,\*::before,\*::after\{transition:none!important;animation:none!important\}\}/,
  );
  assert.match(css, /@media\(prefers-reduced-motion:no-preference\)\{html\{scroll-behavior:smooth\}\}/);
});

test('themes and languages reach their pickers, and the page reflects the runtime of the request', async () => {
  const html = gallery(registry, launch);
  const picker = (id: string) =>
    Array.from(
      new RegExp(`<select id="${id}">(.*?)</select>`)
        .exec(html)![1]
        .matchAll(/<option(?: value="([^"]*)")?>([^<]*)</g),
      (m) => m[1] ?? m[2],
    );
  assert.deepEqual(picker('theme'), [...themeNames, 'auto']);
  assert.deepEqual(picker('locale'), Object.keys(localeNames));
  const provider: DataProvider = {
    profile: async () => ({ login: 'Test', total: 0, days: [], followers: 0, repositories: 0, stars: 0 }),
  };
  const page = async (runtime: Parameters<typeof handle>[1]) =>
    (await handle(new Request('https://profile-forge.test/'), runtime)).text();
  assert.equal(await page({}), gallery(registry, launch));
  assert.equal(await page({ provider }), gallery(registry, configured));
  assert.equal(await page({ provider, allowPixelRender: true }), gallery(registry, selfHosted));
  const named = '"octo-cat"';
  assert.ok((await page({ provider, defaultUsername: 'octo-cat' })).includes(`id="username" value=${named}`));
});
