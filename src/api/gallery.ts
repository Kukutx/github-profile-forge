import { themeNames } from '../themes/index.ts';
import type { Component, ParameterSpec } from '../core/types.ts';
import { escapeXml } from '../renderers/svg.ts';
import type { Registry } from '../core/registry.ts';
import { localeNames, localeParameter } from '../components/kit.ts';
import { parseValue, themeModes } from '../core/options.ts';
import { galleryClientScript } from './gallery-client.ts';

const esc = escapeXml;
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

function field(name: string, spec: ParameterSpec): string {
  const id = esc(name),
    label = esc(spec.label),
    value = esc(String(spec.default)),
    data = `data-param="${id}" data-default="${value}"`;
  switch (spec.type) {
    case 'enum': {
      const names = name === 'locale' ? localeNames : {};
      const options = spec.values
        .map(
          (v) =>
            `<option value="${esc(v)}"${v === spec.default ? ' selected' : ''}>${esc(names[v] ?? v)}</option>`,
        )
        .join('');
      return `<label>${label}<select ${data}>${options}</select></label>`;
    }
    case 'boolean':
      return `<label class="check"><input type="checkbox" ${data}${spec.default ? ' checked' : ''}>${label}</label>`;
    case 'integer':
      return `<label>${label}<input ${data} type="number" min="${spec.min}" max="${spec.max}" step="1" value="${value}" required></label>`;
    case 'color':
      return (
        `<label>${label}<span class="color"><input type="color" aria-label="${label}" tabindex="-1">` +
        `<input ${data} data-type="color" placeholder="theme" maxlength="11" pattern="#?([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|transparent" value="${value}"></span></label>`
      );
    case 'set': {
      const chosen = new Set(spec.default.split(',').filter(Boolean));
      const boxes = spec.values
        .map(
          (v) =>
            `<label class="check"><input type="checkbox" value="${esc(v)}"${chosen.has(v) ? ' checked' : ''}>${esc(v.replaceAll('_', ' '))}</label>`,
        )
        .join('');
      return `<fieldset ${data} data-type="set"><legend>${label}</legend>${boxes}</fieldset>`;
    }
    case 'string':
      return `<label>${label}<input ${data} maxlength="${spec.maxLength}"${spec.pattern ? ` pattern="${esc(spec.pattern)}"` : ''} value="${value}"></label>`;
  }
}

function componentCard(c: Component): string {
  const format = c.previewFormat ?? c.defaultFormat ?? c.formats[0];
  const entries = Object.entries(c.parameters ?? {});
  const content = entries
    .filter(([, s]) => s.group !== 'style')
    .map(([n, s]) => field(n, s))
    .join('');
  const style = entries
    .filter(([, s]) => s.group === 'style')
    .map(([n, s]) => field(n, s))
    .join('');
  const formats = c.formats.map((f) => `<option${f === format ? ' selected' : ''}>${f}</option>`).join('');
  const size = c.dimensions ? ` width="${c.dimensions.width}" height="${c.dimensions.height}"` : '';
  return (
    `<article data-component="${esc(c.id)}" data-title="${esc(c.title)}" data-profile="${c.requiresProfile}" data-execution="${c.execution ?? 'dynamic'}" data-default-format="${c.defaultFormat ?? c.formats[0]}">` +
    `<header><span class="tag">${esc(c.category ?? 'component')}</span><h2>${esc(c.title)}</h2><p>${esc(c.description ?? '')}</p></header>` +
    `<div class="preview"><img loading="lazy" decoding="async" alt="${esc(c.title)}"${size}><p class="error" hidden></p></div>` +
    `<form class="config" novalidate><div class="fields"><label>Format<select data-param="format">${formats}</select></label>${content}</div>` +
    (style ? `<details><summary>Style</summary><div class="fields">${style}</div></details>` : '') +
    `<button aria-label="Apply – ${esc(c.title)}">Apply</button></form>` +
    `<div class="snippet"><div role="tablist" aria-label="Snippet format"><button type="button" role="tab" data-kind="markdown" aria-selected="true">Markdown</button><button type="button" role="tab" data-kind="html" aria-selected="false">HTML</button></div><code></code></div>` +
    `<div class="actions"><button type="button" class="copy" aria-label="Copy snippet – ${esc(c.title)}">Copy</button><a class="open" target="_blank" rel="noopener noreferrer" aria-label="Open image – ${esc(c.title)}">Open image</a><small class="status" role="status"></small></div>` +
    '</article>'
  );
}

