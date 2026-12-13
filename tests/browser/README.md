# Browser acceptance

`birth-entry.flows.spec.mjs` exercises age-only and year-only entry, lunar date resolution, two matching civil dates, annual readings and the linked assessment against the real Service. It verifies that 修改 selects the submitted year in a prefilled draft, 补全生日 focuses the first missing date part, and an actual click on the scrim discards edits while preserving the comparison table. The layouts are checked in a 400×640 light panel, a 400×860 dark panel and a 1366×900 workstation. Set `YUNQI_BROWSER_CHANNEL=chrome` for installed Chrome.

This suite checks the approved read-only Workbench with a real local Service,
the real calendar adapter, and Vite's same-origin proxy. It covers workflow
completion and visible UI behavior. It does not establish expert rule approval,
clinical validation, production hosting readiness, or a complete WCAG audit.

## Run

The [motion acceptance guide](../../docs/motion-acceptance.md) defines the
required 1×, 2× and 4× CPU workflows and the separate 1× Windows frame gate.
The 6× observation and 10× / 20× stress diagnostics use a separate Playwright
configuration. The default browser matrix never selects those projects.

Use Node.js 22.12 or newer and the repository's pnpm version.

```text
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test:browser
```

On Linux, install browser system dependencies with
`pnpm exec playwright install --with-deps chromium`.

Focused commands also build the current sources first:

```text
pnpm test:browser:flows
pnpm test:browser:visual
```

After a successful build, use the runner directly for a focused iteration:

```text
pnpm exec playwright test --project=panel-light --grep annual-result
```

The default browser is the Chromium revision bundled with the pinned
Playwright version. A local machine can also run its installed Edge or Chrome
in an isolated temporary browser profile. For example, in PowerShell:

```powershell
$env:YUNQI_BROWSER_CHANNEL = 'msedge'
pnpm test:browser
Remove-Item Env:YUNQI_BROWSER_CHANNEL
```

The optional channel accepts only `msedge` or `chrome`. The environment record
names the channel used; an Edge run is not reported as bundled Chromium.

When the pinned browser download is unavailable, an installed browser can be
selected explicitly with `YUNQI_BROWSER_EXECUTABLE=/absolute/path/to/chromium`.
Do not combine this with a channel. The evidence records the executable and
each test records the actual browser version; report the failed download and
the installed-browser run separately. CI keeps its default bundled Chromium.

## Owned environment

- Service and the frontend HTTP server each bind `127.0.0.1` on an OS-assigned
  port. The suite never reuses or stops an existing development service.
- Vite runs as middleware behind the owned HTTP listener. Vite's own `port: 0`
  resolves to a default port, so it cannot provide this isolation guarantee.
- The Vite dependency cache is unique to the run. Ambient API-origin overrides
  are disabled for this test environment.
- HMR is disabled, and `server.ws.server` binds Vite's WebSocket transport to
  the same owned HTTP listener. In Vite 8, `server.hmr: false` alone still
  permits a listener on the default WebSocket port. Disabling the transport
  while the pinned Vite 8.1.5 dev client is injected produced a runtime error;
  sharing the ephemeral listener preserves the client without using that port.
- The Service receives the fixed system-clock epoch `1705759642000`, whose API
  canonical input is `2024-01-20T22:07:22+08:00`. Test code does not calculate
  domain results or invent a second rule oracle. The birth rollover scenarios
  override the clock per request on the owned loopback service, so fixtures can
  place the clock read and comparison POST on opposite sides of midnight.
  The real handlers generate the complete, internally consistent responses.
- The browser uses `America/New_York`; assertions verify the API's canonical
  Beijing time is displayed without browser-zone reinterpretation.
- Teardown closes owned listeners and Vite and records `cleanupPassed`.
- Success paths use real HTTP responses. Outage cases inject a synthetic `503`.
  The questionnaire retries its first failed scoring request with the same answers and reveals the real result. A pending case delays one real request. These are
  explicit transport fault tests, not service reliability measurements.
