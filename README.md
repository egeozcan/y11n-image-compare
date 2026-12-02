# `<y11n-image-compare>`

A zero-runtime-dependency, framework-agnostic, accessibility-first Web Component for comparing **2 to 6 images** with synchronized world-space zoom & pan, 9-point anchor alignment, fine pixel offsets, dimension stretching, and 4-corner projective homography warping. Built to WCAG 2.2 AA; flash limiting (2.3.1) is opt-in via `flash-guard`, see [Known Issues](#known-issues).

## Features

- **2 to 6 Images**: Supports declarative Light DOM `<img>` or `<figure>/<figcaption>` children as well as a reactive programmatic `.images` API. Safely clamps `> 6` images with a `y11n-warning` event and handles `0`/`1` image and partial load errors gracefully.
- **5 Comparison Views**:
  - **Side-by-Side** (`side-by-side`): Container-query-responsive grid (2–6 panes) with synchronized world-space zoom/pan and optional dual-contrast synced crosshair.
  - **Click to Toggle** (`toggle`): Click/tap (or `Space`/`Enter`) to cycle through all images or toggle Pair A↔B, `Shift+Click` to step backward, with clean click-vs-drag disambiguation.
  - **Fade** (`fade`): Bleed-free linear crossfade slider between Pair A↔B or continuous Sequence scrub across all 2–6 images.
  - **Onion Skin** (`onion-skin`): Pair overlay or equal-weight normalized All-Layers stack with per-layer visibility checkboxes and pure-CSS warm/cool Color Tint inspection.
  - **Difference** (`difference`): Independently black-matted CSS `mix-blend-mode: difference` with `1×–10×` Gain amplification, Invert toggle, and an automatic pixel-difference + 3×3 spatial breakdown text alternative (including 4-corner warps) for same-origin or CORS-enabled (`crossorigin="anonymous"`) images. For cross-origin images without CORS headers (where browser security blocks pixel readback), supply a `diff-description` attribute or pair-specific `diffDescriptions` map so assistive-tech users receive a WCAG 1.1.1 text equivalent (otherwise Difference shows an accessible notice with a one-click switch to Side-by-Side rather than rendering an undescribed map).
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
| `mode` | `mode` | `side-by-side` \| `toggle` \| `fade` \| `onion-skin` \| `difference` | `side-by-side` |
| `modes` | `modes` | Space- or comma-separated list of modes the user can switch between (see [Turning features off](#turning-features-off)) | all modes |
| `fit` | `fit` | `none` \| `contain` \| `cover` \| `stretch` \| `warp` | `contain` |
| `fit-reference` | `fitReference` | `base` \| `largest` \| `smallest` | `base` |
| `anchor` | `anchor` | `top-left` … `bottom-right` (9-point grid) | `center` |
| `zoom` | `zoom` | `0` (Fit) or `0.1`–`16` | `0` |
| `fade` | `fade` | `0`–`100` | `50` |
| `onion-opacity` | `onionOpacity` | `0`–`100` | `50` |
| `diff-gain` | `diffGain` | `1`–`10` | `1` |
| `active-index` | `activeIndex` | `0`–`5` | `0` |
| `compare-index` | `compareIndex` | `0`–`5` | `1` |
| `theme` | `theme` | `auto` \| `light` \| `dark` | `auto` |
| `label` | `accessibleLabel` | Accessible region name | `Image comparison` |
| `flash-guard` | `flashGuard` | Boolean; opt-in WCAG 2.3.1 flash limiter (see [Known Issues](#known-issues)) | off |

### Turning features off

Every optional feature can be removed with a boolean `no-<feature>` attribute. `barebones` removes all of them at once, leaving only the images in the current mode. Turning a feature off removes its UI and its pointer and keyboard input. The matching attributes and properties (`mode`, `zoom`, `fade`, `active-index`, …) still work, so you can drive a barebones component from your own controls.

| Attribute | Removes |
| :--- | :--- |
| `no-toolbar` | The whole top toolbar (mode switcher, zoom buttons, Labels, Transform & Align, help, Play Animation) |
| `no-mode-switcher` | The mode buttons. Set the mode with `mode` |
| `no-controls` | The mode options bar: image chips, Base/Compare pickers, Fade/Opacity/Gain sliders, and each mode's toggles |
| `no-inspector` | Transform & Align (button and panel), the "Stretch to match" shortcut, and the warp corner handles |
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

### Events

- `y11n-mode-change` (`{ mode }`)
- `y11n-view-change` (`{ zoom, panX, panY, isFit }`)
- `y11n-selection-change` (`{ activeIndex, compareIndex }`)
- `y11n-transform-change` (`{ fit, fitReference, anchor, offsets, warps }`)
- `y11n-images-change` (`{ count, clamped, images }`)
- `y11n-warning` (`{ code, message, ... }`) — codes include `MAX_IMAGES_EXCEEDED`, `INVALID_WARP_QUAD`, `IMAGE_LOAD_ERROR`, `INVALID_IMAGE_INPUT`, `INVALID_MODES`, `CROSS_REALM_ADOPTION`
- Moving an element into a document from another window (e.g. into or out of an `<iframe>`) is not supported: listeners and timers belong to the window that created it and stop when that window's document goes away. A `CROSS_REALM_ADOPTION` warning is fired; create a new element in the destination window instead.

### Layout

The element is `display: block` and fills its container's width in normal flow. As a flex or grid item without an explicit size it falls back to a 640px intrinsic width (shrinking when space is tight); give it `flex: 1` (or a width) to fill the remaining space next to a sidebar.

### Theming

Customize via inherited CSS custom properties (`--y11n-bg`, `--y11n-surface`, `--y11n-surface-elevated`, `--y11n-border`, `--y11n-text`, `--y11n-text-muted`, `--y11n-accent`, `--y11n-accent-text`, `--y11n-focus-ring`, `--y11n-radius`, `--y11n-stage-min-height`), `::part()` hooks (below) and `:state()` hooks (`zoomed`, `dragging`, `warping`, `empty`, `loading`).

#### CSS Shadow Parts

Elements can carry several part names, from generic to specific. For example, a mode button is `button mode-button` (plus `pressed` while selected), so `::part(button)` styles every button and `::part(mode-button)` only the mode switcher.

| Area | Parts |
| --- | --- |
| Layout | `base` (outer frame), `toolbar`, `controls` (mode options bar), `workspace` (stage + inspector), `stage`, `viewport` (focusable comparison area), `inspector`, `status-bar` |
| Toolbar | `mode-group`, `mode-button`, `view-controls`, `indicator` (Transform & Align change dot) |
| Mode options bar | `image-chips`, `chip`, `index-badge` (number on chips and pane headers), `pair-pickers`, `slider-label`, `slider-value`, `tint-badge`, `onion-layers`, `diff-metrics`, `diff-details` |
| Stage | `pane`, `pane-header`, `pane-title`, `pane-dimensions`, `pane-viewport`, `set-base-button` (Side-by-Side), `image-label` (overlay badge), `crosshair` / `crosshair-x` / `crosshair-y`, `empty-state`, `error`, `retry-button`, `unlock-button` |
| Warp | `warp-overlay`, `warp-quad`, `warp-handle`, `warp-corner-grid`, `warp-corner-button` |
| Inspector | `inspector-section`, `inspector-legend`, `fit-button`, `anchor-grid`, `anchor-button`, `pan-pad`, `pan-button` |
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

### WCAG 2.3.1 Three Flashes is not enforced by default

Several interactions can swap large high-contrast areas of the stage in an instant: switching images in Toggle or the Side-by-Side base, entering or leaving Difference, Invert, Color Tint, scope switches, large Fit↔100% zoom jumps, fast Fade/Opacity/Gain slider moves, and reversing direction while panning or nudging. Done rapidly enough, with high-contrast images, these can flash more than three times per second.

The component ships a flash limiter, but it is **off by default**. Rate-limiting the user's own input makes the component feel unresponsive or delayed during real comparison work: toggles get skipped and slider or pan movement lags behind the pointer and keys. We judged that cost too high to impose on everyone. Every flash is a direct result of the user's own repeated input; the component never flashes on its own.

Enable it with the `flash-guard` attribute (or `el.flashGuard = true`) when your audience includes people with photosensitive conditions, or when your conformance target requires 2.3.1:

```html
<y11n-image-compare flash-guard>…</y11n-image-compare>
```

With `flash-guard`, abrupt high-contrast changes share a budget of 4 per rolling second (at most 2 full flashes, below the 3-per-second threshold). Discrete toggles over budget are skipped with a screen-reader notice. Slider moves and keyboard / Pan Pad pans are never dropped: the control keeps the user's value and the stage catches up as soon as the budget allows. Steady one-direction panning and small same-direction slider steps are never delayed. The budget is a conservative heuristic: it does not measure actual luminance or flash area.

Independent of `flash-guard`, image-switching shortcut keys ignore auto-repeat, so holding a key down does not cycle images.

## Development

```bash
pnpm install
pnpm dev          # Start interactive Vite playground
pnpm typecheck    # Strict TypeScript check
pnpm test         # Run Vitest unit & component suite (non-watch)
pnpm test:e2e     # Run Playwright Chromium E2E + axe-core WCAG 2.2 AA audit
pnpm build        # Build ESM library + TypeScript declarations
```

## License

MIT
