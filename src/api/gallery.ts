import { themeNames } from '../themes/index.ts';
import type { Component, ParameterSpec } from '../core/types.ts';
import { escapeXml } from '../renderers/svg.ts';
import type { Registry } from '../core/registry.ts';
import { localeNames, localeParameter } from '../components/kit.ts';
import { parseValue, themeModes } from '../core/options.ts';
import { galleryClientScript } from './gallery-client.ts';
import { galleryStyles } from './gallery-styles.ts';

const esc = escapeXml;
const REPOSITORY = 'https://github.com/Kukutx/github-profile-forge';
export interface GalleryConfiguration {
  customPixels: boolean;
  profileAvailable: boolean;
  /** Username filled in on first visit; empty shows a placeholder. */
  defaultUsername?: string;
}
/** The spelling of a gallery query value that its controls hold, read as images read it; undefined if none. */
const gallerySpellings: Readonly<Record<string, (given: string) => string | undefined>> = Object.freeze({
  theme: (given: string) => themeModes.find((mode) => mode === given.toLowerCase()),
  locale: (given: string) => {
    try {
      return String(parseValue('locale', localeParameter, given));
    } catch {
      return undefined;
    }
  },
});
/**
 * The gallery takes ?theme= and ?locale= spelled as images take them (theme=Dark, locale=zh_CN, cn or pt),
 * while its controls hold one spelling each. Returns the gallery's address with those values in that
 * spelling and a value no image takes left out, or undefined when the address already is so.
 */
export function canonicalGalleryPath(url: URL): string | undefined {
  const query = new URLSearchParams(url.search);
  let changed = false;
  for (const [name, spell] of Object.entries(gallerySpellings)) {
    const given = query.get(name);
    if (given === null) continue;
    const value = spell(given);
    if (value === given) continue;
    changed = true;
    if (value === undefined) query.delete(name);
    else query.set(name, value);
  }
  const search = query.toString();
  return changed ? `${url.pathname}${search ? `?${search}` : ''}` : undefined;
}

const icon = (name: string) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const symbol = (name: string, shapes: string) =>
  `<symbol id="i-${name}" viewBox="0 0 16 16">${shapes}</symbol>`;
const sprite =
  '<svg width="0" height="0" style="position:absolute" aria-hidden="true">' +
  symbol('ext', '<path d="M6 3.5h6.5V10M12.5 3.5 4 12"/>') +
  symbol(
    'copy',
    '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"/>',
  ) +
  symbol('check', '<path d="m3.5 8.5 3 3 6-7"/>') +
  symbol(
    'lock',
    '<rect x="3.5" y="7.5" width="9" height="6" rx="1.5"/><path d="M5.5 7.5v-2a2.5 2.5 0 0 1 5 0v2"/>',
  ) +
  symbol('info', '<circle cx="8" cy="8" r="5.75"/><path d="M8 7.5V11M8 5.1v.1"/>') +
  symbol('file', '<path d="M4.5 2.5h5l3 3v8h-8zM9.5 2.5v3h3M6.5 8.5h3M6.5 11h3"/>') +
  symbol(
    'theme',
    '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/>',
  ) +
  symbol(
    'globe',
    '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c4 3.4 4 7.6 0 11c-4-3.4-4-7.6 0-11"/>',
  ) +
  '</svg>';
const mark =
  '<svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><rect x="1" y="1" width="8" height="8" rx="2" opacity=".45"/><rect x="11" y="1" width="8" height="8" rx="2"/><rect x="1" y="11" width="8" height="8" rx="2" opacity=".75"/><rect x="11" y="11" width="8" height="8" rx="2" opacity=".25"/></svg>';
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** Presentation copy per category slug; a category without an entry gets a heading derived from its slug. */
const categoryCopy: ReadonlyMap<string, readonly [title: string, blurb: string]> = new Map([
  ['pixel', ['Pixel scenes', 'Self-playing pixel-art dioramas, simulated frame by frame.']],
  [
    'data',
    ['GitHub data cards', 'Cards drawn from public GitHub activity: contributions, streaks and languages.'],
  ],
  ['decoration', ['Decorations', 'Small animated touches that need no data.']],
]);
function heading(category: string): readonly [title: string, blurb: string] {
  const words = category.replaceAll('-', ' ');
  return categoryCopy.get(category) ?? [words[0].toUpperCase() + words.slice(1), ''];
}

