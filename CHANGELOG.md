# Changelog

## 0.4.11

### Improved

- The gallery is easier to use. It opens with what ProfileForge does and three steps to use it, and groups the images into pixel scenes, GitHub data cards and decorations. The username, theme and language stay at the top of the screen while you scroll. On a wide screen the options stand beside the image, and the image, its snippet and the **Copy** button stay in view while you change them; on a phone the options start folded, so the next image is a short scroll away.
- The copy button says what it copies, **Copy Markdown** or **Copy HTML**, and turns into **Copied**. Without access to the clipboard, the snippet is selected so that Ctrl+C or Cmd+C copies it.
- Each preview stands on the background of its theme, as it will in a README on that color.
- A value the gallery cannot use, such as 99 seconds per line, is named next to the **Apply** button with the reason. Before, the field only turned red, and the image and the snippet stayed as they were.
- A new username is applied when you leave its field, without pressing **Update all**.
- A color that is not set shows as an empty swatch instead of black, and the swatch follows a color you type.
- Options that a deployment cannot change, such as the seed of a pre-built pixel scene, are folded under one line that says so. A deployment without a GitHub token shows its data cards last, with the reason above them.
- The Markdown and HTML tabs work with the arrow keys, and a link at the top skips to the images.

### Changed

- The gallery starts on the `dark` theme for visitors whose system is dark, and on PNG instead of GIF scenes for visitors who asked for reduced motion; the snippets it writes follow. Once you change the username, theme or language, the address of the gallery always names the theme, so a shared address shows everyone the same.
- An image with a single format no longer shows a **Format** menu with one entry.

### Fixed

- **Update all** tries a preview again that did not load. It showed a broken image, since the address was the same.

### Development

- `tests/gallery.test.ts` checks the page: one labelled control per parameter, the reasons for what a deployment cannot show, escaping, the content security policy, and the contrast of its colors (WCAG AA) in light, dark and every theme. `npm run test:browser` also checks live updates, colors, copying, theme and motion preferences, load failures, and phone screens from 320 pixels.

## 0.4.10

### Fixed

- Typing banner: text in Bengali, Malayalam, Khmer, Devanagari, Gujarati, Gurmukhi, Oriya, Tamil, Telugu, Kannada, Sinhala, Burmese or Ethiopic is no longer squeezed until its letters overlap, and Arabic, Hebrew and Tibetan are no longer drawn stretched, up to twice as wide in the default font. Each line was fitted to an estimate made for Latin letters: a third of the real width for Malayalam, almost twice the real width for Arabic. The estimate now knows these scripts, and what is still missing is made up by scaling the letters, not by moving them into each other. In the browsers and fonts of Windows these lines are now mostly within a fifth of their real width; short words and some fonts differ more, and Arabic in the default font can still be half again as wide.
- Typing banner: in a line that mixes Hebrew with Latin text, numbers, brackets or flags, such as `Hi שלום you`, the cursor stands next to the letter just typed. It followed one direction for the whole line and could stand 250 pixels away. A line with Arabic is still uncovered in one sweep.
- The other cards use the same estimate, so a title in those Indic and Southeast Asian scripts is made smaller to fit. A long one can still run a little past the edge of the card, most of all in Malayalam.

## 0.4.9

### Improved

- Pixel scene GIFs are much smaller and look the same: Balote from 620 to 51 KB and Rooftop Laundry from 830 to 87 KB at the default settings, so a README shows them sooner. A frame now stores only the rectangle that changed, and the compression uses the whole code table of the format. With `bg=transparent` they shrink too, less where figures uncover the page behind them.
- Encoding the built-in scenes takes a third to two thirds of the time it took.

## 0.4.8

### New

- The Balote and Rooftop Laundry GIFs, and any other pixel scene's, loop without a jump. The clip used to cut from its last frame to its first: players, balls and washing jumped, and the cut changed 3 (laundry) to 7 (balote) times as many pixels as an ordinary step between two frames. The end of the clip now dissolves, pixel by pixel, into the moments before its first frame. The first frame shows the same moment as before, and the files are less than 1% larger at the default settings. `loop=false` gives the plain clip.

### Development

- `loop` is now a parameter of every pixel scene, so a scene of your own can no longer declare a parameter with that name, and has room for 18 parameters of its own instead of 19.
- A test decodes the default GIF of every pixel scene and fails when the step from the last frame to the first is larger than the steps inside the clip.

## 0.4.7

### New

- `typing?repeat=false` types the banner once and keeps the last line, as `repeat=false` does in readme-typing-svg; the cursor keeps blinking, and readers who ask for reduced motion see that last line.

### Fixed

