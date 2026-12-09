const galleryScript =
  'const cards=[...document.querySelectorAll("article")],globalForm=document.getElementById("global"),usernameField=document.getElementById("username");\nconst profileAvailable=document.body.dataset.profileAvailable==="true",customPixels=document.body.dataset.customPixels==="true";\nfunction valid(card){return (card.dataset.profile!=="true"||usernameField.reportValidity())&&card.querySelector("form").reportValidity();}\nfunction render(card){\n  const params=new URLSearchParams({theme:document.getElementById("theme").value});\n  if(card.dataset.profile==="true")params.set("username",usernameField.value);\n  for(const field of card.querySelectorAll("[data-param]")){if(!field.disabled)params.set(field.dataset.param,field.type==="checkbox"?String(field.checked):field.value);}\n  const url=location.origin+"/api/"+card.dataset.component+"?"+params,markdown="!["+card.dataset.component+"]("+url+")";\n  const img=card.querySelector("img"),error=card.querySelector(".error"),status=card.querySelector(".status");\n  card.querySelector("code").textContent=markdown;card.querySelector(".open").href=url;\n  status.textContent="";\n  card.querySelector(".copy").onclick=async()=>{try{await navigator.clipboard.writeText(markdown);status.textContent="Copied";}catch{status.textContent="Select and copy the Markdown manually.";}};\n  const reason=card.dataset.profile==="true"&&!profileAvailable?"GitHub data is not configured.":card.dataset.execution==="compute"&&!customPixels?"Compute-heavy previews are disabled on this deployment.":"";\n  if(reason){img.hidden=true;img.removeAttribute("src");error.hidden=false;error.textContent=reason;return;}\n  error.textContent="Preview unavailable. Check parameters or server configuration.";error.hidden=true;img.hidden=false;\n  img.onload=()=>{error.hidden=true};img.onerror=()=>{error.hidden=false};img.src=url;\n}\nfor(const card of cards){\n  if(card.dataset.execution==="pre-rendered"&&!customPixels){for(const field of card.querySelectorAll("[data-param]"))if(field.dataset.param!=="format")field.disabled=true;}\n  card.querySelector("form").addEventListener("submit",e=>{e.preventDefault();if(valid(card))render(card);});\n}\nglobalForm.addEventListener("submit",e=>{e.preventDefault();for(const card of cards)if(valid(card))render(card);});\nfor(const card of cards)render(card);';
