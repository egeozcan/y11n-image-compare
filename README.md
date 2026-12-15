# `<y11n-image-compare>`

A zero-runtime-dependency, framework-agnostic, accessibility-first Web Component for comparing **2 to 6 images** with synchronized world-space zoom & pan, 9-point anchor alignment, fine pixel offsets, dimension stretching, and 4-corner projective homography warping. Built to WCAG 2.2 AA, with documented exceptions: flash limiting for the user's own rapid input (2.3.1) is an opt-in heuristic, and two opt-out combinations leave a drag without its single-pointer alternative. See [Known Issues](#known-issues).

## Features

- **2 to 6 Images**: Supports declarative Light DOM `<img>` or `<figure>/<figcaption>` children as well as a reactive programmatic `.images` API. Safely clamps `> 6` images with a `y11n-warning` event and handles `0`/`1` image and partial load errors gracefully.
- **6 Comparison Views**:
  - **Side-by-Side** (`side-by-side`): Container-query-responsive grid (2–6 panes) with synchronized world-space zoom/pan and optional dual-contrast synced crosshair.
  - **Click to Toggle** (`toggle`): Click/tap (or `Space`/`Enter`) to cycle through all images or toggle Pair A↔B, `Shift+Click` to step backward, with clean click-vs-drag disambiguation. **Blink** alternates the pair (or cycles every image) on its own at 1–3 switches per second; it is unavailable under reduced motion.
  - **Fade** (`fade`): Bleed-free linear crossfade slider between Pair A↔B or continuous Sequence scrub across all 2–6 images.
  - **Wipe** (`wipe`): A draggable vertical divider, Base on the left and Compare on the right. The divider stays put in the viewport while you zoom and pan. Tap or click the image to move it there, drag its grip, or use the divider control from the keyboard (arrows 2%, Shift+arrows 10%, Home/End) or a touch screen reader.
  - **Onion Skin** (`onion-skin`): Pair overlay or equal-weight normalized All-Layers stack with per-layer visibility checkboxes and pure-CSS warm/cool Color Tint inspection.
  - **Difference** (`difference`): Independently black-matted CSS `mix-blend-mode: difference` with `1×–10×` Gain amplification, Invert toggle, and an automatic pixel-difference + 3×3 spatial breakdown text alternative (including 4-corner warps) for same-origin or CORS-enabled (`crossorigin="anonymous"`) images. For cross-origin images without CORS headers (where browser security blocks pixel readback), supply a `diff-description` attribute or pair-specific `diffDescriptions` map so assistive-tech users receive a WCAG 1.1.1 text equivalent (otherwise Difference shows an accessible notice with a one-click switch to Side-by-Side rather than rendering an undescribed map).