- The typing banner types one whole character at a time, in whatever font the reader's browser picks, for text in Latin, Greek, Cyrillic, Hebrew, Thaana, Chinese, Japanese, Korean, Thai, Lao, Khmer, Tibetan, Devanagari, Bengali or Malayalam, with digits, punctuation, symbols and emoji. It was revealed by a smooth sweep, so most moments of the typing showed a letter cut in half. Each character is now its own element, shown at its step; an accented letter, a Devanagari conjunct or an emoji sequence is one character, and right-to-left text is typed from the right. A line with letters of any other script, such as Arabic, Kannada, Tamil, Sinhala or Burmese, is still uncovered by a sweep, as before: their letters join or combine across characters, and Firefox and WebKit draw them apart when each character is a separate element. The cursor still stands where the width estimate puts the end of the typed text: right after it for Latin, Cyrillic or Greek text in the monospace font and for CJK text alone in any font; otherwise it can be up to about 10 pixels off, over the last letter or after a gap. In Firefox and WebKit, letters that kerning would bring closer, as in `AV`, stand up to a few pixels apart in the animated line. The image is larger: 2.7 KB instead of 1.0 KB by default; for eight lines of 49 characters about 70 KB instead of 10 KB, and twice that with `theme=auto` (about 140 KB instead of 20 KB); it takes about 1.5 ms to build instead of 1 ms (Node 26).
- Spaces, tabs or line breaks in a row count as one space, as the image draws them. The line was sized for each of them, so it was drawn stretched.
- A line with right-to-left text in the `sans-serif` or `serif` font scales its letters to the estimated width, as a monospace line does, instead of changing the space between them. Firefox squeezed right-to-left letters together, over each other in an Arabic line drawn in a fifth of its width, and also in an Arabic word inside an English line; Chrome drew Arabic letters unjoined.
- The command line no longer suggests a format an image does not have: `typing --out banner.png` said to pass `--format png`, which then failed. It now says that the typing banner is SVG only and that the file should end in `.svg`.

### Development

- Following the extension guide no longer breaks `npm test`: a test still expected exactly nine images. The test that the README lists every image never failed, since its pattern also matched an empty string; it now looks for the image's row in the Images table. The guide says to name a new theme in the README's `theme` row, and a test now checks that row, not the whole README.
- `npm run test:browser` also checks that a typing banner of several lines shows one line at a time, inline and as an image.

## 0.4.6

### Fixed

- The gallery's own address takes `theme` and `locale` spelled as images take them: `?locale=zh`, `zh_CN`, `cn` or `pt` and `?theme=Dark` were ignored, and the gallery showed English and the light theme. The address now changes to the canonical spelling (`?locale=zh-CN`), and a value no image takes is left out of it.
- In the gallery, a language chosen on one card went back to the page's language when the theme changed or **Update all** was pressed. It now stays until the page's language changes.
- On Cloudflare Workers, a render whose client leaves before it ends (an image proxy that stops waiting for a slow GitHub load, a reader who closes the page) now finishes, for up to 30 seconds more: its data stays in the memory of that Worker instance and the image goes into the edge cache of that location, so later requests served there do not load it from GitHub again, and its load slot is freed when it ends. Before, the runtime could cancel the load, and each new request started it again.

### Changed

- `locale` matching works out the script and region of the card languages once instead of on every request: about 6 µs instead of 65 µs for a language not spelled exactly (Node 26), with the same results.

### Development

- The tests of two builds that find the same stale asset lock order the builds' steps instead of racing them 25 times: they no longer depend on the machine's load, take about 0.1 seconds instead of 7, and each ordering is tested every run (the old test still passed with two of the three guards removed). The ended build in these tests has a process id no system assigns, instead of the id of a process that has just exited, which a busy machine may give to a new process.
- `npm run test:browser` also checks card languages and the gallery's canonical address, and `scripts/smoke-worker.sh` the redirect to it in the Workers runtime. A test checks that a HEAD or 304 answer to a cache miss still stores the whole image.

## 0.4.5

### New

- `/health` reports the deployed Worker version as `versionId` (from the `VERSION_METADATA` binding), so a deploy can check which version answers. It is left out where there is no such binding, such as on Node.

### Fixed

- `locale` accepts other spellings and regions of a language, as README authors write them: `zh`, `zh_CN` and `zh-Hans` give Simplified Chinese; `zh-HK` and `zh-Hant` Traditional Chinese; `pt` and `pt-PT` Brazilian Portuguese; `en-US`, `de-AT` and the like their language; `cn` and `kr` work as in github-readme-stats. `locale=zh` used to show "Invalid locale". Every spelling shares the cached image of its language.
- A value outside a list says which values work, such as "layout must be list or compact" or "theme must be light, dark, …"; a format an image does not have names the ones it has.
- The bodies of failed GitHub responses are released. On Node (the CLI and `npm run dev`) each failed request kept its connection open until garbage collection; Workers close them at the end of the request.
- The README says that custom pixel scenes (`ALLOW_PIXEL_RENDER=1`) need the Workers Paid plan: each takes from about 0.1 seconds of CPU (SVG, PNG) to over a second (GIF), the free plan allows 10 ms.
- A GitHub load whose request the runtime cancels can no longer hold one of the 16 concurrent loads for ever: a slot older than a minute is freed. Otherwise 16 such loads would have made every profile not yet in memory answer 503 until the Worker instance was recycled (not observed; Cloudflare may cancel work when a client disconnects).