/** Why this deployment cannot preview a component. Mirrors the refusals of resolveImage() in handler.ts. */
type Blocker = 'profile' | 'compute';
function blocker(c: Component, configuration: GalleryConfiguration): Blocker | undefined {
  if (c.requiresProfile && !configuration.profileAvailable) return 'profile';
  if (c.execution === 'compute' && !configuration.customPixels) return 'compute';
  return undefined;
}
const blockerCopy: Readonly<Record<Blocker, { reason: string; title: string; body: string }>> = {
  profile: {
    reason: 'GitHub data is not configured on this deployment.',
    title: 'Not live on this server yet',
    body: 'These cards read public activity through the GitHub API, and this server has no API token connected. They switch on here as soon as its operator adds one. To use them today, run ProfileForge yourself with your own token.',
  },
  compute: {
    reason: 'Compute-heavy previews are disabled on this deployment.',
    title: 'Rendered on request elsewhere',
    body: 'Compute-heavy images are left out on this server. They work in the command-line tool and on servers that enable custom rendering.',
  },
};

/** One labelled control. Its parameter and default travel in data-param and data-default for the page script. */
function field(c: Component, name: string, spec: ParameterSpec, locked: boolean): string {
  const id = esc(`f-${c.id}.${name}`),
    text = esc(spec.label),
    label = `<label for="${id}">${text}</label>`,
    value = esc(String(spec.default)),
    data = `id="${id}" data-param="${esc(name)}" data-default="${value}"${locked ? ' disabled' : ''}`,
    // Long text gets the whole row; so does a long label, except above a number.
    long =
      (spec.type === 'string' && spec.maxLength > 24) || (spec.type !== 'integer' && spec.label.length > 26),
    box = `<div class="field${long ? ' wide' : ''}">`;
  switch (spec.type) {
    case 'enum': {
      const names = name === 'locale' ? localeNames : {};
      const options = spec.values
        .map(
          (v) =>
            `<option value="${esc(v)}"${v === spec.default ? ' selected' : ''}>${esc(names[v] ?? v)}</option>`,
        )
        .join('');
      return `${box}${label}<select ${data}>${options}</select></div>`;
    }
    case 'boolean':
      return `<div class="field check${long ? ' wide' : ''}"><input type="checkbox" ${data}${spec.default ? ' checked' : ''}>${label}</div>`;
    case 'integer':
      return `${box}${label}<input type="number" ${data} min="${spec.min}" max="${spec.max}" step="1" value="${value}" required${spec.min >= 0 ? ' inputmode="numeric"' : ''}></div>`;
    case 'color':
      return (
        `${box}${label}<span class="color"><input type="color" aria-label="${text}" tabindex="-1"${locked ? ' disabled' : ''}>` +
        `<input type="text" ${data} data-type="color" placeholder="theme" maxlength="11" pattern="#?([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|transparent" title="A hex color such as 0969da, or transparent" value="${value}" autocomplete="off" autocapitalize="none" spellcheck="false"></span></div>`
      );
    case 'set': {
      const chosen = new Set(spec.default.split(',').filter(Boolean));
      const boxes = spec.values
        .map(
          (v) =>
            `<div class="field check"><input type="checkbox" id="${id}.${esc(v)}" value="${esc(v)}"${chosen.has(v) ? ' checked' : ''}><label for="${id}.${esc(v)}">${esc(v.replaceAll('_', ' '))}</label></div>`,
        )
        .join('');
      return `<fieldset class="field wide" ${data} data-type="set"><legend>${text}</legend>${boxes}</fieldset>`;
    }
    case 'string':
      // The page script applies a declared pattern as the server does. A pattern attribute would not: it has to match
      // the whole value and is compiled with the v flag, which rejects some patterns the registry accepts.
      return `${box}${label}<input type="text" ${data} maxlength="${spec.maxLength}"${spec.pattern ? ` data-pattern="${esc(spec.pattern)}"` : ''} value="${value}" autocomplete="off"></div>`;
  }
}
/** A choice where there is one; a single format still tells the script what it is, without a one-option menu. */
function formatField(c: Component): string {
  const format = c.previewFormat ?? c.defaultFormat ?? c.formats[0];
  if (c.formats.length === 1) return `<input type="hidden" data-param="format" value="${format}">`;
  const id = esc(`f-${c.id}.format`);
  const options = c.formats
    .map((f) => `<option value="${f}"${f === format ? ' selected' : ''}>${f.toUpperCase()}</option>`)
    .join('');
  return `<div class="field"><label for="${id}">Format</label><select id="${id}" data-param="format">${options}</select></div>`;
}