- The birth-linked assessment in the constitution tab regression also delays delivery of one real
  scoring response while birth inputs create a new session. It verifies that
  the older response cannot restore discarded answers or results.

## Coverage

| Area | Assertions |
| --- | --- |
| Current | Root redirect, canonical Beijing time, annual/current cards, DTO boundary/countdown subtitles (remaining days and same-day clocks), movement relation text/tone, ratio-based hard-edge fill (±1px, no gradient), folded stages, six disclosures with Enter/Space, sources and SPA original-text drill-down |
| Annual | Direct entry defaults to the current API's YunQi year; current outage keeps the empty selector and manual recovery; real 2024/2025 responses; six radio choices with keys; exact API boundaries; URL, year-change focus, history/reload and 1900/2100 bounds |
| Rule trace | Real 2025 `GUEST_GENERATES_HOST` retains `客生主` and API `客生主，相得`; rule and Contract versions remain separate |
| Invalid year | Malformed/unsupported years send no business query; a valid selection recovers |
| Specified time | Submit-only; required input; explicit POST and minute/second normalization; pending/duplicate prevention; dirty-result hiding; sanitized error/retry and real unsupported-year recovery |
| Birth | Segmented numeric date/optional styled known time; no native date/radio inputs; submitted summary, edit/year focus and clear/expand; single-candidate metadata and all boundary candidates with canonical intervals; symmetric annual/period readings; edits hide old results; shell primary switches from 查看对照 to 同时测评体质 |
| Constitution | Male and female entry cards and two expandable entry notes. Current and birth context appear with nine-dimension progress, shared-item counts and current memberships. The anchored edition-change popover shows the answer count and is tested in both themes. Coverage includes opening motion, outside dismissal, focus on cancel or Escape, positioning without native anchors and direct return when zero answers exist. One question per screen with 26 applicable answers, keys 1–5, focus-only arrows, Previous and reduced motion, without native date or radio inputs. The first question retains magnetic hover and the vertical return. Later questions stay stationary with 140ms confirmation and hover resumes on physical pointer movement. The 3px ribbon and percentage appear beside the question number while the dimensions are collapsed, including after resize and manual toggles. The last answer triggers scoring, which can be retried on error. Edition changes and ending clear the answers. |
| Same-page assessment | Lazy single questionnaire, no nested forms/current re-query, response snapshot, shared answer controls with standalone assessment, end/reopen/reset and stale response isolation |
| Answer controls | Previous and End share a 44px row beneath the choices. At 400px light and 320px dark, opening and cancelling confirmation preserves the geometry of the row, choices and notes. Checks cover Escape, focus restoration, keyboard confirmation and all three motion modes. |
| Result/actions (D3/F5) | Real scoring responses for 1/2/6/7 biased matches in standalone and birth sessions at 400×640; one-line 30px title without ellipsis, scored mixed-type chips, tied maxima emphasized together, expandable scoring criteria, programmatic title focus without an outline, right-aligned tendency chips; descending score order, 52px / track / 36px rows with 8px bars and 30/40 ticks, and left-aligned balanced note; aligned context columns and inline dots with separately labelled Dahan candidates; no sex-change eyebrow, snapshot disclosure; pinned actions and content → actions → footer order, axe scans |
| Navigation | Three segments with `aria-current`; deterministic drill-down return; no-query inquiry and not-found; skip link and keyboard scrolling; collapse/expand focus, draft/scroll retention, no summary fetch |
| Foundations and oracles | Common-font requests, on-demand complete local fonts and rendered common/rare glyphs in both families; token measurements in both themes; type-scale rejection cases; root `pnpm test` runs four synthetic layout-fixture regressions |
| Craft (D5) | Tabular API times, date fields, year selector, answer progress and scores; narrow display separators with original book-title dots retained; quote-start trimming when supported; mouse/Tab theme focus in both themes; 140ms ease-out motion and zero reduced-motion transitions; DEV host background (production CSS exclusion runs with the Workbench build) |
| Runtime | Owned same-origin requests, no external resource requests, unhandled page errors or unexpected console errors; injected errors allowed only for the exact endpoint/status |
| Visual | Screenshots and type scale for every state; main text without seconds/milliseconds, canonical time attributes and exact calculation details; 1366×768 submitted birth headings and first annual-movement row in viewport; horizontal overflow, control fitting, single-line annual values and stage times; targets and primary-button count; interactive focus targets keep a 2px ring, with the two programmatic heading exceptions below; axe WCAG 2.1 A/AA scans |