### Development

- A Deploy workflow deploys `master` to Cloudflare once CI has passed, checks the live service (`scripts/check-live.sh`: the version and Worker version id on `/health`, and a data card) and rolls back if the deploy or the check fails; its secrets live in a `production` environment that only `master` may use (README, "Deploy from GitHub Actions").
- `scripts/smoke-worker.sh` writes the locale as READMEs often do (`zh_Hant`), so it also checks the language matching in the Workers runtime, and says what came back when the data card does not reach GitHub.

## 0.4.4

### Fixed

- Data cards (stats, streak, heatmap, languages, the snake and the others that read GitHub) failed on Cloudflare Workers with "GitHub API request failed or timed out": the request asked for a redirect mode Workers refuse, so it never left. This affected copies deployed from commit 5ec07c1 (the last 0.2.0 commit, 2026-12-08) through 0.4.3; a copy deployed from one of them needs 0.4.4 or later. Node (the CLI and the local server) was not affected. The worker smoke test now sends a request to GitHub, so CI catches this.

## 0.4.3

### New

- Six more themes: `dimmed`, `dracula`, `tokyonight`, `gruvbox`, `catppuccin`, `solarized`, and `theme=auto`, which follows the reader's light or dark mode (SVG; the gallery writes a `<picture>` element for PNG and GIF).
- Color overrides on every card (`bg`, `fg`, `muted`, `border`, `accent`, `snake`, five `levels`), `title`, `hide_title`, `hide_border` and `radius`.
- Cards in eleven languages (`locale`), with numbers and dates in the reader's format.
- `stats`: choose the rows with `show`, including contributions by kind (commits, pull requests, issues, reviews, private).
- `streak` shows the dates of the current and longest streak; `heatmap` has month and weekday labels; `activity` has month labels; `languages` has `exclude` and a compact layout.
- `typing`: several lines in turn (`lines`), `pause`, a blinking cursor, font, size, centering and banner size.
- Pixel scenes take a background color or `transparent` (GIF transparency included).
- `docs/parameters.md`, generated from the code, lists every parameter.

### Fixed

- Data cards no longer fail on most days of the week: GitHub's rolling year starts on a Sunday and can hold up to 372 days, more than the old limit of 367.
- README images that fail now show the reason: GitHub's image proxy hid every error card as a broken image.
- Each client has its own budget, so one client can no longer exhaust the service for everyone, and an optional shared ceiling (`GLOBAL_LIMITER`) keeps many clients together from using up the GitHub token; only GitHub requests and heavy renders count, so switching themes or languages in the gallery is never rate limited.
- Parameters a component does not use (such as the cache buster `v=2`, `username` on the typing banner, or GIF frames on a PNG) are ignored instead of failing; choices match in any case (`theme=Dark`), error cards included.
- GIF-only `frames` and `fps` no longer fail or split the cache for PNG and SVG.
- Long logins, titles and language names stay inside their card; language shares add up to 100%.
- Text in Cyrillic, Greek, accented Latin and emoji is no longer stretched in the typing banner; right-to-left text is revealed from the right; empty text is refused.
- A rejected or refused GitHub token says so, and only real rate limits are reported as such; rate limits wait for GitHub's reset time or `Retry-After` (seconds or a date); a repository created during reading asks for a retry.
- A build killed half-way no longer blocks later builds, and two builds that find its lock never run at once; the error names the lock.
- The CLI reports mistakes in one line, accepts `--cursor` and `--no-motion`, values starting with `-`, an output folder, and refuses a file extension that does not match the format.
- `scripts/smoke-worker.sh` and `npm run test:browser` work on Windows and leave no processes behind.
- An empty calendar says so on the snake card; `/health` stays JSON when the cache namespace is misconfigured.
- `theme=auto` leaves text that looks like an id reference alone; on a pixel scene where custom rendering is off it says to use a `<picture>`, which the gallery now writes.
- The gallery no longer has a built-in username (set `DEFAULT_USERNAME`), applies theme changes at once, and names its repeated buttons for screen readers.

### Development

- Biome formats and lints the code (`npm run lint`, also in CI).
- Tests no longer hard-code the number of components or themes.

Earlier releases are described in the git history.
