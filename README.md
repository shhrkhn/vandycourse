# VandyCourse

Chrome extension that adds Rate My Professors ratings to Vanderbilt YES and builds class schedules from the sections you save.

![Demo: toggling the extension injects an RMP rating badge next to each instructor in a YES course-search table](docs/demo/demo.gif)

**What it solves:** picking classes normally means copying every instructor's name into Rate My Professors in a second tab — this puts the rating right on the row you're already reading.

## Live demo

**https://shaheerkhan.org/vandycourse/demo/** — a static mock of the YES results table with a "Simulate extension" toggle. No install, no Vanderbilt login, no extension required. Data on that page is fabricated and the instructor names are fictional.

## Stack

TypeScript, Chrome Manifest V3 and Vite. The build includes the YES content script, a service worker and the planner tab. No runtime dependencies or framework.

## Starboard

- Injects one badge per instructor cell (`td.classInstructor`) on `more.app.vanderbilt.edu`, appended after the name.
- Badge shows a star rating — `★ 4.4` — color-coded by tier: green ≥ 4.0, amber 3.0–3.9, red < 3.0, grey when the professor has no ratings or no RMP profile.
- Hover tooltip carries the matched professor's name and department, rating out of 5 with the number of ratings, difficulty out of 5, and "would take again" percent when RMP reports one.
- The badge is a link to the professor's RMP profile (`ratemyprofessors.com/professor/{id}`), opened in a new tab.
- Name matching normalizes YES's `Last, First M.` format, strips diacritics and suffixes, and queries RMP scoped to Vanderbilt's school ID. Candidates are then scored on the name alone: the last name must match, and first-name agreement adds to the score — only an exact first-and-last match is treated as `high` confidence. Anything weaker (last name only, or a first initial) is flagged `low` — dashed badge border plus a "possible name mismatch — verify on RMP" line in the tooltip. `Staff`, `TBA`, and `TBD` are skipped.
- Results are cached in `chrome.storage.local` with a **7-day TTL**; the service worker caps lookups at 3 concurrent requests and queues the rest.
- A debounced `MutationObserver` on `#searchClassSectionsResults` plus `pushState`/`replaceState`/`popstate` hooks re-badge new rows when YES updates results without a full page load.

## Chart

1. Add candidate sections to your YES cart. Open Chart from the extension icon and click **Load YES cart** with a signed-in YES tab in the same browser window. To plan from saved sections, use **Save to Chart** on YES search results and select **Use saved courses** if the cart is already loaded.
2. Select the courses you'd consider taking and enter how many classes you want.
3. Set the hours you're available on each day in Nashville time, then click **Find schedules**.
4. Compare up to three ranked schedules. The planner uses one section per course and checks every listed meeting for conflicts. Sections with TBA or unrecognized meeting times are skipped. Sections without a usable professor rating use 3.0 for ranking and appear as unrated.
5. For a schedule built from your live cart, click **Apply to YES cart** and review the sections to remove. Confirm to keep the selected schedule in your cart. Check availability, prerequisites, linked labs and any waitlist rules in YES before registering.

The search runs locally and uses no AI. If it hits its search limit, it labels the results as incomplete.

Set an **Enrollment reminder** in the planner for the time YES gives you. The form takes your device's local time and shows the Nashville equivalent. Clicking the Chrome notification opens YES, where you can review your cart and enroll. The reminder was inspired by Brian Tang's [Anchor Down](https://github.com/brianntangg/anchor-down).

## Anchor

1. Add your classes in YES or apply a schedule from Chart. Open **In Cart** while signed in.
2. Open **Anchor** and review the cart. Pick **Enroll or waitlist** for YES to enroll you if a seat is open or request a waitlist spot if the class is full. Use **Enroll only** to decline a waitlist. Sections start at **Do not enroll** until you choose them.
3. If your enrollment window is open, click **Enroll now** to apply your choices and submit immediately. To schedule enrollment, enter the appointment from YES Enrollment Dates in Central time and click **Drop Anchor**. Keep Chrome and the signed-in YES tab open. Use **Cancel** on the cart or in the planner to disarm it.
4. At the appointment the extension refreshes your YES tab once. In the refreshed page it opens **In Cart** and verifies the term and sections. It then opens the section menus, applies your choices, and waits for the native **Submit** button before clicking it once. Verify the final status in YES.

The planner, YES panel, tab title, badge and Chrome notifications show progress. **Hide** collapses the panel. Turn off **Show Anchor in YES** in the planner to remove the launcher. To stop an armed timer, use **Cancel Anchor**. Chrome keeps the computer awake while the timer is armed. **Alt+X** opens the cart from your YES tab for manual registration. Arming a new timer replaces one that is still waiting. If the tab closes, the term or cart changes, or YES does not expose the expected controls, enroll manually. YES decides which classes you can enroll in, and the result summaries distinguish classes that left the cart from classes still in it.

Chrome permissions cover storage, alarms, desktop notifications, keeping the computer awake during scheduled enrollment, and YES and Rate My Professors host access.

## YES appearance

Open **Appearance** to customize YES Class Search and In Cart. Choose **Original**, **Minimal**, or **Redesign**, then pick a palette for that layout. **Original** with **Vanderbilt (original)** restores YES’s own appearance. Minimal adds the VandyCourse registration toolbar, grouped course sections, and a responsive course layout. Redesign adds a responsive Class Search with filters, seat availability, and a weekly preview of the cart and enrolled sections. Other palettes style the full registration page. Changes apply in open YES tabs and keep the existing controls and registration flow.

## Install / run locally

Load it unpacked:

```bash
npm install
npm run build      # -> dist/
```

**Chrome:** `chrome://extensions` → enable Developer mode → **Load unpacked** → select `dist/`.

Then open a YES class-search page and run a search.

Other scripts:

```bash
npm run dev        # rebuild all extension entry points on change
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

Saved class sections and reminder times stay in Chrome's local extension storage. The only external lookup sends instructor names to Rate My Professors. See the [privacy policy](https://shaheerkhan.org/vandycourse/).

## License and disclaimer

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Shaheer Khan.

VandyCourse is an independent, unofficial tool. It is not affiliated with, endorsed by, or sponsored by Vanderbilt University or Rate My Professors. "Rate My Professors" and "Vanderbilt" are the property of their respective owners.
