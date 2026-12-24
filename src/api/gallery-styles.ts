import { themes, themeNames } from '../themes/index.ts';

/**
 * Style sheet of the gallery. The page is served under `default-src 'none'`: no external fonts, images,
 * scripts or data: URLs, so decoration is drawn with CSS only. A test reads the custom properties of :root
 * and checks their contrast (WCAG AA) in light and dark.
 */
const base = `
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
:root{color-scheme:light dark;--bg:#f6f8fa;--surface:#fff;--sunken:#f6f8fa;--field:#fff;--line:#d1d9e0;--edge:#818b98;--ink:#1f2328;--muted:#59636e;--accent:#bc4c00;--tint:#fff1e5;--solid:#1f2328;--on-solid:#fff;--danger:#b42318;--hover:rgba(31,35,40,.06);--shadow:0 1px 2px rgba(31,35,40,.04),0 14px 32px -22px rgba(31,35,40,.22);--lift:0 1px 2px rgba(31,35,40,.05),0 28px 56px -28px rgba(31,35,40,.3);
--stage:var(--surface);--stage-ink:var(--ink);--stage-muted:var(--muted);--stage-line:var(--line);
--sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;--gutter:clamp(16px,4vw,32px)}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--surface:#151b23;--sunken:#0d1117;--field:#0d1117;--line:#30363d;--edge:#656c76;--ink:#f0f6fc;--muted:#9198a1;--accent:#f0883e;--tint:#2b1a0c;--solid:#f0f6fc;--on-solid:#0d1117;--danger:#ff8b82;--hover:rgba(240,246,252,.08);--shadow:none;--lift:0 28px 56px -28px #000}}
html{-webkit-text-size-adjust:100%;scroll-padding-top:78px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 var(--sans);overflow-wrap:break-word}
h1,h2,h3,p,ol,ul,figure{margin:0}
a{color:inherit;text-underline-offset:3px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.wrap{width:min(1180px,100% - 2*var(--gutter));margin-inline:auto}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.icon{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.skip{position:absolute;left:var(--gutter);top:-64px;z-index:20;padding:10px 14px;border-radius:8px;background:var(--solid);color:var(--on-solid);font-weight:600}
.skip:focus{top:8px}

.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;padding-block:14px}
.brand{display:inline-flex;align-items:center;gap:10px;font-size:17px;font-weight:700;letter-spacing:-.01em;text-decoration:none}
.brand svg{width:20px;height:20px;color:var(--accent)}
.links{display:flex;align-items:center;gap:2px;font-size:14px;font-weight:500}
.links a,.jump a{display:inline-flex;align-items:center;gap:6px;padding:8px 10px;border-radius:8px;color:var(--muted);text-decoration:none;white-space:nowrap}
.links a:hover,.jump a:hover{color:var(--ink);background:var(--hover)}

.hero{display:grid;gap:clamp(28px,4vw,56px);align-items:center;padding-block:clamp(12px,2.4vw,28px) clamp(24px,3.4vw,44px)}
.pitch{display:grid;gap:18px;justify-items:start;min-width:0}
.eyebrow{font:600 12px/1.4 var(--mono);letter-spacing:.1em;text-transform:uppercase;color:var(--accent)}
h1{font-size:clamp(32px,4.6vw,52px);line-height:1.06;letter-spacing:-.035em;font-weight:750;text-wrap:balance}
.lede{font-size:clamp(16px,1.5vw,18px);line-height:1.6;color:var(--muted);max-width:54ch;text-wrap:pretty}
.steps{list-style:none;padding:0;display:grid;gap:8px;counter-reset:step;font-size:15px}
.steps li{display:flex;align-items:center;gap:10px;counter-increment:step}
.steps li::before{content:counter(step);display:grid;place-items:center;width:22px;height:22px;flex:none;border-radius:6px;background:var(--tint);color:var(--accent);font:700 12px/1 var(--mono)}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin-top:2px}
.facts{display:flex;flex-wrap:wrap;gap:4px 18px;padding:0;list-style:none;font:500 12.5px/1.5 var(--mono);color:var(--muted)}
.readme{display:none;min-width:0;border:1px solid var(--stage-line);border-radius:14px;background:var(--stage);color:var(--stage-ink);box-shadow:var(--lift);overflow:hidden}
.readme figcaption{display:flex;align-items:center;gap:8px;padding:11px 16px;border-bottom:1px solid var(--stage-line);font:500 13px/1.4 var(--mono);color:var(--stage-muted)}
.readme figcaption b{font-weight:600;color:var(--stage-ink)}
.readme .line{display:block;margin:14px 16px 0;padding:9px 12px;border:1px dashed var(--stage-line);border-radius:8px;font:12px/1.5 var(--mono);color:var(--stage-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.readme .shot{display:grid;place-items:center;min-height:220px;padding:8px 16px 14px}
.readme img,.stage img{display:block;max-width:100%;height:auto;image-rendering:pixelated}
@media(min-width:960px){.hero.split{grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr)}.readme{display:block}}

button,.btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:38px;padding:0 14px;border:1px solid var(--edge);border-radius:9px;background:var(--surface);color:var(--ink);font:600 14px/1 var(--sans);text-decoration:none;white-space:nowrap;cursor:pointer}
button:hover,.btn:hover{background:var(--sunken)}
.primary,.primary:hover{border-color:var(--solid);background:var(--solid);color:var(--on-solid)}
.primary:hover{opacity:.86}
label,legend{font-size:12.5px;font-weight:600;line-height:1.35;color:var(--muted)}
input,select{border:1px solid var(--edge);border-radius:8px;background-color:var(--field);color:var(--ink);font:14px/1.4 var(--sans)}
input:not([type=checkbox]),select{width:100%;min-width:0;min-height:38px;padding:0 10px}
::placeholder{color:var(--muted);opacity:1}
select{appearance:none;padding-right:28px;text-overflow:ellipsis;background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(135deg,var(--muted) 50%,transparent 50%);background-position:calc(100% - 15px) 50%,calc(100% - 10px) 50%;background-size:5px 5px;background-repeat:no-repeat}
select option{background:var(--field);color:var(--ink)}
input[type=checkbox]{width:18px;height:18px;margin:0;flex:none;accent-color:var(--accent)}
input:disabled,select:disabled{border-color:var(--line);background-color:var(--sunken);color:var(--muted);cursor:not-allowed}
input:user-invalid{border-color:var(--danger);box-shadow:inset 0 0 0 1px var(--danger)}
.group:has(:user-invalid){border-color:var(--danger);box-shadow:inset 0 0 0 1px var(--danger)}
.group :user-invalid{box-shadow:none}

.toolbar{position:sticky;top:0;z-index:10;border-block:1px solid var(--line);background:var(--bg);background:color-mix(in srgb,var(--bg) 92%,transparent);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
.toolbar form{display:flex;align-items:center;gap:8px 10px;padding-block:10px}
.group{display:flex;align-items:center;min-width:0;border:1px solid var(--edge);border-radius:9px;background:var(--field)}
.group:focus-within{outline:2px solid var(--accent);outline-offset:1px}
.group label{display:flex;align-items:center;padding-left:12px;font-size:13px;white-space:nowrap}
.group input,.group select{border:0;outline:0;background-color:transparent}
.group.name{flex:1 0 230px;max-width:280px}
.group.theme select{width:112px}
.group.locale select{width:122px}
.short{display:none}
.jump{display:none;min-width:0;margin:-4px -4px -4px auto;padding:4px;gap:2px;overflow-x:auto;scrollbar-width:none;font-size:13.5px;font-weight:500}
.advice{color:var(--danger);font-size:13.5px;line-height:1.4}
.advice:not(:empty){padding-bottom:10px}
@media(min-width:1160px){.jump{display:flex}}
@media(max-width:719px){.toolbar button,.cta,.facts{display:none}.toolbar form{gap:8px}}
@media(max-width:899px){.long{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.short{display:inline-flex}.group label{padding-left:10px}.group.name{flex:1.35 1 0;max-width:none}.group.theme{flex:1 1 0}.group.locale{flex:1.1 1 0}.group input{padding:0 6px 0 4px}.group.theme select,.group.locale select{width:100%;padding:0 20px 0 6px;background-position:calc(100% - 12px) 50%,calc(100% - 7px) 50%}}
@media(max-width:479px){.links{gap:0;margin-right:-6px}.links a{gap:4px;padding-inline:6px}}
@media(max-width:379px){.links a:first-child{display:none}.group.theme .short,.group.locale .short{display:none}.group label{padding-left:8px}}

main{padding-bottom:8px}
.category{padding-top:32px}
.category>header{display:grid;gap:4px;margin-bottom:16px}
h2{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:clamp(20px,2.2vw,24px);line-height:1.2;letter-spacing:-.02em}
.count{padding:4px 8px;border-radius:999px;background:var(--hover);color:var(--muted);font:600 12px/1 var(--mono);letter-spacing:0}
.category>header p,.empty{max-width:70ch;color:var(--muted);font-size:15px}
.empty{padding-block:48px}
.notice{display:grid;grid-template-columns:auto minmax(0,1fr);gap:2px 14px;margin-bottom:16px;padding:16px 18px;border:1px solid var(--line);border-radius:12px;background:var(--surface);font-size:14.5px;line-height:1.55}
.notice .icon{grid-row:span 2;width:28px;height:28px;padding:6px;border-radius:8px;background:var(--tint);color:var(--accent)}
.notice strong{font-size:15px}
.notice p{grid-column:2;max-width:84ch;color:var(--muted)}
.notice a,.hint a{color:var(--ink);font-weight:600}

.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr));gap:16px}
article{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr);min-width:0;border:1px solid var(--line);border-radius:14px;background:var(--surface);box-shadow:var(--shadow)}
article>header{display:grid;gap:6px;padding:18px 18px 16px}
h3{font-size:17px;line-height:1.3;letter-spacing:-.01em}
article>header p{color:var(--muted);font-size:14.5px;line-height:1.5}
article>header .meta{font:500 12px/1.4 var(--mono)}
.stage{position:relative;display:grid;place-items:center;min-width:0;min-height:clamp(150px,44vw,256px);padding:16px;border-block:1px solid var(--stage-line);background:var(--stage);color:var(--stage-ink);transition:background-color .2s}
.stage img{transition:opacity .2s}
.loading .stage img{opacity:.45}
.loading .stage::after{content:"";position:absolute;top:14px;right:14px;width:16px;height:16px;border:2px solid var(--stage-muted);border-right-color:transparent;border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(1turn)}}
.error{max-width:44ch;color:var(--stage-muted);font-size:14px;line-height:1.5;text-align:center}
.snippet{display:grid;gap:10px;padding:14px 18px 18px}
.bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px}
[role=tablist]{display:inline-flex;gap:2px;padding:3px;border-radius:9px;background:var(--hover)}
[role=tab]{min-height:32px;padding:0 12px;border-color:transparent;border-radius:7px;background:none;color:var(--muted);font-size:13px}
[role=tab]:hover{background:none;color:var(--ink)}
[role=tab][aria-selected=true]{border-color:var(--edge);background:var(--surface);color:var(--ink)}
.open{display:inline-flex;align-items:center;gap:6px;min-height:38px;margin-left:auto;color:var(--muted);font-size:14px;font-weight:500}
.open:hover{color:var(--ink)}
.copy{display:inline-grid}
.copy .idle,.copy .done{grid-area:1/1;display:inline-flex;align-items:center;justify-content:center;gap:8px}
.copy .done,.copy.copied .idle{visibility:hidden}
.copy.copied .done{visibility:visible}
.code{padding:10px 12px;border:1px solid var(--line);border-radius:9px;background:var(--sunken)}
code{display:block;font:12.5px/1.6 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere;-webkit-user-select:all;user-select:all}
.status,.problem{color:var(--muted);font-size:13px;line-height:1.4}
.status:empty,.problem:empty{display:none}
.problem{color:var(--danger)}

.config{display:grid;gap:10px;align-content:start;padding:0 18px 18px}
details{min-width:0;border:1px solid var(--line);border-radius:10px}
summary{display:flex;align-items:center;gap:8px;min-height:40px;padding:0 12px;border-radius:9px;color:var(--ink);font-size:13.5px;font-weight:600;list-style:none;cursor:pointer}
summary:hover{background:var(--hover)}
summary::-webkit-details-marker{display:none}
summary::after{content:"";width:7px;height:7px;margin-left:auto;border-right:1.5px solid;border-bottom:1.5px solid;transform:translateY(-2px) rotate(45deg);transition:transform .15s}
details[open]>summary::after{transform:translateY(2px) rotate(-135deg)}
.inner{display:grid;gap:12px;padding:4px 10px 12px}
.fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:end}
.field{display:grid;gap:5px;min-width:0}
.field.wide{grid-column:1/-1}
.field.check{display:flex;align-items:center;gap:8px;min-height:38px}
.field.check label{color:var(--ink);font-size:14px;font-weight:500}
fieldset.field{display:grid;grid-template-columns:repeat(auto-fill,minmax(106px,1fr));gap:0 4px;margin:0;padding:4px 8px 6px;border:1px solid var(--line);border-radius:8px}
legend{padding:0 4px;margin-left:-4px}
fieldset .field.check{gap:6px;min-height:30px}
fieldset .field.check label{font-size:13.5px;font-weight:400}
.color{display:grid;grid-template-columns:38px minmax(0,1fr)}
.color input[type=color]{min-height:38px;padding:4px;border-right:0;border-radius:8px 0 0 8px;cursor:pointer}
.color input[type=text]{border-radius:0 8px 8px 0}
.color:has(input[type=text]:placeholder-shown) input[type=color]{opacity:0}
.color:has(input[type=text]:placeholder-shown){border-radius:8px;background:linear-gradient(to top right,transparent calc(50% - 1px),var(--edge) calc(50% - 1px),var(--edge) calc(50% + 1px),transparent calc(50% + 1px)) 9px 50%/20px 20px no-repeat,var(--field);box-shadow:inset 0 0 0 1px var(--edge)}
.color:has(input[type=text]:disabled:placeholder-shown){background-color:var(--sunken);box-shadow:inset 0 0 0 1px var(--line)}
.apply{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.apply .problem{flex:1 1 180px}
.config:has(>.options):not(:has(details[open])) .apply button{display:none}
.hint{color:var(--muted);font-size:13px;line-height:1.5}
@media(max-width:719px){.copy{order:1;flex:1 1 100%}}
@media(min-width:900px){article{grid-template-columns:minmax(0,1fr) 420px;grid-template-rows:auto 1fr}article>header{grid-area:1/2;padding:22px 24px 14px}.output{grid-area:1/1/span 2/2;border-right:1px solid var(--line)}.hold{position:sticky;top:61px}.stage{min-height:clamp(250px,42vh,336px);padding:24px;border-top:0;border-radius:13px 0 0}.snippet{padding:14px 20px 20px}.config{grid-area:2/2;padding:0 24px 24px}}

article[data-unavailable]{grid-column:auto;grid-template-columns:minmax(0,1fr);grid-template-rows:auto;align-content:start;box-shadow:none}
article[data-unavailable]>header{grid-area:auto;padding:18px 20px 8px}
article[data-unavailable] .stage{display:block;min-height:0;padding:0 20px;border:0;background:none}
article[data-unavailable] .error{display:flex;align-items:center;gap:8px;max-width:none;color:var(--muted);font-size:13px;text-align:left}
article[data-unavailable] .error::before{content:"";width:8px;height:8px;flex:none;border:2px solid;border-radius:50%;opacity:.75}
article[data-unavailable]>details{margin:14px 20px 18px}
article[data-unavailable] :is(.config,.snippet){grid-area:auto;padding:0}

.own{display:grid;gap:12px 24px;align-items:center;margin-top:44px;padding:24px;border:1px solid var(--line);border-radius:14px;background:var(--surface)}
.own h2{margin-bottom:6px;font-size:19px}
.own p{max-width:72ch;color:var(--muted);font-size:15px}
@media(min-width:760px){.own{grid-template-columns:minmax(0,1fr) auto}}
footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;padding-block:28px 48px;color:var(--muted);font-size:13.5px}
footer nav{display:flex;flex-wrap:wrap;gap:8px 18px}

@media(pointer:coarse),(max-width:719px){button,.btn,.open,.field.check,fieldset .field.check,summary,.links a,.jump a,[role=tab]{min-height:44px}input:not([type=checkbox]),select{min-height:44px;font-size:16px}.color{grid-template-columns:44px minmax(0,1fr)}.color input[type=color]{min-height:44px}.color:has(input[type=text]:placeholder-shown){background-position:12px 50%,0 0}input[type=checkbox]{width:22px;height:22px}}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:smooth}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{transition:none!important;animation:none!important}}
`.replace(/\n\s*/g, '');

const stage = (name: keyof typeof themes) => {
  const t = themes[name];
  return `{--stage:${t.bg};--stage-ink:${t.fg};--stage-muted:${t.muted};--stage-line:${t.border}}`;
};
/** Preview stages take the selected image theme's own background, so an image sits there as it will in a README. */
const stages =
  themeNames.map((name) => `[data-theme="${name}"]${stage(name)}`).join('') +
  `[data-theme="auto"]${stage('light')}@media(prefers-color-scheme:dark){[data-theme="auto"]${stage('dark')}}`;

export const galleryStyles = base + stages;
