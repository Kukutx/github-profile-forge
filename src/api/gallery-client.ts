/**
 * Browser script of the gallery, kept as plain JavaScript text: serializing a TypeScript function would
 * pick up bundler helpers. Controls carry their parameter name in data-param and their default in
 * data-default; only values that differ from the default go into image URLs. What this deployment cannot
 * show or change is decided in gallery.ts and read from the markup (data-unavailable, disabled controls).
 * Previews follow committed changes, not keystrokes: every distinct URL can be a render on the server.
 */
export const galleryClientScript = String.raw`
(() => {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const body = document.body;
  const customPixels = body.dataset.customPixels === 'true';
  const username = $('#username');
  const theme = $('#theme');
  const locale = $('#locale');
  const advice = $('.advice');
  const showcase = $('[data-showcase]');
  const cards = $$('article[data-component]');
  const prefers = (query) => matchMedia('(prefers-' + query + ')').matches;
  const offers = (select, value) => [...select.options].some((option) => option.value === value);

  // A visitor whose system is dark starts on the dark image theme, and one who asked for less motion on
  // still images. On a narrow screen the options start folded, so the next image is a short scroll away.
  if (prefers('color-scheme: dark') && offers(theme, 'dark')) theme.value = 'dark';
  if (prefers('reduced-motion: reduce'))
    for (const format of $$('select[data-param=format]'))
      if (format.value === 'gif' && offers(format, 'png')) format.value = 'png';
  if (matchMedia('(max-width: 899px)').matches) for (const options of $$('details.options')) options.open = false;

  // Shareable state: ?username=&theme=&locale= on the gallery page itself. The theme is always written,
  // since the one a visit starts with depends on the visitor.
  const query = new URLSearchParams(location.search);
  if (query.get('username')) username.value = query.get('username');
  if (offers(theme, query.get('theme'))) theme.value = query.get('theme');
  if (offers(locale, query.get('locale'))) locale.value = query.get('locale');
  function remember() {
    const state = new URLSearchParams();
    if (username.value) state.set('username', username.value);
    state.set('theme', theme.value);
    if (locale.value !== 'en') state.set('locale', locale.value);
    const next = location.pathname + '?' + state;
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
  // Why a preview did not load. An error the service draws as an image shows as one, so this is for an
  // answer that is no image; the service's own errors carry the whole message in their title.
  async function explain(card, url) {
    const error = $('.error', card), prefix = 'ProfileForge error: ';
    error.textContent = 'The preview could not be loaded. Check the options, or try again in a moment.';
    try {
      const answer = new DOMParser().parseFromString(await (await fetch(url)).text(), 'image/svg+xml');
      const title = $$('title', answer).map((t) => t.textContent).find((text) => text.startsWith(prefix));
      if (title && $('img', card).getAttribute('src') === url) error.textContent = title.slice(prefix.length);
    } catch {}
  }

  const written = new Map();
  const COPIED = 'Copied to the clipboard.';
  function say(card, text, quiet) {
    const status = $('.status', card);
    status.classList.toggle('sr', !!quiet);
    status.textContent = text;
  }
  /** Writes the snippet in the chosen notation, as text. */
  function write(card) {
    const tab = $('[role=tab][aria-selected=true]', card);
    $('code', card).textContent = written.get(card)[tab.dataset.kind];
    $('[role=tabpanel]', card).setAttribute('aria-labelledby', tab.id);
    $('.copy .kind', card).textContent = tab.textContent;
    say(card, '');
  }
  function preview(card, url) {
    const img = $('img', card), error = $('.error', card);
    if (card.dataset.profile === 'true' && !username.value.trim()) {
      card.classList.remove('loading');
      img.hidden = true;
      img.removeAttribute('src');
      error.hidden = false;
      error.textContent = 'Enter a GitHub username above to preview this card.';
      return;
    }
    // A preview that failed is asked for again even when its address is the same.
    if (img.getAttribute('src') !== url || img.hidden) {
      card.classList.add('loading');
      img.src = url;
    }
    error.hidden = true;
    img.hidden = false;
  }
  function render(card) {
    const s = snippets(card);
    written.set(card, s);
    write(card);
    $('.open', card).href = s.url;
    if (card.dataset.unavailable !== undefined) return;
    card.dataset.theme = theme.value;
    preview(card, s.preview);
    if (!showcase || showcase.dataset.showcase !== card.dataset.component) return;
    showcase.dataset.theme = theme.value;
    showcase.hidden = $('img', card).hidden;
    $('img', showcase).src = s.preview;
    $('code', showcase).textContent = s.markdown;
  }

  /** The first field that keeps a card from being drawn, the username included; undefined if none. */
  function invalid(card) {
    const fields = $$('[data-param]', card);
    if (card.dataset.profile === 'true') fields.unshift(username);
    for (const field of fields)
      if (field.dataset.pattern !== undefined)
        field.setCustomValidity(
          new RegExp(field.dataset.pattern, 'u').test(field.value.trim()) ? '' : 'Does not match the expected format.',
        );
    return fields.find((field) => !field.checkValidity());
  }
  /** Draws a card from its controls, or says which one is in the way; report also takes the visitor to it. */
  function update(card, report) {
    const field = invalid(card), problem = $('.problem', card);
    if (problem)
      problem.textContent =
        field && field !== username ? 'Not updated. ' + field.labels[0].textContent + ': ' + field.validationMessage : '';
    if (!field) render(card);
    else if (report) {
      for (let fold = field.closest('details'); fold; fold = fold.parentElement.closest('details')) fold.open = true;
      field.reportValidity();
    }
  }
  function advise() {
    advice.textContent = username.checkValidity()
      ? ''
      : 'Enter a GitHub username: letters, digits and single hyphens, up to 39 characters.';
  }
  function updateAll() {
    advise();
    if (username.checkValidity()) remember();
    for (const card of cards) update(card, false);
  }
  function showHandle() {
    for (const handle of $$('[data-handle]'))
      handle.textContent = username.checkValidity() && username.value ? username.value : 'you';
  }

  for (const card of cards) {
    const form = $('form', card), img = $('img', card), copy = $('.copy', card), tabs = $$('[role=tab]', card);
    img.addEventListener('load', () => card.classList.remove('loading'));
    img.addEventListener('error', () => {
      const url = img.getAttribute('src');
      if (!url) return;
      card.classList.remove('loading');
      img.hidden = true;
      $('.error', card).hidden = false;
      explain(card, url);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      update(card, true);
    });
    form.addEventListener('change', () => update(card, false));
    for (const text of $$('input[data-type=color]', card)) {
      const picker = text.previousElementSibling;
      picker.addEventListener('input', () => {
        text.value = picker.value.slice(1);
      });
      picker.addEventListener('change', () => text.dispatchEvent(new Event('change', { bubbles: true })));
      // The swatch shows a typed color too; it has no room for transparency.
      text.addEventListener('input', () => {
        const hex = normalizeColor(text.value);
        if (/^[0-9a-f]{3,4}$/.test(hex)) picker.value = '#' + [...hex.slice(0, 3)].map((c) => c + c).join('');
        else if (/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(hex)) picker.value = '#' + hex.slice(0, 6);
      });
    }
    const choose = (tab) => {
      for (const other of tabs) {
        other.setAttribute('aria-selected', String(other === tab));
        other.tabIndex = other === tab ? 0 : -1;
      }
      write(card);
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => choose(tab));
      tab.addEventListener('keydown', (event) => {
        const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: -1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        const next = tabs.at(to % tabs.length);
        next.focus();
        choose(next);
      });
    });
    copy.addEventListener('click', async () => {
      const code = $('code', card);
      try {
        await navigator.clipboard.writeText(code.textContent);
        say(card, COPIED, true);
        copy.classList.add('copied');
        setTimeout(() => {
          copy.classList.remove('copied');
          if ($('.status', card).textContent === COPIED) say(card, '');
        }, 1600);
      } catch {
        getSelection().selectAllChildren(code);
        say(card, 'The clipboard is out of reach. The snippet is selected: press Ctrl+C or Cmd+C.');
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
    updateAll();
    username.reportValidity();
  });
  theme.addEventListener('change', updateAll);
  username.addEventListener('change', updateAll);
  username.addEventListener('input', showHandle);
  locale.addEventListener('change', () => {
    applyLocale();
    updateAll();
  });
  applyLocale();
  advise();
  showHandle();
  for (const card of cards) render(card);
})();
`;