const fold = (name: string, summary: string, inner: string, open = false) =>
  `<details class="${name}"${open ? ' open' : ''}><summary>${summary}</summary><div class="inner">${inner}</div></details>`;
const grid = (fields: string) => (fields ? `<div class="fields">${fields}</div>` : '');

function optionsForm(c: Component, configuration: GalleryConfiguration, blocked: boolean): string {
  const entries = Object.entries(c.parameters ?? {}),
    // Pre-rendered scenes take custom options only where the deployment renders them.
    locked = c.execution === 'pre-rendered' && !configuration.customPixels,
    fields = (group: 'content' | 'style') =>
      entries
        .filter(([, spec]) => (spec.group === 'style') === (group === 'style'))
        .map(([name, spec]) => field(c, name, spec, locked))
        .join(''),
    choice = c.formats.length > 1,
    format = formatField(c),
    title = `<span class="sr"> – ${esc(c.title)}</span>`;
  let body: string;
  if (locked) {
    const hint = `<p class="hint">This server serves the default pixel scenes as prepared images. These options work when you <a href="${REPOSITORY}#host-your-own">run ProfileForge yourself</a>.</p>`;
    body =
      (choice ? grid(format) : format) +
      (entries.length
        ? fold(
            'locked',
            `${icon('lock')}${plural(entries.length, 'more option')} when self-hosted`,
            hint + grid(fields('content') + fields('style')),
          )
        : '');
  } else {
    const content = (choice ? format : '') + fields('content'),
      style = fields('style');
    body =
      (choice ? '' : format) +
      (content ? (blocked ? grid(content) : fold('options', 'Options', grid(content), true)) : '') +
      (style ? fold('style', 'Style', grid(style)) : '') +
      (entries.length
        ? `<div class="apply"><button>Apply${title}</button><p class="problem" role="status"></p></div>`
        : '');
  }
  return `<form class="config" novalidate>${body}</form>`;
}

function snippet(c: Component): string {
  const id = esc(c.id),
    title = `<span class="sr"> – ${esc(c.title)}</span>`,
    tab = (kind: string, name: string, selected: boolean) =>
      `<button type="button" role="tab" id="${kind}-${id}" data-kind="${kind}" aria-controls="s-${id}" aria-selected="${selected}"${selected ? '' : ' tabindex="-1"'}>${name}</button>`;
  return (
    `<div class="snippet"><div class="bar"><div role="tablist" aria-label="Snippet format">${tab('markdown', 'Markdown', true)}${tab('html', 'HTML', false)}</div>` +
    `<a class="open" target="_blank" rel="noopener noreferrer">Open image${title}${icon('ext')}</a>` +
    `<button type="button" class="copy primary"><span class="idle">${icon('copy')}<span>Copy <span class="kind">Markdown</span>${title}</span></span><span class="done" aria-hidden="true">${icon('check')}Copied</span></button></div>` +
    `<div class="code" role="tabpanel" id="s-${id}" aria-labelledby="markdown-${id}" tabindex="0"><code></code></div>` +
    '<small class="status" role="status"></small></div>'
  );
}