### Visual states

`workbench.visual.spec.mjs` covers 27 panel states and one compact notch capture
in each panel/workstation project. The dedicated notch suite captures the
compact and preview states in both themes. Five real November snapshots (2023–2027) cover all five annual elements. The desktop LCD ring stays emerald across years, uses the server-supplied annual fraction and leaves its center empty. The two-character year label sits alongside it in both layers. An annual query without an instant displays a neutral track. Both themes check the borderless relation colors and the inset stage strip. The longest relation labels are measured in the expanded strip.

| Prototype / area | Test states |
| --- | --- |
| ① Current default | `current`, `current-stage-facts` (real calculated 2026-11-18 snapshot) |
| ② Original text | `current-classics`, `annual-classics` |
| ③ Birth/current | `birth-entry`, `birth-result` (also captures the expanded relation matrix and shared citation), `birth-boundary`, `birth-classics`, `birth-annual-classics` |
| ④ Questionnaire in progress | `constitution-entry`, `constitution-questions`, `birth-assessment`, `constitution-snapshots-expanded` (current and birth cards with a leap-day interval) |
| ⑤ Constitution result / last question | `constitution-last-question`, `constitution-result`, `birth-assessment-last-question`, `birth-assessment-result` |
| ⑥ Top-edge notch | `compact-notch` in the panel matrix and both notch states in `top-notch` |
| ⑦ Workstation placement | All 27 panel states in `workstation-light`, `workstation-768` and `workstation-1080`; submitted birth first-screen check at 768 high and both current cards visible at heights ≥ 900 |
| Annual drill-down | `annual-entry`, `annual-result`, `annual-invalid`, `annual-error` |
| Specified-time drill-down | `calculate-entry`, `calculate-result`, `calculate-error`, `calculate-dirty` |
| Planning / not-found drill-down | `inquiry`, `not-found` (direct load) |

## UI refactor migration

Migration is complete: projects use the panel matrix below; only the
`compact-notch` capture uses the fixed 416×184 notch host. There are no demo responsive projects. Historical screenshots
are retained as evidence only, not as an approved visual baseline.

| Project | Viewport | Theme / states |
| --- | --- | --- |
| `panel-light` | 400 × 860 | Light, 27 panel states |
| `panel-dark` | 400 × 860 | Dark, 27 panel states |
| `panel-min-height` | 400 × 640 | Light, 27 panel states; current content scrolls while header, navigation and footer stay fixed |
| `top-notch` | 416 × 184 in both states | Both themes, fixed black body and transparent host |
| `workstation-light` | 1366 × 900 | Light, 27 states; 400px panel at the right edge |
| `workstation-768` | 1366 × 768 | Light, 27 states; same right-edge panel, submitted birth headings and annual-movement row fit in the first screen |
| `workstation-1080` | 1920 × 1080 | Light, 27 states; same right-edge panel |

F6 adds a compact notch capture to each of the six panel/workstation projects. The
`panel-dark` project collects all six requested references: current, current-stage
classics, submitted birth (`1980-03-12`), answering, result and compact notch. It switches
themes with the application button and asserts `data-theme`, independently of
system preference. Constitution checks retain the shared disclosure order and
left edges, whole current-qi phrases, full accessible type lists, and seven-match
reference cells of equal height with at most two summary lines.