const styles = `
:root{color-scheme:light dark;--fg:#1f2328;--muted:#59636e;--border:#d1d9e0;--surface:#f6f8fa;--accent:#0969da;--bg:#fff;--danger:#d1242f;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
@media (prefers-color-scheme:dark){:root{--fg:#f0f6fc;--muted:#9198a1;--border:#3d444d;--surface:#151b23;--accent:#4493f8;--bg:#0d1117;--danger:#f85149}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--fg)}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 48px}
.top{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-end}
h1{font-size:28px;margin:0 0 4px}h2{font-size:17px;margin:4px 0}
p{margin:0}.lead{color:var(--muted)}
nav{display:flex;gap:16px;flex-wrap:wrap}nav a{color:var(--accent);text-decoration:none}nav a:hover{text-decoration:underline}
form#global{display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:20px 0 8px;padding:14px;border:1px solid var(--border);border-radius:8px;background:var(--surface)}
label{display:grid;gap:4px;font-size:12px;color:var(--muted)}
label.check{display:flex;align-items:center;gap:6px;color:var(--fg)}
input,select,button{font:inherit;font-size:14px;color:var(--fg);background:var(--bg);padding:6px 8px;border:1px solid var(--border);border-radius:6px;max-width:100%}
input[type=number]{width:96px}input[type=checkbox]{padding:0;margin:0;width:16px;height:16px}
input:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
input:invalid{border-color:var(--danger)}
button{cursor:pointer;background:var(--surface);font-weight:500}button:hover{border-color:var(--muted)}
button:disabled,input:disabled,select:disabled{cursor:not-allowed;opacity:.55}
.notice{margin:8px 0;padding:10px 12px;border:1px solid var(--border);border-left:3px solid var(--accent);border-radius:6px;font-size:14px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,520px),1fr));gap:16px;margin-top:16px}
article{min-width:0;border:1px solid var(--border);border-radius:8px;padding:16px;display:flex;flex-direction:column;gap:12px}
article header p{color:var(--muted);font-size:14px}
.tag{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
.preview{min-height:120px;display:grid;place-items:center;overflow:auto;background:var(--surface);border-radius:6px;padding:10px}
.loading .preview img{opacity:.4}
img{display:block;max-width:100%;height:auto;image-rendering:pixelated}
.error{color:var(--danger);font-size:14px;text-align:center}
.config{display:grid;gap:10px}.fields{display:flex;gap:10px 12px;flex-wrap:wrap;align-items:end}
fieldset{border:1px solid var(--border);border-radius:6px;padding:6px 10px 8px;display:flex;gap:6px 14px;flex-wrap:wrap;margin:0}
legend{font-size:12px;color:var(--muted);padding:0 4px}
details{border-top:1px solid var(--border);padding-top:8px}summary{cursor:pointer;font-size:13px;color:var(--muted);margin-bottom:8px}
.color{display:flex;gap:4px}.color input[type=color]{width:34px;padding:2px;height:34px}.color input:not([type]){width:104px}
.config>button{justify-self:start}
[role=tablist]{display:flex;gap:4px;margin-bottom:-1px}
[role=tab]{border-radius:6px 6px 0 0;font-size:12px;padding:4px 10px;background:var(--bg)}
[role=tab][aria-selected=true]{background:var(--surface);border-bottom-color:var(--surface)}
code{display:block;overflow-wrap:anywhere;white-space:pre-wrap;padding:10px;background:var(--surface);border:1px solid var(--border);border-radius:0 6px 6px 6px;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace}
.actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.actions a{color:var(--accent);font-size:14px}
small{color:var(--muted)}
footer{margin-top:32px;color:var(--muted);font-size:13px}footer a{color:var(--accent)}
`;

export function gallery(registry: Registry, configuration: GalleryConfiguration): string {
  const themes = `${themeNames.map((name) => `<option>${esc(name)}</option>`).join('')}<option value="auto">auto (light or dark, as the viewer)</option>`;
  const locales = Object.entries(localeNames)
    .map(([tag, name]) => `<option value="${esc(tag)}">${esc(name)}</option>`)
    .join('');
  const notices =
    (configuration.profileAvailable
      ? ''
      : '<p class="notice">GitHub data is not configured on this deployment. Pixel scenes and the typing banner still work.</p>') +
    (configuration.customPixels
      ? ''
      : '<p class="notice">This deployment serves the default pixel scenes as prepared images. Custom scene options work when you run ProfileForge yourself.</p>');
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>ProfileForge — images for GitHub profile READMEs</title>' +
    '<meta name="description" content="Pixel scenes, GitHub statistics, contribution calendars and typing banners for GitHub profile READMEs.">' +
    `<style>${styles}</style></head>` +
    `<body data-custom-pixels="${configuration.customPixels}" data-profile-available="${configuration.profileAvailable}"><div class="wrap">` +
    '<div class="top"><div><h1>ProfileForge</h1><p class="lead">Images for your GitHub profile README. Choose a card, adjust it, and copy the snippet.</p></div>' +
    '<nav><a href="/api/manifest">Manifest</a><a href="https://github.com/Kukutx/github-profile-forge">Source and docs</a></nav></div>' +
    '<form id="global" novalidate>' +
    `<label>GitHub username<input id="username" value="${esc(configuration.defaultUsername ?? '')}" placeholder="octocat" maxlength="39" autocomplete="off" spellcheck="false" pattern="(?!.*--)[a-zA-Z0-9](?:[a-zA-Z0-9\\-]{0,37}[a-zA-Z0-9])?"></label>` +
    `<label>Theme<select id="theme">${themes}</select></label>` +
    `<label>Language<select id="locale">${locales}</select></label>` +
    '<button>Update all</button></form>' +
    notices +
    `<main>${registry.list().map(componentCard).join('')}</main>` +
    '<footer>Pixel scenes adapted from <a href="https://pixelplays.games/">Pixel Plays</a> (MIT). ' +
    'Images are rendered on request; GitHub caches them for a while.</footer>' +
    `</div><script>${galleryClientScript}</script></body></html>`
  );
}
