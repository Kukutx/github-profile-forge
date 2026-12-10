/**
 * Browser script of the gallery, kept as plain JavaScript text: serializing a TypeScript function would
 * pick up bundler helpers. Controls carry their parameter name in data-param and their default in
 * data-default; only values that differ from the default go into image URLs.
 */
export const galleryClientScript = String.raw`
(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const body = document.body;
  const profileAvailable = body.dataset.profileAvailable === 'true';
  const customPixels = body.dataset.customPixels === 'true';
  const username = $('#username');
  const theme = $('#theme');
  const locale = $('#locale');
  const cards = $$('article[data-component]');

  // Shareable state: ?username=&theme=&locale= on the gallery page itself.
  const query = new URLSearchParams(location.search);
  if (query.get('username')) username.value = query.get('username');
  if (query.get('theme') && [...theme.options].some((o) => o.value === query.get('theme'))) theme.value = query.get('theme');
  if (query.get('locale') && [...locale.options].some((o) => o.value === query.get('locale'))) locale.value = query.get('locale');
  function remember() {
    const state = new URLSearchParams();
    if (username.value) state.set('username', username.value);
    if (theme.value !== 'light') state.set('theme', theme.value);
    if (locale.value !== 'en') state.set('locale', locale.value);
    const next = location.pathname + (state.toString() ? '?' + state : '');
    if (next !== location.pathname + location.search) history.replaceState(null, '', next);
  }

  function valueOf(field) {
    if (field.dataset.type === 'set')
      return $$('input[type=checkbox]', field).filter((box) => box.checked).map((box) => box.value).join(',');
    if (field.type === 'checkbox') return String(field.checked);
    return field.value.trim();
  }
  function normalizeColor(value) {
    const v = value.trim().toLowerCase().replace(/^#/, '');
    return v;
  }
  function imageUrl(card, themeName) {
    const params = new URLSearchParams();
    if (card.dataset.profile === 'true') params.set('username', username.value.trim());
    if (themeName !== 'light') params.set('theme', themeName);
    for (const field of $$('[data-param]', card)) {
      if (field.disabled) continue;
      let value = valueOf(field);
      if (field.dataset.type === 'color') value = normalizeColor(value);
      if (field.dataset.param === 'format') {
        if (value !== card.dataset.defaultFormat) params.set('format', value);
        continue;
      }
      if (value !== field.dataset.default) params.set(field.dataset.param, value);
    }
    const qs = params.toString();
    return location.origin + '/api/' + card.dataset.component + (qs ? '?' + qs : '');
  }
  function escapeHtml(value) {
    return value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }
  function formatOf(card) {
    return $('[data-param=format]', card).value;
  }
  // theme=auto: SVG follows the viewer's scheme by itself; raster images need a <picture> element, and
  // so do pre-rendered scenes where custom rendering is off (only their light and dark files exist).
  function snippets(card) {
    const title = card.dataset.title;
    const auto = theme.value === 'auto';
    const prebuilt = card.dataset.execution === 'pre-rendered' && !customPixels;
    if (auto && (formatOf(card) !== 'svg' || prebuilt)) {
      const light = imageUrl(card, 'light'), dark = imageUrl(card, 'dark');
      const html =
        '<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="' + escapeHtml(dark) + '">\n' +
        '  <img alt="' + escapeHtml(title) + '" src="' + escapeHtml(light) + '">\n</picture>';
      return { preview: matchMedia('(prefers-color-scheme: dark)').matches ? dark : light, markdown: html, html, url: light };
    }
    const url = imageUrl(card, theme.value);
    return {
      preview: url,
      markdown: '![' + title.replace(/[[\]]/g, '') + '](' + url + ')',
      html: '<img alt="' + escapeHtml(title) + '" src="' + escapeHtml(url) + '">',
      url,
    };
  }
  async function explain(card, url) {
    const error = $('.error', card);
    error.textContent = 'Preview unavailable.';
    try {
      const response = await fetch(url);
      const text = await response.text();
      // Error images carry the whole message in their title.
      const message = /<title>ProfileForge error: ([^<]*)<\/title>/.exec(text);
      if (message) {
        const box = document.createElement('textarea');
        box.innerHTML = message[1];
        error.textContent = box.value;
      }
    } catch {}
  }
  function reasonDisabled(card) {
    if (card.dataset.profile === 'true' && !profileAvailable) return 'GitHub data is not configured on this deployment.';
    if (card.dataset.profile === 'true' && !username.value.trim()) return 'Enter a GitHub username above to preview this card.';
    if (card.dataset.execution === 'compute' && !customPixels) return 'Compute-heavy previews are disabled on this deployment.';
    return '';
  }
  function render(card) {
    const img = $('img', card), error = $('.error', card), status = $('.status', card), code = $('code', card);
    const tabs = $$('[role=tab]', card);
    const s = snippets(card);
    const kind = tabs.find((t) => t.getAttribute('aria-selected') === 'true')?.dataset.kind ?? 'markdown';
    code.textContent = kind === 'html' ? s.html : s.markdown;
    $('.open', card).href = s.url;
    status.textContent = '';
    const reason = reasonDisabled(card);
    if (reason) {
      img.hidden = true;
      img.removeAttribute('src');
      error.hidden = false;
      error.textContent = reason;
      return;
    }
    error.hidden = true;
    img.hidden = false;
    card.classList.add('loading');
    img.onload = () => card.classList.remove('loading');
    img.onerror = () => {
      card.classList.remove('loading');
      img.hidden = true;
      error.hidden = false;
      explain(card, s.preview);
    };
    if (img.getAttribute('src') !== s.preview) img.src = s.preview;
    else card.classList.remove('loading');
  }
  function valid(card) {
    return (card.dataset.profile !== 'true' || username.reportValidity()) && $('form', card).reportValidity();
  }

  for (const card of cards) {
    const form = $('form', card);
    // Default pre-rendered scenes cannot take custom options unless the deployment renders them.
    if (card.dataset.execution === 'pre-rendered' && !customPixels)
      for (const field of $$('[data-param]', card)) if (field.dataset.param !== 'format') field.disabled = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (valid(card)) render(card);
    });
    form.addEventListener('change', () => {
      if (form.checkValidity()) render(card);
    });
    for (const picker of $$('input[type=color]', card)) {
      const text = picker.nextElementSibling;
      picker.addEventListener('input', () => {
        text.value = picker.value.slice(1);
      });
      picker.addEventListener('change', () => text.dispatchEvent(new Event('change', { bubbles: true })));
    }
    for (const tab of $$('[role=tab]', card))
      tab.addEventListener('click', () => {
        for (const other of $$('[role=tab]', card)) other.setAttribute('aria-selected', String(other === tab));
        render(card);
      });
    $('.copy', card).addEventListener('click', async () => {
      const status = $('.status', card);
      try {
        await navigator.clipboard.writeText($('code', card).textContent);
        status.textContent = 'Copied';
      } catch {
        status.textContent = 'Select the snippet and copy it manually.';
      }
    });
  }
  function applyLocale() {
    for (const select of $$('select[data-param=locale]')) select.value = locale.value;
  }
  // The page's language applies to every card when it changes; a language chosen on one card stays
  // through other changes, such as the theme or the username.
  $('#global').addEventListener('submit', (event) => {
    event.preventDefault();
    if (username.value && !username.reportValidity()) return;
    remember();
    for (const card of cards) render(card);
  });
  theme.addEventListener('change', () => {
    remember();
    for (const card of cards) render(card);
  });
  locale.addEventListener('change', () => {
    applyLocale();
    remember();
    for (const card of cards) render(card);
  });
  applyLocale();
  for (const card of cards) render(card);
})();
`;