The Tauri notch stays centered on the monitor's physical top edge. Compact and preview share a fixed
416 × 184 logical-pixel host. The compact body is 187.6 × 36 and the preview body is 372 × 168.
The concave ears extend 7px per side when compact and 10px per side in preview. The browser suite checks both
themes, transparent corners, top-edge hover, and the notch-specific [ring and typography](../../docs/design/notch/README.md),
whole-surface activation, rapid re-entry, keyboard opening,
Escape, restoration and WCAG 2.1 A/AA. At 100%, 125%, 150% and 200% display scale, each `*-ink-dpr-*` JSON attachment records the vertical center of painted text, progress rings, qi markers, separators and the expand arrow. The optical check scans the device-scale PNG inside text ranges and marker bounds. It allows one logical pixel for mixed font sizes plus half a physical pixel for rasterization. The 2026 snapshot covers solid annual fire and metal, hollow guest metal and the compound relation. The light and dark runs also sample the expand pill’s top edge, interior and keyboard focus indicator during keyboard, hover and pressed interaction.

Windows checks measure native position
and input separately from the browser's logical geometry. On an isolated Windows
test desktop in the [selected Windows Sandbox guest](../../desktop/README.md#真实输入与点击回执) with the installed WebView smoke-test kit, start the tested binary
with its local CDP endpoint and run `desktop/verify-window-geometry.ps1 -Phase Notch`.
Set `YUNQI_TEST_EXE` to that executable and `YUNQI_TEST_DEBUG_ENDPOINT` when the
endpoint differs from `http://127.0.0.1:19382`. The check moves the physical pointer
to the top edge, verifies stable window bounds and the transparent hit regions in both states, then single-clicks
the summary, black padding and painted ear to restore the panel. It sends both native activation states to the notch and checks composited fringe pixels against a controlled backdrop.

The current inventory, verified with `--list` on 2026-12-02, is
**233 flow/foundation/oracle tests in each of three motion projects,
28 capability tests, 168 panel/workstation visual/accessibility tests, and
18 notch tests: 913 tests in 41 files**. The four PR #34 interruption/layout
files below add 39 cases to the previously recorded 874-test inventory.
The inventory includes cases skipped when their motion or capability
preconditions do not apply. These are test cases and repeated state checks,
not independent clinical samples. Reproduce the inventory without launching
a browser (global setup and browser assertions do not run):

```text
pnpm exec playwright test --list
pnpm exec playwright test --list --project=flows-chromium
pnpm exec playwright test --list --project=flows-reduced-chromium
pnpm exec playwright test --list --project=flows-off-chromium
pnpm exec playwright test --list --project=motion-capability-chromium
pnpm exec playwright test --list --grep @visual
```

E3's `current-stage-facts` uses the unmodified response from the real Service's
`learning/calculate` endpoint as a snapshot at `learning/current`. It retains a
visible partial fill at 400×860, 1366×768 and 1920×1080 (and the other panel
projects), with the existing type-scale, layout, screenshot and axe gates.
Three stage-facts flows exercise that snapshot and qi/movement end-date clocks;
the default current state still uses the runner's original fixed system clock.

F2's `current-classics` and `annual-classics` replay the real 2026-11-18
calculation in the same way. These and both birth reading scopes run at
400×860, 1366×768 and 1920×1080 (and the other panel projects). K01 checks
the current/neutral badges, original → interpretation → source order, serif/sans
font stacks, and ≥4.5:1 label/badge contrast in both themes. The trailing notice
stays visible while scrolling and expanding full passages.

F4's `constitution-questions` and birth-linked `birth-assessment` capture question 5
with five retained answers in every panel project, including 400×860,
1366×768 and 1920×1080. They check the merged two-column context, nine progress
cells, 48px options with five 7px degree dots, the question-only accent header
and ≥4.5:1 header contrast. Two theme flows exercise the 140ms digit advance:
the new question receives focus with no outline, while Tab to an option keeps
its 2px ring. Calculation/version details follow the form beside the source
disclosure; the keyboard traversal assertions follow this new order.

F5's `constitution-result` and birth-linked `birth-assessment-result` use a fixed
answer vector with one matched type and two tendencies, checked against the
real Service response. Both states cover 400×860, 1366×768 and 1920×1080 (and
the other panel projects), checking title/chip alignment, favorable chip
contrast, descending score bars, full-width context rows, typography,
screenshots and axe. The standalone state replays the real 2026-11-18 current
calculation; the linked assessment keeps its birth response's current snapshot.

Every screenshot calls the shared typography gate: allowed sizes
{40, 30, 24, 20, 15, 14, 12}, at most five distinct sizes on screen and only one
display alternative. Source tests require every CSS size to use `type-scale.css`
tiers. The minimum-height current state also captures its scrolled view.

Panel layout measures only shell-owned direct children. It retries the complete
original expectation group, including width, right-edge placement, header 52,
footer 36, scroll containment and document bounds. At workstation height ≥ 900,
annual and current cards must fit inside the content viewport at scrollTop 0.
Annual three-column values use a single `水运太过`-style label and stay on one
line at 400px. Icon targets are ≥ 32 × 32; options and primary buttons are
≥ 40 high; a view has at most one primary / solid-accent button, including
content below the current scroll position.

Focus checks visit every available button, link, input, select, summary and
explicit tabindex target in keyboard modality without activation. Exact 2px
solid outline / 2px offset assertions retry automatically, including C1/C5's
original regression assertions. Question and result announcement headings (both `tabindex="-1"`) omit the outline. On the specified-time route, the gate checks a visible underline on the focused control, its picker icon or the main heading instead of a rectangular ring.
M1-a replaces D5's local values with shared motion tokens. Standard mode uses
120ms interaction and 180ms disclosure transitions. Reduced page transitions
use opacity or color for up to 120ms. A separate window geometry check
covers the top-edge notch. A fresh profile starts with Standard selected.
A real hover must paint intermediate widths on opening and closing even with
a saved slow-frame sample. A separate flow checks that choosing Automatic
survives a reload. In Standard, separate width and height springs briefly overshoot before settling.
The entering content starts after 80ms with a 40ms row stagger. An automatic frame-rate or view-transition capability
downgrade permits a 320ms opening and 220ms closing on the notch itself, while content fades using opacity over 120ms.
System reduced motion in automatic mode and explicit reduced/off choices
switch the silhouette immediately. Off mode sets all transitions to zero.
Native disclosure remains instant outside full mode or when intrinsic-size
interpolation is unavailable. The previously observed not-found initial stylesheet timing
issue remains unconfirmed until a real browser run; the layout retry is kept.

`flows-chromium` uses default motion, `flows-reduced-chromium` calls
`emulateMedia({ reducedMotion: 'reduce' })`, and `flows-off-chromium` sets
`?motion=off` before application code on each document load (including reload).
Every existing flow runs with the same text, API-data and focus oracles in all
three projects. `motion-capability-chromium` additionally deletes both own and
prototype `startViewTransition` before startup and runs the capability-sensitive motion
flows with automatic `reduced` mode, plus the animation-gate and focus-ring helper
regressions. All projects keep two total workers and no
retries. A cached successful frame sample stabilizes this functional matrix;
fake-rAF unit tests separately verify the 30-interval thresholds and cancellation.

Static visual baselines are captured by the off project and visual projects,
with `animations: 'disabled'` and `?motion=off`. The helper restores the query
after router links without reloading the screen or changing focus. Other
projects still run the shared typography gates at every capture point, without
duplicating PNGs; all projects retain failure traces. Automatic failure
screenshots are disabled so no animated capture becomes a baseline. The motion
flows scan elements and their pseudo-elements for duration limits and reduced
property restrictions, and inspect keyboard outlines in the same task as focus.
Outline checks pair each transition property with its duration (repeating short
duration lists): `all` or `outline*` must have zero duration. The browser helper
regression verifies rejection of a temporary `transition: outline 120ms`.

Dedicated transition regressions also capture controlled intermediate frames in
Standard mode. These compare fixed chrome before/during the same operation, or
inspect explicit playback, actual CSS animations, focus and trusted pointer
events; they do not update static visual baselines. The outgoing decoration
never calls native snapshot capture. `capture-input`, `outgoing-header`,
`outgoing-mode-switch`, `motion-probe-boundaries` and `viewport-restoration`
cover early input, glass-header clipping, live downgrade, empty-sample retry and
the actual visible reading passage. Windows mouse-event and legacy-engine
measurements are recorded separately from this functional browser matrix.

`birth-classics-history` follows two distinct passage entries through page
return and browser Back/Forward, checks session-only scope restoration, and
clicks the edges of the 40px clear/replace confirmations. `outgoing-action`
compares the actual fixed-action pixels during slide returns and ordinary tab
switches. `theme-reversal` verifies both directions and repeated changes from
the currently visible circle. It compares actual pixels inside and outside a
running dark expansion and checks that rapid reversals preserve untouched
paint. `retained-visual` observes actual clone operations
to reject copying hidden session bodies, while checking that the live retained
input and answer state remains intact. These controlled-frame comparisons are
separate from unpaused performance measurements.

Accessibility scans wait for fonts and use the shared animation gate before
running axe. The gate observes `document.getAnimations()` with the existing
5-second timeout. Finite effects must finish; only approved infinite
`CSSAnimation` loops on their exact targets are excluded from that completion wait.
These are the marked Current page loops and the 3.4-second SVG wave in a visible,
standard-motion return-to-top button. The return-to-top flow checks the wave,
water position, hover and input interruption directly.
`expectFusionLoops` independently checks their approved names, durations,
tokens, mode ownership and running/paused lifecycle state; forced colors must
remove those decorative animations. Unmarked, unknown or non-converging finite
effects still fail. The gate never finishes, cancels or disables effects.
The same WCAG tags and scan assertions run after finite effects converge in
all motion modes and visual projects.

M1-b adds four shared motion flows (also run with the transition API removed):
indicator/button alignment within 1px after selection and a 360px resize; mouse
and keyboard drilldown return with scroll within 2px and entry focus; atomic
theme changes with a button-centred circular reveal in full motion; and press feedback without text
button scaling or delayed focus rings. The real API is observed, not replaced,
to record old/new content commits, tab directions and named snapshot regions.
The sex selector folds immediately in the questionnaire, so its shared design
fixture retains the choice for settled geometry checks. Duration scans include
live view-transition pseudo-element effects. Notch preview obeys the same motion-mode budgets.
Personal-data URL assertions use `expectNoPersonalDataInUrl`: no query parameters
are allowed except one exact `motion=off` in the off fixture. Its absence after
SPA navigation is valid because the product reads the setting once at startup.

The real Service / Vite environment, non-Beijing browser zone, external-request
rejection, runtime diagnostics, axe WCAG 2.1 A/AA tags (including contrast), and
per-run `.artifacts/browser/` evidence remain in force. `tests/browser-fixtures.test.mjs`
is part of root `pnpm test` and therefore CI; its 14 cases cover four synthetic
DOM/geometry checks, nine transition-list oracles and one URL oracle across the
four fixture modes. They verify helper semantics, not browser CSS rendering.

Viewport emulation does not establish physical-device, touch, screen-reader,
Firefox or WebKit compatibility. Screenshots need human inspection; no approved
pixel baseline exists. The 2026-12-08 authorization adds explicit copying of the
constitution assessment to the clipboard for physician-controlled pasting. HIS
patient data and automatic EMR writes remain outside authorization. The standalone window contract is confirmed; Tauri host
implementation is scheduled separately, and workstation coverage tests browser
placement only. A Chromium-blocked sandbox reports `pnpm test:browser` as NOT_RUN,
checks all browser modules with `node --check` and inventories tests with `--list`.

## Constitution result copying

`constitution-copy.flows.spec.mjs` submits two hand-derived answer vectors through
26 real question interactions and the real Service. Expected clipboard strings
are independent literals: a balanced result and three coexisting biased types
(including two tied leaders) with three tendencies. They are engineering cases,
not clinical samples. Four flows run in the standard, reduced and off projects:
the two themes at 400×640 compare the copy tooltip's computed surface with the
real annual dial tooltip; Enter, Space, Escape, hover reachability, feedback,
retained-tab reset and WCAG 2.1 A/AA axe scans are covered. A fault case rejects
`writeText` and returns `false` from the selection fallback, checks the complete
selectable text and keyboard retry, and must never report a successful copy.
The feedback oracle checks a 180ms standard animation, a 120ms opacity-only
reduced animation, and no off-mode animation. Within the standard/light case,
the real settings control selects Standard before system reduce is enabled;
feedback must remain standard, and pressing must scale the button once to 0.98
without a second scale on its icon.

To avoid OS clipboard races with the default two-worker matrix, only the
balanced/off case uses the native clipboard and pastes into a temporary,
independent textarea using the browser's paste command. That same isolated case
also writes a sentinel, hides the asynchronous clipboard API and verifies the
real selection-copy fallback with another native paste. All other cases capture
writes at a per-page clipboard boundary; they do not read or replace assessment
HTTP responses. The native case demonstrates browser clipboard transfer, not
Windows WebView2 or a particular electronic medical record application's paste
behavior. After building current sources, run the focused suite with:

```text
pnpm exec playwright test tests/browser/constitution-copy.flows.spec.mjs
```

## Evidence and CI

Each run prints a unique directory under `.artifacts/browser/`. Subsequent
runs do not overwrite earlier failures. It contains:

- `environment.json`: local endpoints, canonical time, browser channel and cleanup;
- `results.json`: machine-readable test results and attached metrics;
- `report/index.html`: navigable report with screenshots and JSON attachments;
- `results/`: screenshots for every visual state, plus failure screenshots and traces;
- `vite-cache/`: isolated generated frontend dependency cache.

Open a specific report or trace by passing its printed path:

```text
pnpm exec playwright show-report <run-directory>/report
pnpm exec playwright show-trace <failed-test-directory>/trace.zip
```

`quality-gates` installs Chromium and runs the suite. CI retains evidence for
14 days on both success and failure. Test artifacts are ignored by Git; retain
reviewed summaries separately when a task needs a durable acceptance record.
There are no automatic retries and no accessibility exclusions that hide
failed checks.

Keep browser bootstrap/resource-loading failures, native test-worker exits,
and application assertion failures separate in the acceptance record. A
targeted repeat and a later successful full run do not prove that these
failure types shared a cause. Local Windows results do not establish a
successful hosted GitHub Actions run.

Implementation references: [Playwright global setup and teardown](https://playwright.dev/docs/test-global-setup-teardown),
[Playwright accessibility testing](https://playwright.dev/docs/accessibility-testing),
and [axe Playwright integration](https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright).

`birth-cross-session` extends the history checks across cleared and replaced
birth submissions. It opens a fresh excerpt before revisiting an invalidated
history key, then verifies the default reading scope, independent Forward
restoration, and the generic return focus. Initial and replacement comparisons
also finish while their tab is hidden; twelve consecutive rAF samples check
that the first revisit is fully opaque and does not remount a closing editor.
All four paths run in full, reduced, and off motion modes at 400×640, using
real Service responses and the existing URL/storage/network checks.

`birth-confirmation-interruption` confirms clear or replacement after one linked
answer, then sends browser Back at 0 or 80ms after a trusted click. It checks the
actual click-to-POP interval, discarded answers, successful replacement request
count, and independent Forward restoration. A normal clear also verifies the
280ms visual exit and fresh-input focus. A fast real replacement also verifies
that its first result frame has result-summary focus before the standard 280ms
exit finishes, and that visual cleanup does not move focus again. All three
motion modes retain the same
business assertions and 280×140 / 40px confirmation geometry.

`theme-interruption-lifetime` holds the actual outgoing circle at 80ms, then
checks that the first restored 2024 frame after history POP has no 2025 picture.
Its automatic-mode wheel case observes the finalized sample before injecting
12 frames of unrelated 28ms work; the invisible tail cannot alter that result.
These are controlled lifetime checks, separate from unpaused native performance
measurements. The sheet tests in `birth-assessment` sample the real panel
transform and scrim opacity together, retaining entry/exit curves, drag release,
rapid reopen, focus, pointer hits and final geometry.


## PR #34 interruption and outgoing layout regressions

The following files extend the existing transition and retained-session checks.
Their per-run results, original failures and pending native checks are recorded in
[the 0ea interaction/layout evidence report](../../docs/plans/2026-11-18-motion-flows/evidence/PR34-0ea-interaction-layout-fixes.md).
The scenarios keep the real Service responses and the shared
URL, storage and network diagnostics.

| File | Scenarios | Oracle |
| --- | --- | --- |
| `birth-cancel-reopen.flows.spec.mjs` | Cancel then theme input at 100 / 160ms; Esc followed by Shift+Tab / Enter; invalid month 99 followed by Esc and reopening at 20 / 600ms. | Capture timestamps establish the actual trusted input interval, which must remain inside the former 280ms modal window. Both click coordinates are prepared before cancellation; the second input is scheduled from the captured cancel deadline, independently of the first API's acknowledgement. The exiting dialog is closed, nonmodal, inert and hidden from accessibility, retains its full-motion visual exit, and cannot steal focus from the new interaction. Reopening restores valid fields and leaves the new editor alive beyond the previous exit deadline. Preserved dates, linked answers and comparison request counts remain asserted. |
| `navigation-commit-focus.flows.spec.mjs` | Release a held real current-year response after a theme change and its automatic same-area REPLACE; move from the birth version disclosure through Tab to the fixed assessment action, then Enter / Back, including the label change after answering. | The first committed resolved-route frame has no previous theme picture. Return focus belongs to the fixed action's stable identity, with reading scroll retained; the former disclosure cannot replace that identity. Full motion controls only the old picture's inspection time. |
| `theme-touch-scroll.flows.spec.mjs` | Trusted CDP touch drag on real long content; touch reversal of the theme circle from its visible boundary. | The first moved-content frame has no old picture hiding the new scroll position. Actual touchmove / scroll trust, scroll distance and owner cleanup are recorded. Reversal retains the visible boundary and exactly two trusted theme clicks. The reversal case skips reduced / off only because those modes have no animated boundary; their scroll and business assertions still run. |
| `outgoing-layout.flows.spec.mjs` | Deep main reading at 400×640 and 1366×900; the birth full-original-text nested reader with independent outer / inner scroll; a real details expansion sampled at 35%. | The same run compares exact PNG bytes between the production fallback and optimized outgoing pictures, starting from identical live pixels and state. From the owner's first rAF, six frames retain exact source-to-copy text Range line boxes, reading width / height / scroll, control state and canvas bitmap when present, including the native details element's actual in-progress geometry and opacity. Deep-reading cases also cover wheel interruption, a fresh copy at the moved position and reversal. Reduced / off exercise the same interactions and verify the absence of a decorative copy. |

Only the exact `CSS.supports('content-visibility', 'hidden')` capability query
is overridden for fallback. Other queries delegate to the browser, and the DOM
and stylesheets stay unchanged. The native details transition is positioned
through the CDP document timeline because its user-agent shadow animation is
not exposed by `document.getAnimations()`; the timeline is restored in `finally`.
Matching fallback and optimized pixels does not excuse a source-to-copy geometry
or native disclosure-state mismatch. Original failed runs and the earlier
oracle source snapshot remain in the evidence record.

These layout checks retain closed shadow roots; instrumentation remembers their
handles without changing the production shadow mode. The paused boundary /
pixel oracles are functional diagnostics. They do not measure unpaused native
frame cost or establish a performance improvement. The new files add no retries
or accessibility exclusions.

### 当下运气黄金融合（2026-12-03）

current-atmosphere.flows.spec.mjs 覆盖固定 1.0× 幅度、全年和当步数据、双环进度、真实时辰天光、悬停胶囊、键盘速读、关联卡片及休眠。业务数据使用真实 Service 响应。比例边界注入和合成焦点事件记录各自验证范围。

waitForAnimations 等待有限动画完成。fusion-motion-helpers.mjs 独立校验当下页 CSS 循环的名称、所有权、无限迭代、令牌和播放状态。微轨与进度点按 120s 和 2.8s 校验，年度卡四层弥散场按 10s、12.6s、9.4s 和 10s 校验。未知无限或暂停动画仍失败。
