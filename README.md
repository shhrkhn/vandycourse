# Vandy RMP Integration

Browser extension that shows Rate My Professors ratings inline next to instructor names in Vanderbilt YES class search.

![Demo: toggling the extension injects an RMP rating badge next to each instructor in a YES course-search table](docs/demo/demo.gif)

**What it solves:** picking classes normally means copying every instructor's name into Rate My Professors in a second tab — this puts the rating right on the row you're already reading.

## Live demo

**https://shaheerrrrr.github.io/vandy-rmp-integration/demo/** — a static mock of the YES results table with a "Simulate extension" toggle. No install, no Vanderbilt login, no extension required. Data on that page is fabricated and the instructor names are fictional.

## Stack

TypeScript, Manifest V3, Vite (two IIFE bundles: content script + service worker). No runtime dependencies, no framework. Cross-browser: Chrome/Chromium and Firefox — the manifest carries a `browser_specific_settings.gecko` block (`strict_min_version` 140.0) and declares both `background.service_worker` and `background.scripts`.

## What it does

- Injects one badge per instructor cell (`td.classInstructor`) on `more.app.vanderbilt.edu`, appended after the name.
- Badge shows a star rating — `★ 4.4` — color-coded by tier: green ≥ 4.0, amber 3.0–3.9, red < 3.0, grey when the professor has no ratings or no RMP profile.
- Hover tooltip carries the matched professor's name and department, rating out of 5 with the number of ratings, difficulty out of 5, and "would take again" percent when RMP reports one.
- The badge is a link to the professor's RMP profile (`ratemyprofessors.com/professor/{id}`), opened in a new tab.
- Name matching normalizes YES's `Last, First M.` format, strips diacritics and suffixes, and queries RMP scoped to Vanderbilt's school ID. Candidates are then scored on the name alone: the last name must match, and first-name agreement adds to the score — only an exact first-and-last match is treated as `high` confidence. Anything weaker (last name only, or a first initial) is flagged `low` — dashed badge border plus a "possible name mismatch — verify on RMP" line in the tooltip. `Staff`, `TBA`, and `TBD` are skipped.
- Results are cached in `chrome.storage.local` with a **7-day TTL**; the service worker caps lookups at 3 concurrent requests and queues the rest.
- A debounced `MutationObserver` on `#searchClassSectionsResults` plus `pushState`/`replaceState`/`popstate` hooks re-badge new rows when YES updates results without a full page load.

Permissions requested: `storage`, plus host access to `ratemyprofessors.com` and `more.app.vanderbilt.edu`. Nothing else. No analytics, no developer-operated server.

## Install / run locally

Load it unpacked:

```bash
npm install
npm run build      # -> dist/ (content.js, service-worker.js, manifest.json, icons/)
```

**Chrome / Edge:** `chrome://extensions` → enable Developer mode → **Load unpacked** → select `dist/`.

**Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `dist/manifest.json`. Temporary add-ons are cleared when Firefox restarts.

Then open a YES class-search page and run a search.

Other scripts:

```bash
npm run dev        # rebuild both bundles on change
npm run typecheck  # tsc --noEmit
```

### Demo page and GIF

```bash
npm run demo:serve # static server; preview at http://localhost:4173/demo/
npm run demo:gif   # re-records docs/demo/demo.gif end to end
```

`demo:gif` drives the demo page with Playwright and encodes the capture with ffmpeg. One-time setup after `npm install`:

```bash
npx playwright install chromium
```

ffmpeg does not need to be installed — the `ffmpeg-static` devDependency provides a binary. A system `ffmpeg` on `PATH` is used if present, and `FFMPEG_PATH` overrides both.

## Privacy

The extension collects nothing, has no accounts, and sends no data anywhere except the instructor-name lookup to Rate My Professors. Full policy: **https://shaheerrrrr.github.io/vandy-rmp-integration/**

## License and disclaimer

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Shaheer Khan.

Vandy RMP Integration is an independent, unofficial tool. It is not affiliated with, endorsed by, or sponsored by Vanderbilt University or Rate My Professors. "Rate My Professors" and "Vanderbilt" are the property of their respective owners.