import { themeNames } from '../themes/index.ts';
import type { Component, ParameterSpec } from '../core/types.ts';
import { escapeXml } from '../renderers/svg.ts';
import type { Registry } from '../core/registry.ts';
const esc = escapeXml;
function input(name: string, spec: ParameterSpec): string {
  const id = esc(name),
    label = esc(spec.label),
    value = esc(String(spec.default));
  if (spec.type === 'enum')
    return (
      '<label>' +
      label +
      '<select data-param="' +
      id +
      '">' +
      spec.values
        .map(
          (v) =>
            '<option value="' +
            esc(v) +
            '"' +
            (v === spec.default ? ' selected' : '') +
            '>' +
            esc(v) +
            '</option>',
        )
        .join('') +
      '</select></label>'
    );
  if (spec.type === 'boolean')
    return (
      '<label class="check"><input type="checkbox" data-param="' +
      id +
      '"' +
      (spec.default ? ' checked' : '') +
      '>' +
      label +
      '</label>'
    );
  if (spec.type === 'integer')
    return (
      '<label>' +
      label +
      '<input data-param="' +
      id +
      '" type="number" min="' +
      spec.min +
      '" max="' +
      spec.max +
      '" step="1" value="' +
      value +
      '" required></label>'
    );
  return (
    '<label>' +
    label +
    '<input data-param="' +
    id +
    '" maxlength="' +
    spec.maxLength +
    '" value="' +
    value +
    '"></label>'
  );
}
function componentCard(c: Component): string {
  const fmt = c.previewFormat ?? c.defaultFormat ?? c.formats[0];
  return (
    '<article data-component="' +
    esc(c.id) +
    '" data-profile="' +
    c.requiresProfile +
    '" data-execution="' +
    (c.execution ?? 'dynamic') +
    '"><header><span class="tag">' +
    esc(c.category ?? 'component') +
    '</span><h2>' +
    esc(c.title) +
    '</h2><p>' +
    esc(c.description ?? '') +
    '</p></header><form class="config"><label>Format<select data-param="format">' +
    c.formats.map((f) => `<option${f === fmt ? ' selected' : ''}>${f}</option>`).join('') +
    '</select></label>' +
    Object.entries(c.parameters ?? {})
      .map(([name, spec]) => input(name, spec))
      .join('') +
    '<button>Apply</button></form><div class="preview"><img loading="lazy" decoding="async" alt="' +
    esc(c.title) +
    '" ' +
    (c.dimensions ? `width="${c.dimensions.width}" height="${c.dimensions.height}"` : '') +
    '><p class="error" hidden>Preview unavailable. Check parameters or server configuration.</p></div><code></code><div class="actions"><button type="button" class="copy">Copy Markdown</button><a class="open" target="_blank" rel="noopener noreferrer">Open image</a></div><small class="status" role="status"></small></article>'
  );
}
export function gallery(
  registry: Registry,
  configuration: { customPixels: boolean; profileAvailable: boolean },
): string {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ProfileForge</title><style>:root{color-scheme:light dark;font:15px system-ui;--border:#8885;--surface:#8881}*{box-sizing:border-box}[hidden]{display:none!important}body{max-width:1120px;margin:40px auto;padding:0 20px}h1{font-size:clamp(28px,5vw,42px);margin-bottom:8px}h2{font-size:19px;margin:8px 0}p{line-height:1.55}form,.actions{display:flex;gap:12px;flex-wrap:wrap;align-items:end}label{display:grid;gap:5px;font-size:12px}label.check{display:flex;align-items:center}input,select,button{font:inherit;padding:8px;border:1px solid var(--border);border-radius:6px;max-width:100%}input[type=number]{width:104px}button{cursor:pointer}button:disabled{cursor:not-allowed;opacity:.5}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,450px),1fr));gap:18px;margin-top:24px}article{min-width:0;border:1px solid var(--border);border-radius:12px;padding:20px;display:flex;flex-direction:column;gap:12px}article p{margin:0}.tag{font-size:11px;text-transform:uppercase;letter-spacing:.08em;opacity:.7}.preview{min-height:110px;display:grid;place-items:center;overflow:auto;background:var(--surface);border-radius:6px;padding:8px}img{display:block;max-width:100%;height:auto;image-rendering:pixelated}code{display:block;overflow-wrap:anywhere;padding:10px;background:var(--surface);font-size:12px}small{opacity:.8}.error{color:#c55}.notice{border:1px solid var(--border);padding:10px;border-radius:6px}</style></head><body data-custom-pixels="' +
    configuration.customPixels +
    '" data-profile-available="' +
    configuration.profileAvailable +
    '"><h1>ProfileForge</h1><p>Pixel dioramas and configurable GitHub profile README components.</p>' +
    (configuration.profileAvailable
      ? ''
      : '<p class="notice">GitHub data is not configured. Pixel scenes and decorations work without a token.</p>') +
    (!configuration.customPixels
      ? '<p class="notice">This deployment serves default pre-rendered pixel scenes. Custom scene parameters are available in Node.js or on an explicitly enabled Worker.</p>'
      : '') +
    '<form id="global" novalidate><label>GitHub username<input id="username" value="Kukutx" required maxlength="39" pattern="(?!.*--)[a-zA-Z0-9](?:[a-zA-Z0-9\\-]{0,37}[a-zA-Z0-9])?"></label><label>Theme<select id="theme">' +
    themeNames.map((name) => `<option>${esc(name)}</option>`).join('') +
    '</select></label><button>Update all</button></form><main>' +
    registry.list().map(componentCard).join('') +
    '</main><p><small>Pixel scenes adapted from <a href="https://pixelplays.games/">Pixel Plays</a> (MIT). <a href="/api/manifest">Component manifest</a></small></p><script>' +
    galleryScript +
    '</script></body></html>'
  );
}