- **Flip**: In every pair view, the Swap button exchanges Base and Compare in place and keeps the alignment, so the picture stays the same apart from which image is Base.
- **Measuring the difference** (`measure-diff`): Opt in to receive Difference's settled measurement as a `y11n-diff-change` event and a `diffSummary` property. See [Measuring the difference](#measuring-the-difference).
- **Flexible layouts and panels**: `layout="fill"` makes the comparison fill the box its container gives it, `inspector-placement` docks Transform & Align where you want it, and `<y11n-compare-panel>` puts the toolbar, mode options, Transform & Align or status bar anywhere in your app. See [Layouts and panels](#layouts-and-panels).
- **Zoom & Pan**: World-space synchronized zoom (`Fit` + `10%`–`1600%`), `Ctrl/Cmd + wheel` cursor-anchored zoom (plus opt-in plain-wheel toggle), 2-finger touch pinch, pointer drag, keyboard arrow panning, and WCAG 2.5.7 single-pointer Pan Pad.
- **Aligning & Anchoring**: 9-point anchor grid (`top-left` through `bottom-right`), selectable reference bounds (`base`, `largest`, `smallest`), and per-image fine pixel offsets (`ΔX`, `ΔY`).
- **Stretching & Warping**: `none` (Actual), `contain`, `cover`, `stretch` (non-uniform edge-to-edge fit), and `warp` (interactive 4-corner projective homography via CSS `matrix3d` with convex quad validation, unscaled screen-space handles, and keyboard/stepper control).
- **Accessibility First (built to WCAG 2.2 AA)**: Open Shadow DOM, native semantic controls, strict stage-scoped keyboard shortcuts (WCAG 2.1.4) with disable toggle, single-pointer alternatives for every drag gesture (WCAG 2.5.7), `>= 32px` / `44px` coarse targets (WCAG 2.5.8), dual-contrast overlays, default paused still previews with Play/Pause controls for animated GIF/APNG/WebP/SVG inputs (WCAG 2.2.2), an opt-in WCAG 2.3.1 flash limiter (`flash-guard`; off by default, see [Known Issues](#known-issues)), light/dark themes, Forced Colors Mode, Reduced Motion, and automated `@axe-core/playwright` audits across every mode.
- **CSP & Trusted Types**: Uses pure DOM construction (zero `innerHTML` sinks) and constructable `CSSStyleSheet` (`adoptedStyleSheets`) so `require-trusted-types-for 'script'` and `style-src 'self'` work without `'unsafe-inline'`. For legacy runtimes without `adoptedStyleSheets`, pass `nonce="..."` or `style-href="/path/to/y11n.css"` on `<y11n-image-compare>`.

**[Live demo](https://egeozcan.github.io/y11n-image-compare/)**

## Installation

```bash
npm install y11n-image-compare
```

```js
import 'y11n-image-compare'; // registers <y11n-image-compare>
```

## Usage

### Declarative HTML

```html
<!-- Serve the built bundle (or map the package specifier via an import map / CDN) -->
<script type="importmap">
  {
    "imports": {
      "y11n-image-compare": "https://esm.sh/y11n-image-compare"
    }
  }
</script>
<script type="module">
  import 'y11n-image-compare';
</script>

<y11n-image-compare mode="side-by-side" fit="contain" anchor="center">
  <img src="before.png" alt="Homepage before redesign" data-label="Before" />
  <img src="after.png" alt="Homepage after redesign" data-label="After" />
  <figure>
    <img src="v3.png" alt="Homepage v3 exploration" />
    <figcaption>V3 Exploration</figcaption>
  </figure>
</y11n-image-compare>
```

### Programmatic API

```ts
import 'y11n-image-compare';
import type { Y11nImageCompare } from 'y11n-image-compare';

const el = document.querySelector<Y11nImageCompare>('y11n-image-compare')!;
el.images = [
  { src: '/img-1.png', alt: 'Render 1', label: 'v1' },
  { src: '/img-2.png', alt: 'Render 2', label: 'v2' },
  { src: '/img-3.png', alt: 'Render 3', label: 'v3' },
];
el.mode = 'fade';
el.fit = 'stretch';
el.anchor = 'top-left';
```

#### Animated sources (WCAG 2.2.2)

Animated GIF/APNG/WebP/AVIF/SVG inputs start paused on a still frame with a **Play Animation** control. The component classifies the browser-selected `currentSrc` (re-checked whenever a responsive `srcset` candidate changes, and on every Retry) by reading its bytes when it is a `data:`, `blob:`, same-origin, or CORS-readable cross-origin URL. **Cross-origin images whose bytes cannot be read play by default** (only `.gif`/`.apng` URLs are paused); mark known animations with `animated: true` / `data-animated="true"`. Same-origin inspections that fail or do not finish within 4 seconds are treated as unverified (paused, Play available). Same-origin sources whose bytes cannot be read (failed or timed-out inspection), whose format the detector does not recognize (e.g. HEIC, JPEG XL), or whose server response varies on request headers the inspection cannot reproduce (`Vary` other than `Accept-Encoding`) stay paused on a still frame with Play available; a file extension is never treated as proof. Supply the answer explicitly when you know it:

```ts
el.images = [{ src: 'https://cdn.example/hero.webp', alt: 'Hero', animated: false }];
```

```html
<img src="https://cdn.example/loop.png" alt="Loading spinner" data-animated="true" />
```

In **Difference** mode animations are always frozen so the map and its text alternative describe the same frame. Pressing Play applies to the current images only: supplying new sources (not just new labels or alt text) returns to paused.

### Attributes & Properties

| Attribute | Property | Values | Default |
| :--- | :--- | :--- | :--- |
| `mode` | `mode` | `side-by-side` \| `toggle` \| `fade` \| `wipe` \| `onion-skin` \| `difference` | `side-by-side` |
| `modes` | `modes` | Space- or comma-separated list of modes the user can switch between (see [Turning features off](#turning-features-off)) | all modes |
| `fit` | `fit` | `none` \| `contain` \| `cover` \| `stretch` \| `warp` | `contain` |
| `fit-reference` | `fitReference` | `base` \| `largest` \| `smallest` | `base` |
| `anchor` | `anchor` | `top-left` … `bottom-right` (9-point grid) | `center` |
| `zoom` | `zoom` | `0` (Fit) or `0.1`–`16` | `0` |
| `fade` | `fade` | `0`–`100` | `50` |
| `wipe` | `wipe` | `1`–`99`: the Wipe divider's position as a percentage of the stage width. Reflects the painted value, normalized (`150` reads back `99`); an author write applies at once and ends a drag in progress | `50` |
| `onion-opacity` | `onionOpacity` | `0`–`100` | `50` |
| `diff-gain` | `diffGain` | `1`–`10` | `1` |
| `active-index` | `activeIndex` | `0`–`5` | `0` |
| `compare-index` | `compareIndex` | `0`–`5` | `1` |
| `theme` | `theme` | `auto` \| `light` \| `dark` | `auto` |
| `label` | `accessibleLabel` | Accessible region name | `Image comparison` |
| `measure-diff` | `measureDiff` | Boolean; publish Difference's settled measurement (see [Measuring the difference](#measuring-the-difference)) | off |
| `layout` | `layout` | `auto` \| `fill` (see [Layouts and panels](#layouts-and-panels)) | `auto` |
| `inspector-placement` | `inspectorPlacement` | `auto` \| `end` \| `start` \| `bottom` (see [Inspector placement](#inspector-placement)) | `auto` |
| `flash-guard` | `flashGuard` | Boolean; opt-in flash heuristic for the user's own rapid input (see [Known Issues](#known-issues)). It is not a WCAG 2.3.1 limiter | off |

### Turning features off

Every optional feature can be removed with a boolean `no-<feature>` attribute. `barebones` removes all of them at once, leaving only the images in the current mode. In Wipe, the divider's grip, its keyboard control and taps on the image remain, because without them Wipe cannot be operated. Blink needs the controls, so it is unavailable under `no-controls` and `barebones`. Turning a feature off removes its UI and its pointer and keyboard input. The matching attributes and properties (`mode`, `zoom`, `fade`, `active-index`, …) still work, so you can drive a barebones component from your own controls.

| Attribute | Removes |
| :--- | :--- |
| `no-toolbar` | The whole top toolbar (mode switcher, zoom buttons, Labels, Transform & Align, help, Play Animation). The Pan Pad goes with Transform & Align while drag pan stays on (add `no-pan`), and with `fit="warp"` the warp handles stay draggable while their stepper alternative is unreachable (add `no-inspector`, or do not combine them). Both are fixed in 0.4.1 |
| `no-mode-switcher` | The mode buttons. Set the mode with `mode` |
| `no-controls` | The mode options bar: image chips, Base/Compare pickers, Fade/Opacity/Gain sliders, and each mode's toggles |
| `no-inspector` | Transform & Align (button and panel), the "Stretch to match" shortcut, and the warp corner handles. Also removes the Pan Pad while drag pan stays on: add `no-pan` to keep every drag paired with a single-pointer alternative (fixed in 0.4.1) |
| `no-status-bar` | The status bar |
| `no-labels` | Image labels on the stage, Side-by-Side pane headers, and the Labels button |
| `no-help` | The help button, shortcuts dialog and `?` key |
| `no-zoom` | Zoom buttons, Ctrl/⌘+wheel, plain-wheel zoom, pinch, the `+` `-` `0` `f` `a` keys, and the Fit (Unlock Scroll) button. The browser's own pinch-zoom then works over the stage |
| `no-pan` | Drag pan, two-finger pan, arrow-key pan and the Pan Pad |
| `no-shortcuts` | All single-character stage shortcuts (the user can no longer turn them back on in the help dialog) |
| `no-crosshair` | The Side-by-Side synced crosshair, Crosshair Cursor and the `c` key |
| `barebones` | All of the above. With neither pan nor zoom, every touch gesture over the stage (including horizontal swipes) is left to the page |

```html
<!-- Just the images, toggled by click / Space / Enter -->
<y11n-image-compare barebones mode="toggle">…</y11n-image-compare>

<!-- A fixed Fade view with fewer controls (slider, pickers and zoom remain) -->
<y11n-image-compare mode="fade" no-mode-switcher no-inspector no-status-bar no-help no-labels>…</y11n-image-compare>

<!-- Only a slider: drive a barebones Fade from your own control -->
<y11n-image-compare id="cmp" barebones mode="fade">…</y11n-image-compare>
<label>Fade <input id="cmp-fade" type="range" min="0" max="100" value="50" /></label>
<script>
  document.querySelector('#cmp-fade').addEventListener('input', (e) => {
    document.querySelector('#cmp').fade = Number(e.target.value);
  });
</script>
```

Like `flash-guard`, the boolean attributes are off when absent or set to `"false"`. `el.disabledFeatures` returns the features currently turned off. Groups left empty are hidden, so turning off everything in the toolbar also removes the toolbar row. When the stage has no keyboard input left (for example `barebones` in Side-by-Side), it is no longer a tab stop. The user's Wheel Zoom setting stops applying once both of its toggles are removed (`no-controls` together with `no-inspector` or `no-toolbar`), and Help no longer offers to turn shortcuts off when `?` is the only way back into it (`no-toolbar`). Its screen-reader instructions list only the keys that still work.

The Help dialog lists only the shortcuts that still work. With `no-pan`, a two-finger pinch zooms around where it started instead of also panning, and a zoomed stage on touch leaves one-finger vertical scrolling to the page (as it does with `no-zoom`, where the Fit (Unlock Scroll) button is gone).

Accessibility is up to you once controls are gone. `no-toolbar` removes the Play/Pause Animation button, so animated images stay paused, and turning the toolbar off pauses any animation that is playing (WCAG 2.2.2). With `no-controls`, the Difference text alternative is no longer shown on screen. The component's status region still announces it, including your `diff-description` / `diffDescriptions` text.

#### Limiting the modes

`modes` lists the modes the user can switch between. The mode switcher shows only those buttons, and it disappears when only one mode is listed. A `mode` that isn't listed falls back to the first mode in `modes` (and the `mode` attribute is updated to match). Listing modes in a different order does not reorder the buttons.

```html
<!-- Fade and Difference only, starting in Fade -->
<y11n-image-compare modes="fade difference">…</y11n-image-compare>

<!-- Locked to Toggle: no mode switcher -->
<y11n-image-compare modes="toggle">…</y11n-image-compare>
```

```js
el.modes = ['side-by-side', 'difference'];
el.modes = null; // every mode again
```

Unknown names are ignored with an `INVALID_MODES` warning. A list with no valid mode allows every mode. When Difference can't show a cross-origin map, its "Switch to Side-by-Side" button is only offered if `side-by-side` is listed.

### Measuring the difference

With `measure-diff`, every settled result of Difference mode's measurement is published as `y11n-diff-change`, and `el.diffSummary` returns the latest detail (frozen), or `null` before the first and while the attribute is off. Nothing is measured outside Difference: the result appears once the reader has opened Difference, and is marked stale when the inputs it describes change.

The value is the share of the reference box where the two black-matted layers differ at all (threshold 0). Area that only one image covers is compared against black, so pairs of different sizes usually report more change than the overlap alone would. Images above 2048×2048 are compared on a downsampled grid (`sampled: true`); a sampled comparison that finds no difference is reported as `inconclusive: true`.

```ts
el.addEventListener('y11n-diff-change', (e) => {
  const { status, revision, percentChanged, label, sampled, inconclusive, reason, baseIndex, compareIndex } = e.detail;
});
```

| `status` | Meaning |
| --- | --- |
| `ready` | A measurement for the current inputs. `revision` increases with every one, so two pairs that both measure 50% are still two events |
| `stale` | The pair, its sources, the alignment or the reference box changed after the last result. Carries the same `revision`, and `percentChanged`/`label` are `null`. In Difference a new `ready` follows |
| `unavailable` | No measurement for these inputs. `reason`: `too-few-images`, `load-failed`, `cors-blocked` (canvas taint), `readback-failed` (any other readback failure; Difference shows **Measure again**), or `disabled` (the attribute was turned off) |

The rules, applied in order:

| # | State and event | Publication | `diffSummary` afterwards |
|---|---|---|---|
| 1 | Turned off (removed or `"false"`) | `unavailable` / `disabled`, at once | `null` |
| 2 | The pair drops below two images | `unavailable` / `too-few-images`, never `stale` | that |
| 3 | A committed change to sources, pair, alignment or reference box | `stale` at once, even mid-drag | `stale` |
| 4 | A metadata-only change (labels, alt text) | nothing | unchanged |
| 5 | Turned on, with nothing settled for the current inputs | nothing | `null` |
| 6 | Turned on in Difference with a settled result | that result, once | that |
| 7 | A source decoding after row 3 | nothing | stays `stale` |
| 8 | A Difference measurement settles for the current inputs and differs from the last delivered | `ready`, or `unavailable` with a reason | that |
| 9 | Retry or Measure again | nothing until row 8 | unchanged until then |
| 10 | A drag ends | row 8 for a held result that still matches, or the next measurement | per that row |

Results are delivered only when settled: during a drag (pan, pinch, warp handle), neither the event nor Difference's status region receives anything, and the final result follows once the drag ends. Gain changes only the picture, so it never re-measures or publishes. A `y11n-images-change` listener already sees `diffSummary` as `stale` for replaced images.

### Flip

`el.swapPair()` does what the Swap button does: in a pair view (Side-by-Side, Wipe, Difference, and Toggle, Fade and Onion when they compare a pair, which with exactly two images they always do) it exchanges Base and Compare in place. Elsewhere it does nothing. It emits one `y11n-selection-change` and no `y11n-transform-change`, and it shares the `flash-guard` budget.

- The image that sizes the reference box under `fit-reference="base"` stays put through Flip, so nothing is rescaled or moved. That pin ends when Base really changes (Set Base, the Base picker, an `active-index` write that changes Base), when `fit` or `fit-reference` changes, or when the sources change. Transform & Align labels the reference size with the image that actually sets it.
- Side-by-Side: the Base and Compare panes trade places; other panes keep theirs.
- Wipe: Base stays on the left, so the two images trade sides.
- Toggle: the displayed image does not change; its role does.
- Fade and Onion: the value mirrors (`fade` becomes `100 − fade`). With the `plus-lighter` blend Fade looks the same afterwards. Browsers without `plus-lighter` fall back to normal stacking, where Flip reverses the weights of the two layers (at 50% the top layer contributes 50% and the bottom 25%), so the picture changes. Onion stacks by role as before, so its picture is the same only where both images are opaque and overlap, with Color Tint off.
- Difference: the same map, since `|A − B|` is symmetric; `measure-diff` publishes `stale` and then the new ordered result.

### Events

- `y11n-mode-change` (`{ mode }`)
- `y11n-view-change` (`{ zoom, panX, panY, isFit }`)
- `y11n-selection-change` (`{ activeIndex, compareIndex, baseIndex }`). `baseIndex` is the Base role: Pair A in Toggle, where `activeIndex` is the displayed image
- `y11n-diff-change` (see [Measuring the difference](#measuring-the-difference))
- `y11n-transform-change` (`{ fit, fitReference, anchor, offsets, warps }`)
- `y11n-images-change` (`{ count, clamped, images }`)
- `y11n-warning` (`{ code, message, ... }`) — codes include `MAX_IMAGES_EXCEEDED`, `INVALID_WARP_QUAD`, `IMAGE_LOAD_ERROR`, `INVALID_IMAGE_INPUT`, `INVALID_MODES`, `CROSS_REALM_ADOPTION`
- `y11n-regions-change` (`{ detachedRegions }`) and `y11n-panel-warning` (`{ code, message }`): see [Panels](#panels-y11n-compare-panel)
- Moving an element into a document from another window (e.g. into or out of an `<iframe>`) is not supported: listeners and timers belong to the window that created it and stop when that window's document goes away. A `CROSS_REALM_ADOPTION` warning is fired; create a new element in the destination window instead.

### Layout

The element is `display: block` and fills its container's width in normal flow. As a flex or grid item without an explicit size it falls back to a 640px intrinsic width (shrinking when space is tight); give it `flex: 1` (or a width) to fill the remaining space next to a sidebar.

### Layouts and panels

By default (`layout="auto"`) the comparison sizes to its content, with the stage at least 420px tall. For an app shell, a split pane or a dashboard cell, three opt-ins let it follow your layout instead. The **[app-shell demo](https://egeozcan.github.io/y11n-image-compare/layout.html)** (`layout.html`) uses all of them: the toolbar in a header, mode options and Transform & Align in a resizable sidebar, the status bar in a footer, and the stage filling the rest, from 320px tall up to wide screens. Below 720px wide the sidebar's regions move into a bottom sheet.

#### `layout="fill"`

The comparison fills the box its container gives it. The bars keep their height and the stage takes the rest. Give the element a definite size, for example a `minmax(0, 1fr)` grid track or a `flex: 1 1 0` item in a column:

```css
/* CSS grid */
.app { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; block-size: 100dvh; }

/* or a flex column */
.app { display: flex; flex-direction: column; block-size: 100dvh; }
.app > y11n-image-compare { flex: 1 1 0; }
```

- The element sets `min-block-size: 0; min-inline-size: 0` on itself in fill, so as a grid or flex item it shrinks with its track instead of growing to its content. It stays `display: block`.
- The stage is at least `--y11n-stage-min-height` tall (default `120px` in fill, `420px` in `auto`). If the host has no definite height, the stage gets exactly that minimum.
- When the box is smaller than the bars plus the stage minimum, the comparison scrolls inside its own box rather than overflowing onto the page. While it overflows, its frame is a Tab stop named after the comparison (`label`), so keyboard users can scroll it.
- **Side-by-Side** picks its pane grid from the stage's own size (not the element's width), so a short wide stage gets one row and a tall narrow one gets one column. Pane headers stay one line tall. `--y11n-pane-min-height` (default `48px`) is the preferred image height per pane. Below that, panes shrink to a hard minimum (the header plus a 12px image strip), which never overflows but is degenerate. In practice 6 images side by side are not usable below about 480px of height (about 640px at 320px wide). Suggest Toggle there.
- Transform & Align docked beside the stage takes the stage's height and scrolls. Stacked below it, it is at most `--y11n-inspector-max-block-size` (default `16rem`) tall and scrolls.
- The sticky **Fit (Unlock Scroll)** bar is not shown while zoomed if the toolbar and zoom are on and nothing around the comparison can scroll: the Fit/100% button and the `0` key do the same. In a page that scrolls, or under `no-toolbar`, it shows as in `auto`, and it sticks to the bottom of the comparison's own box.

#### Inspector placement

`inspector-placement` sets where Transform & Align sits:

| Value | Placement |
| :--- | :--- |
| `auto` | As before: stacked below the stage, docked beside it from 860px container width |
| `end` / `start` | Docked at the inline end / start (follows `dir`) from 520px, stacked below that. `start` also comes first in the Tab order |
| `bottom` | Always stacked below the stage |

`--y11n-inspector-width` (default `304px`) sets the docked width for `end` and `start`. Invalid `layout` or `inspector-placement` values fall back to `auto`.

#### Panels: `<y11n-compare-panel>`

A panel hosts one region of a comparison anywhere in the page. The comparison moves its own region into the panel, so controls, state, events, `no-*` opt-outs and `modes` work exactly as in place. The panel module is a separate entry; pages that never use it don't load it.

```js
import 'y11n-image-compare';
import 'y11n-image-compare/panel'; // registers <y11n-compare-panel>
```

```html
<header><y11n-compare-panel for="cmp" region="toolbar"></y11n-compare-panel></header>
<main>
  <y11n-image-compare id="cmp" label="Homepage redesign" layout="fill">…</y11n-image-compare>
  <aside><y11n-compare-panel for="cmp" region="inspector"></y11n-compare-panel></aside>
</main>
<footer>
  <y11n-compare-panel for="cmp" region="controls"></y11n-compare-panel>
  <y11n-compare-panel for="cmp" region="status"></y11n-compare-panel>
</footer>
```

| Attribute | Property | Meaning |
| :--- | :--- | :--- |
| `for` | `htmlFor` | The comparison's `id`, looked up in the panel's own document or shadow root |
| | `target` | An element reference to the comparison; wins over `for` and works across shadow roots and with framework refs. `null` goes back to `for` |
| `region` | `region` | Which region to host (below). `status` is accepted for `status-bar`; the property reads the canonical name and the attribute is never rewritten |
| `inactive` | `inactive` | Releases (or never claims) the region and shows nothing. The panel's own `hidden` attribute does the same |
| | `attached`, `empty` | Read-only: the panel holds its region; it does, but nothing in it is visible |

| `region` | Hosts |
| :--- | :--- |
| `toolbar` | The toolbar: mode switcher and view controls |
| `mode-switcher` | Only the mode buttons |
| `view-controls` | Zoom, Reset, Play Animation, Labels, Transform & Align and Help |
| `controls` | The mode options bar |
| `inspector` | Transform & Align |
| `status-bar` (or `status`) | The status bar |

The stage, its live regions and the Help dialog always stay in the comparison. One panel hosts a region at a time: a second claimant waits (with a `PANEL_REGION_TAKEN` warning) and takes over when the first releases. The sub-regions nest inside a detached toolbar instead of conflicting, in any claim order:

| Panels | Result |
| :--- | :--- |
| `toolbar` | The whole toolbar in the panel |
| `mode-switcher` (or `view-controls`) | That group in its panel; the rest of the toolbar stays in place |
| `toolbar` + `mode-switcher` | The view controls in the toolbar panel, the mode buttons in their own panel |
| `toolbar` + `mode-switcher` + `view-controls` | Each group in its own panel; the toolbar panel is empty and hidden |

Opt-outs hide a region wherever it lives. A panel whose region has nothing visible is `empty` and takes no space (`display: none`):

| Attribute | Hides |
| :--- | :--- |
| `no-toolbar` | The toolbar, and a detached mode switcher and view controls too (as in place). **Not** a detached inspector: in place the inspector goes with the toolbar only because its button lives there, and a detached one needs no button. Use `no-inspector` to remove it |
| `no-mode-switcher` | The mode switcher (also when `modes` lists one mode) |
| `no-controls` | The mode options bar |
| `no-inspector` | Transform & Align and its button |
| `no-status-bar` | The status bar |

The view controls group is hidden when all of its buttons are opted out. The mode options bar and Transform & Align are also hidden (panels `empty`) until two images have loaded, as in place.

**Responsive apps.** To put a region in a different place per breakpoint, give each place its own panel and keep all but one `inactive`. A panel hidden with CSS (`display: none`) still holds its region, so use `inactive` (or `hidden`) instead. Switch in one handler, in this order: show the incoming container, set `inactive` on the panel going away, clear it on the one coming in, then hide the outgoing container. The region then moves into a container that is already rendered, and a focused control in it keeps focus. Drive the containers' visibility from that handler, not from a CSS media query: the browser stops rendering a container hidden by a media query, and blurs the focused control in it, before your `change` handler runs, so focus would be lost. Set `inactive` in the markup on panels that start hidden, to avoid a `PANEL_REGION_TAKEN` warning.

```html
<aside id="sidebar"><y11n-compare-panel for="cmp" region="inspector"></y11n-compare-panel></aside>
<section id="sheet" hidden><y11n-compare-panel for="cmp" region="inspector" inactive></y11n-compare-panel></section>
```

```js
const wide = matchMedia('(min-width: 720px)');
const sidebar = document.querySelector('#sidebar');
const sheet = document.querySelector('#sheet');
const place = () => {
  const [from, to] = wide.matches ? [sheet, sidebar] : [sidebar, sheet];
  to.hidden = false; // 1. show the incoming container
  from.querySelector('y11n-compare-panel').inactive = true; // 2. the region leaves…
  to.querySelector('y11n-compare-panel').inactive = false; //    …and moves into the shown one
  from.hidden = true; // 3. hide the outgoing container
};
wide.addEventListener('change', place);
place();
```

**Sizing.** A panel fills its container's width (`inline-size: 100%`) and never sets a height. It needs a definite inline size from its container: block flow, a flex row or a sized grid track. In shrink-to-fit contexts (`inline-block`, an unsized `popover` or absolutely positioned box) set `--y11n-panel-fallback-inline-size` (e.g. `20rem`) on the panel, or it collapses to 0. In a flex row next to a logo, use `flex: 1 1 0` on the panel so the logo keeps its width. Your app's container does any scrolling.

**Frame.** The region sits in a frame with the comparison's border, radius and background, so a detached bar looks like the same component. Reset it to let your own bar draw the edges:

```css
y11n-compare-panel::part(base) { border: 0; border-radius: 0; background: none; }
```

**Theming.** Set custom properties on an ancestor that contains both the comparison and its panels (e.g. `<html>` or your app shell): they inherit into every panel and stay live with nothing else to do. Values set on the comparison itself (or between it and that common ancestor) are copied into its panels:

- A value set on the panel element wins: `y11n-compare-panel { --y11n-accent: … }` restyles one panel.
- A copied value beats one a panel inherits from its own ancestors (e.g. your header).
- Copies follow the comparison's `theme`, `style` and `class` attributes, `class` / `style` / `data-*` changes on `<html>` and `<body>`, and colour-scheme and contrast preferences. Other changes are not tracked: rules on the comparison that depend on media or container queries, `:hover` / `:focus-within`, a theme class on a wrapper that contains the comparison but not the panel, or a stylesheet added later. Call `el.refreshPanelStyles()` after those, or set the properties on a common ancestor.
- `::part()` rules written against `y11n-image-compare` do not reach a detached region. List both hosts: `y11n-image-compare::part(button), y11n-compare-panel::part(button) { … }`.

A panel follows the comparison's `theme`, direction and language, wherever it sits. A panel's own `nonce` covers its small boot stylesheet in runtimes without `adoptedStyleSheets`; the component stylesheet comes from the comparison (`nonce` / `style-href`).

**Events and warnings.** The comparison fires `y11n-regions-change` (`{ detachedRegions }`) when a region attaches or returns, and `el.detachedRegions` lists the hosted regions by canonical name. Panel problems are reported as `y11n-panel-warning` (`{ code, message }`, bubbling and composed). `PANEL_REGION_TAKEN` is fired by the comparison, once per waiting panel; the others by the panel, which then waits: `INVALID_PANEL_REGION`, `INVALID_PANEL_TARGET` (not a comparison, in another document, a panel inside its comparison or the comparison inside its panel) and `PANEL_PROTOCOL_MISMATCH` (load matching versions of `y11n-image-compare` and `y11n-image-compare/panel`). Native DOM events from detached controls (`click`, `input`, `focusin`, …) bubble through the panel and its ancestors, not the comparison; the `y11n-*` events are still dispatched on the comparison. For styling, the panel carries `:state(attached)`, `:state(empty)` and `:state(waiting)` where supported, and an internal-but-stable `y11n-state` attribute with the same tokens. `defineY11nComparePanel(tagName)` registers it under another tag name.

**Lifecycle.** Moving a panel or the comparison within the same task (a framework re-parenting it) moves nothing. A removed panel's region returns home; a removed comparison takes its regions home and its panels wait, re-attaching when it is added back (keep-alive tabs). Focus inside a detached region is then lost exactly as it is today when a comparison with focus inside is removed. `attached` and `detachedRegions` update a microtask after a removal. Hiding the comparison with `hidden` empties its panels, and `inert` makes them inert too; hiding or inerting an *ancestor* of the comparison is not seen, so set `inactive` on the panels (or hide them too) then. A comparison connecting, or changing its `id`, in a document or shadow root with waiting panels dispatches a non-composed `y11n-compare-connected` event on that root; it is internal, so do not rely on it.

**Accessibility.**

- Tab order follows your DOM order: place panels in a sensible reading order (WCAG 2.4.3), e.g. the toolbar in a header before the comparison and a sidebar after it.
- A detached region's name is prefixed with the comparison's `label` ("Homepage redesign: Transform and alignment settings"); a detached status bar becomes a group named "…: Status". No landmarks are added. Give each comparison its own `label` when several share a page.
- Single-character shortcuts work when the stage is focused, not inside panels.
- Announcements still come from the comparison. When Transform & Align is opened from a button in another panel, it is announced ("Transform and Align opened below the image" / "beside the image") and focus stays on the button. When the mode options are in another panel than the mode buttons, a mode change says where ("Mode switched to fade. Options in Homepage redesign: Mode options."). Moving a region keeps focus on the focused control, and its draft text in a number field.
- A detached Transform & Align is always shown and its button is hidden. A line at its top (`::part(inspector-summary)`) says whether transforms are applied, replacing the button's change dot.
- Hide a detached Transform & Align with `inactive` or `hidden`, not CSS: then it returns in place with its button and the Pan Pad (the single-pointer alternative to dragging, WCAG 2.5.7). If you hide its container with CSS, the comparison cannot tell, and keeping the Pan Pad reachable is up to you (or add `no-pan`).
- Help opened from a detached toolbar is still modal and returns focus to that Help button.
- If your app caps a container that holds panels (a header or sidebar with `overflow: auto`), make it a Tab stop with a name while it overflows (`tabindex="0"` and `aria-label`, or a labelled landmark), so static text after its last control can be scrolled to by keyboard. The demo does this for its header, sidebar, footer and sheet.

#### Upgrading to 0.5.0

- `CompareState` gained an optional `inspectorDetached` field, marked `@internal` (not public API). Existing state literals keep compiling.
- Panel warnings use the new `y11n-panel-warning` event, so `CompareWarningDetail` (the `y11n-warning` detail) is unchanged and exhaustive switches over its codes keep compiling.
- If you serve the stylesheet through `style-href`, regenerate your CSS file from the exported `COMPONENT_CSS`: the panel and fill rules are new.
- Nothing changes without the new attributes or panels: `auto` layout, its CSS and existing Tab sequences are as in 0.4.1.

### Theming

Customize via inherited CSS custom properties (`--y11n-bg`, `--y11n-surface`, `--y11n-surface-elevated`, `--y11n-border`, `--y11n-border-subtle`, `--y11n-text`, `--y11n-text-muted`, `--y11n-accent`, `--y11n-accent-hover`, `--y11n-accent-text`, `--y11n-focus-ring`, `--y11n-danger`, `--y11n-danger-bg`, `--y11n-checker-a`, `--y11n-checker-b`, `--y11n-radius`, `--y11n-stage-min-height`, and for [layouts and panels](#layouts-and-panels) `--y11n-pane-min-height`, `--y11n-inspector-max-block-size`, `--y11n-inspector-width`, `--y11n-panel-fallback-inline-size`), `::part()` hooks (below) and `:state()` hooks (`zoomed`, `dragging`, `warping`, `empty`, `loading`).

#### CSS Shadow Parts

Elements can carry several part names, from generic to specific. For example, a mode button is `button mode-button` (plus `pressed` while selected), so `::part(button)` styles every button and `::part(mode-button)` only the mode switcher.

| Area | Parts |
| --- | --- |
| Layout | `base` (outer frame), `toolbar`, `controls` (mode options bar), `workspace` (stage + inspector), `stage`, `viewport` (focusable comparison area), `inspector`, `status-bar` |
| Toolbar | `mode-group`, `mode-button`, `view-controls`, `indicator` (Transform & Align change dot) |
| Mode options bar | `image-chips`, `chip`, `index-badge` (number on chips and pane headers), `pair-pickers`, `flip-group`, `flip-button`, `flip-readout`, `blink-group`, `blink-button`, `blink-rate`, `slider-label`, `slider-value`, `tint-badge`, `onion-layers`, `diff-metrics`, `diff-details`, `diff-legend`, `measure-again-button` |
| Stage | `pane`, `pane-header`, `pane-title`, `pane-dimensions`, `pane-viewport`, `set-base-button` (Side-by-Side), `image-label` (overlay badge and Wipe's side labels, also `wipe-label`), `wipe-divider`, `wipe-handle`, `diff-legend` (on the stage under `no-controls`), `crosshair` / `crosshair-x` / `crosshair-y`, `empty-state`, `error`, `retry-button`, `unlock-button` |
| Warp | `warp-overlay`, `warp-quad`, `warp-handle`, `warp-corner-grid`, `warp-corner-button` |
| Inspector | `inspector-summary` (detached only), `inspector-section`, `inspector-legend`, `fit-button`, `anchor-grid`, `anchor-button`, `pan-pad`, `pan-button` |
| Form controls | `button` (every button), `icon`, `slider`, `select`, `number-input`, `checkbox` |
| Status | `status-warning` |
| Help dialog | `dialog`, `dialog-header`, `shortcuts-table` |
| State | `pressed` (any toggle button with `aria-pressed="true"`), `expanded` (the Transform & Align button while the inspector is open) |

`::part()` can't be combined with attribute selectors, which is why the `pressed` and `expanded` states are exposed as part names. Pseudo-classes such as `:hover`, `:focus-visible`, `:disabled` and `:checked` work directly:

```css
y11n-image-compare::part(button) { border-radius: 999px; }
y11n-image-compare::part(button pressed) { background: rebeccapurple; color: white; }
y11n-image-compare::part(button):focus-visible { outline: 3px solid orange; }
y11n-image-compare::part(pane-header) { font-weight: 600; }
y11n-image-compare::part(crosshair) { background: magenta; }
```

Keep the stage parts (`viewport`, `pane-viewport`, `pane`, `warp-handle`) to visual changes such as colors, borders, shadows and outlines. Changing their size, padding or position can throw off zoom, pan and warp-handle placement.

## Known Issues

### WCAG 2.3.1 Three Flashes

Two separate statements apply. Neither is evidence about the whole component, and an axe audit does not prove flash safety.

**Blink's own switches are capped, always.** Blink is the only change the component makes without user input. Each switch is committed, acknowledged two animation frames later, and the next one waits at least 350 ms after that acknowledgement and at least the chosen interval (1–3 per second) after the previous commit; handing the display back on Stop goes through the same pacing. So at most three switches (1.5 flashes) fall in any rolling second, half of the 2.3.1 threshold of more than three flashes, whatever `flash-guard` is set to. In practice the 350 ms floor keeps the "3 per second" setting at about 2.6. Browsers do not tell a page when a frame reaches the screen, so the guarantee is stated for commits; compositor delay would have to fit six commits spanning 1.75 s into one second to break it.

**The user's own rapid input is limited only with the opt-in `flash-guard` heuristic.** Several interactions can swap large high-contrast areas of the stage in an instant: switching images in Toggle or the Side-by-Side base, entering or leaving Difference, Invert, Color Tint, scope switches, large Fit↔100% zoom jumps, fast Fade/Opacity/Gain slider moves, and reversing direction while panning or nudging. Done rapidly enough, with high-contrast images, these can flash more than three times per second.

The heuristic is **off by default**. Rate-limiting the user's own input makes the component feel unresponsive or delayed during real comparison work: toggles get skipped and slider or pan movement lags behind the pointer and keys. We judged that cost too high to impose on everyone. Apart from Blink, every flash is a direct result of the user's own repeated input.

Enable it with the `flash-guard` attribute (or `el.flashGuard = true`) when your audience includes people with photosensitive conditions. It reduces the risk; it does not measure luminance or flash area, so it is not by itself evidence of 2.3.1 conformance:

```html
<y11n-image-compare flash-guard>…</y11n-image-compare>
```

With `flash-guard`, abrupt high-contrast changes (including Wipe divider jumps and Flip) share a budget of 4 per rolling second (at most 2 full flashes, below the 3-per-second threshold). Discrete toggles over budget are skipped with a screen-reader notice. Slider moves and keyboard / Pan Pad pans are never dropped: the control keeps the user's value and the stage catches up as soon as the budget allows. Steady one-direction panning and small same-direction slider steps are never delayed. The budget is a conservative heuristic: it does not measure actual luminance or flash area.

Independent of `flash-guard`, image-switching shortcut keys ignore auto-repeat, so holding a key down does not cycle images.

### Single-pointer alternatives with some opt-outs (until 0.4.1)

These are 0.3.0 behaviour, fixed in 0.4.1:

- `no-inspector` and `no-toolbar` remove the Pan Pad but leave drag pan on. Workaround: add `no-pan`.
- `no-toolbar` with `fit="warp"` leaves the warp handles draggable while their stepper alternative is unreachable. Workaround: do not combine them, or add `no-inspector`.
- In Wipe, the warp handles are hidden (the whole stage is the divider's tap track), so warp is edited through Transform & Align's steppers. Under `no-toolbar` that panel is unreachable, so warp cannot be edited while in Wipe.

### Difference without a readable canvas

When the browser cannot read the pixels back for a reason other than cross-origin taint (for example a canvas context failure), Difference shows a notice on the stage, announces it, and offers **Measure again** in its options bar. Under `no-controls` there is no button; the notice and the status region still report the failure.

## Development

```bash
pnpm install
pnpm dev          # Start interactive Vite playground
pnpm typecheck    # Strict TypeScript check
pnpm test         # Run Vitest unit & component suite (non-watch)
pnpm test:e2e     # Run Playwright Chromium E2E + axe-core WCAG 2.2 AA audit
pnpm build        # Build ESM library (index.js + panel.js) + TypeScript declarations
pnpm check        # typecheck, unit tests, build, then check the published typings and bundle sizes
pnpm check:full   # check, then every E2E run below
pnpm test:e2e:cross  # Panel, layout keyboard/axe/budget and engine-probe specs in Firefox and WebKit
pnpm test:e2e:smoke  # Non-blocking Firefox/WebKit smoke of the component and feature specs (fails only on new failures)
pnpm test:e2e:leak   # Panel leak check (Chromium with gc exposed)
pnpm test:e2e:dist   # Build, then check the comparison and panel bundles from dist/ work together
```

The Firefox and WebKit runs need those browsers once: `pnpm exec playwright install firefox webkit`.

## License

MIT