function componentCard(c: Component, configuration: GalleryConfiguration): string {
  const blocked = blocker(c, configuration),
    id = esc(c.id),
    title = esc(c.title),
    size = c.dimensions ? ` width="${c.dimensions.width}" height="${c.dimensions.height}"` : '',
    meta = [
      c.dimensions ? `${c.dimensions.width} × ${c.dimensions.height} px` : '',
      c.formats.map((f) => f.toUpperCase()).join(', '),
    ]
      .filter(Boolean)
      .join(' · '),
    form = optionsForm(c, configuration, blocked !== undefined),
    stage =
      `<div class="stage"><img loading="lazy" decoding="async" alt="${title}"${size}${blocked ? ' hidden' : ''}>` +
      `<p class="error"${blocked ? '' : ' hidden'}>${blocked ? blockerCopy[blocked].reason : ''}</p></div>`;
  return (
    `<article data-component="${id}" data-title="${title}" data-profile="${c.requiresProfile}" data-execution="${c.execution ?? 'dynamic'}" data-default-format="${c.defaultFormat ?? c.formats[0]}"${blocked ? ` data-unavailable="${blocked}"` : ''} aria-labelledby="t-${id}">` +
    `<header><h3 id="t-${id}">${title}</h3>${c.description ? `<p>${esc(c.description)}</p>` : ''}<p class="meta">${meta}</p></header>` +
    (blocked
      ? stage +
        fold(
          'later',
          'Options and snippet',
          `<p class="hint">The link works once this image is live on the server it points to.</p>${form}${snippet(c)}`,
        )
      : `<div class="output"><div class="hold">${stage}${snippet(c)}</div></div>${form}`) +
    '</article>'
  );
}

interface Section {
  category: string;
  cards: string[];
  blockers: Set<Blocker>;
  live: number;
}
function sections(components: readonly Component[], configuration: GalleryConfiguration): Section[] {
  const byCategory = new Map<string, Section>();
  for (const c of components) {
    const category = c.category ?? 'component',
      blocked = blocker(c, configuration),
      section = byCategory.get(category) ?? { category, cards: [], blockers: new Set<Blocker>(), live: 0 };
    byCategory.set(category, section);
    section.cards.push(componentCard(c, configuration));
    if (blocked) section.blockers.add(blocked);
    else section.live++;
  }
  // Registry order, except that a category with nothing to show on this deployment goes last.
  return [...byCategory.values()].sort((a, b) => Number(a.live === 0) - Number(b.live === 0));
}
function sectionMarkup(section: Section): string {
  const [title, blurb] = heading(section.category),
    id = esc(section.category),
    count = section.cards.length;
  const notices = [...section.blockers]
    .map(
      (kind) =>
        `<div class="notice" role="note">${icon('info')}<strong>${blockerCopy[kind].title}</strong><p>${blockerCopy[kind].body}` +
        `${kind === 'profile' ? ` <a href="${REPOSITORY}#host-your-own">Self-hosting guide</a>` : ''}</p></div>`,
    )
    .join('');
  return (
    `<section class="category" id="cat-${id}" aria-labelledby="h-${id}"><header><h2 id="h-${id}">${esc(title)}<span class="count">${count}<span class="sr"> ${count === 1 ? 'image' : 'images'}</span></span></h2>${blurb ? `<p>${esc(blurb)}</p>` : ''}</header>` +
    `${notices}<div class="cards">${section.cards.join('')}</div></section>`
  );
}

export function gallery(registry: Registry, configuration: GalleryConfiguration): string {
  const components = registry.list(),
    groups = sections(components, configuration),
    // The page head mirrors the first image this deployment can actually render.
    showcase = components.find((c) => !blocker(c, configuration)),
    formats = [...new Set(components.flatMap((c) => c.formats))].map((f) => f.toUpperCase()).join(', '),
    facts = [plural(components.length, 'image'), plural(themeNames.length, 'theme'), formats, 'MIT licensed'];
  const themes = `${themeNames.map((name) => `<option>${esc(name)}</option>`).join('')}<option value="auto">auto (light or dark, as the reader)</option>`;
  const locales = Object.entries(localeNames)
    .map(([tag, name]) => `<option value="${esc(tag)}">${esc(name)}</option>`)
    .join('');
  const label = (id: string, long: string, short: string) =>
    `<label for="${id}"><span class="long">${long}</span><span class="short" aria-hidden="true">${short}</span></label>`;
  const readme = showcase
    ? `<figure class="readme" data-showcase="${esc(showcase.id)}" aria-hidden="true"><figcaption>${icon('file')}<span><b data-handle>you</b> / README.md</span></figcaption><code class="line"></code>` +
      `<div class="shot"><img loading="lazy" decoding="async" alt=""${showcase.dimensions ? ` width="${showcase.dimensions.width}" height="${showcase.dimensions.height}"` : ''}></div></figure>`
    : '';
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>ProfileForge — images for GitHub profile READMEs</title>' +
    '<meta name="description" content="Pixel scenes, GitHub statistics, contribution calendars and typing banners for GitHub profile READMEs. Pick an image, adjust it and copy one line of Markdown.">' +
    `<style>${galleryStyles}</style></head>` +
    `<body data-custom-pixels="${configuration.customPixels}" data-profile-available="${configuration.profileAvailable}">${sprite}` +
    '<a class="skip" href="#images">Skip to the images</a>' +
    `<header><div class="wrap top"><a class="brand" href="/">${mark}ProfileForge</a><nav class="links" aria-label="Project"><a href="/api/manifest">Manifest</a><a href="${REPOSITORY}">Source and docs${icon('ext')}</a></nav></div>` +
    `<div class="wrap hero${readme ? ' split' : ''}"><div class="pitch"><p class="eyebrow">For your GitHub profile README</p>` +
    '<h1>Bring your GitHub profile to life.</h1>' +
    '<p class="lede">ProfileForge turns one line of Markdown into a self-playing pixel scene, a live contribution card or an animated banner.</p>' +
    '<ol class="steps"><li>Pick an image below</li><li>Set the theme and options</li><li>Paste the Markdown into your README</li></ol>' +
    '<div class="cta"><a class="btn primary" href="#images">Browse the images</a></div>' +
    `<ul class="facts">${facts.map((fact) => `<li>${fact}</li>`).join('')}</ul></div>${readme}</div></header>` +
    '<div class="toolbar"><form id="global" class="wrap" novalidate aria-label="Settings for every image">' +
    `<div class="group name">${label('username', 'GitHub username', '@')}<input id="username" value="${esc(configuration.defaultUsername ?? '')}" placeholder="octocat" maxlength="39" autocomplete="off" autocapitalize="none" spellcheck="false" pattern="(?!.*--)[a-zA-Z0-9](?:[a-zA-Z0-9\\-]{0,37}[a-zA-Z0-9])?" title="Letters, digits and single hyphens, up to 39 characters"></div>` +
    `<div class="group theme">${label('theme', 'Theme', icon('theme'))}<select id="theme">${themes}</select></div>` +
    `<div class="group locale">${label('locale', 'Language', icon('globe'))}<select id="locale">${locales}</select></div>` +
    '<button>Update all</button>' +
    `<nav class="jump" aria-label="Categories">${groups.map((section) => `<a href="#cat-${esc(section.category)}">${esc(heading(section.category)[0])}</a>`).join('')}</nav></form><p class="wrap advice" role="status"></p></div>` +
    '<main id="images" class="wrap"><noscript><p class="empty">Previews and snippets need JavaScript. The <a href="/api/manifest">manifest</a> lists every image and parameter.</p></noscript>' +
    (groups.length
      ? groups.map(sectionMarkup).join('')
      : '<p class="empty">No images are registered on this server.</p>') +
    '</main>' +
    `<aside class="wrap"><div class="own"><div><h2>Run your own</h2><p>ProfileForge is a small open-source TypeScript engine. Deploy it to Cloudflare Workers with your own GitHub token, or generate the images locally and commit them next to your README.</p></div><a class="btn" href="${REPOSITORY}#host-your-own">Read the guide${icon('ext')}</a></div></aside>` +
    '<footer class="wrap"><p>Pixel scenes adapted from <a href="https://pixelplays.games/">Pixel Plays</a> (MIT). Images are rendered on request; GitHub caches them for a while.</p>' +
    `<nav aria-label="Footer"><a href="${REPOSITORY}">Source on GitHub</a><a href="/api/manifest">Manifest</a><a href="${REPOSITORY}/blob/master/LICENSE">MIT license</a></nav></footer>` +
    `<script>${galleryClientScript}</script></body></html>`
  );
}
