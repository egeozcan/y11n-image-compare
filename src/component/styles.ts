/** Declarations of the explicit themes, shared by the comparison's and the panels' theme rules */
const LIGHT_TOKENS = `  color-scheme: light;
  --_t-bg: var(--_bg-light);
  --_t-surface: var(--_surface-light);
  --_t-surface-elevated: var(--_surface-elevated-light);
  --_t-border: var(--_border-light);
  --_t-border-subtle: var(--_border-subtle-light);
  --_t-text: var(--_text-light);
  --_t-text-muted: var(--_text-muted-light);
  --_t-accent: var(--_accent-light);
  --_t-accent-hover: var(--_accent-hover-light);
  --_t-accent-text: var(--_accent-text-light);
  --_t-focus-ring: var(--_focus-ring-light);
  --_t-danger: var(--_danger-light);
  --_t-danger-bg: var(--_danger-bg-light);
  --_t-checker-a: var(--_checker-a-light);
  --_t-checker-b: var(--_checker-b-light);
`;

const DARK_TOKENS = `  color-scheme: dark;
  --_t-bg: var(--_bg-dark);
  --_t-surface: var(--_surface-dark);
  --_t-surface-elevated: var(--_surface-elevated-dark);
  --_t-border: var(--_border-dark);
  --_t-border-subtle: var(--_border-subtle-dark);
  --_t-text: var(--_text-dark);
  --_t-text-muted: var(--_text-muted-dark);
  --_t-accent: var(--_accent-dark);
  --_t-accent-hover: var(--_accent-hover-dark);
  --_t-accent-text: var(--_accent-text-dark);
  --_t-focus-ring: var(--_focus-ring-dark);
  --_t-danger: var(--_danger-dark);
  --_t-danger-bg: var(--_danger-bg-dark);
  --_t-checker-a: var(--_checker-a-dark);
  --_t-checker-b: var(--_checker-b-dark);
`;

const FORCED_COLOR_TOKENS = `    --_bg: Canvas;
    --_surface: Canvas;
    --_surface-elevated: Canvas;
    --_border: ButtonBorder;
    --_border-subtle: ButtonBorder;
    --_text: CanvasText;
    --_text-muted: CanvasText;
    --_accent: Highlight;
    --_accent-hover: Highlight;
    --_accent-text: HighlightText;
    --_focus-ring: Highlight;
    --_danger: CanvasText;
    --_danger-bg: Canvas;
`;

export const COMPONENT_CSS = /* css */ `
:host {
  display: block;
  container-type: inline-size;
  container-name: y11n-root;
  /* inline-size containment makes the content-based width 0; give flex/inline/grid "auto" sizing a
     usable fallback, and let flex rows still shrink it (min-inline-size:auto would equal the fallback) */
  contain-intrinsic-inline-size: 640px;
  min-inline-size: 0;
  color-scheme: light dark;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 0.875rem;
  line-height: 1.4;

  /* Light defaults */
  --_bg-light: #f8fafc;
  --_surface-light: #ffffff;
  --_surface-elevated-light: #f1f5f9;
  --_border-light: #64748b;
  --_border-subtle-light: #cbd5e1;
  --_text-light: #0f172a;
  --_text-muted-light: #475569;
  --_accent-light: #1d4ed8;
  --_accent-hover-light: #1e40af;
  --_accent-text-light: #ffffff;
  --_focus-ring-light: #1d4ed8;
  --_danger-light: #b91c1c;
  --_danger-bg-light: #fef2f2;
  --_checker-a-light: #e2e8f0;
  --_checker-b-light: #f8fafc;

  /* Dark defaults */
  --_bg-dark: #09090b;
  --_surface-dark: #18181b;
  --_surface-elevated-dark: #27272a;
  --_border-dark: #82828c;
  --_border-subtle-dark: #3f3f46;
  --_text-dark: #fafafa;
  --_text-muted-dark: #a1a1aa;
  --_accent-dark: #60a5fa;
  --_accent-hover-dark: #93c5fd;
  --_accent-text-dark: #09090b;
  --_focus-ring-dark: #93c5fd;
  --_danger-dark: #fca5a5;
  --_danger-bg-dark: #450a0a;
  --_checker-a-dark: #27272a;
  --_checker-b-dark: #18181b;

  /* Active computed private tokens (light fallback) */
  --_t-bg: var(--_bg-light);
  --_t-surface: var(--_surface-light);
  --_t-surface-elevated: var(--_surface-elevated-light);
  --_t-border: var(--_border-light);
  --_t-border-subtle: var(--_border-subtle-light);
  --_t-text: var(--_text-light);
  --_t-text-muted: var(--_text-muted-light);
  --_t-accent: var(--_accent-light);
  --_t-accent-hover: var(--_accent-hover-light);
  --_t-accent-text: var(--_accent-text-light);
  --_t-focus-ring: var(--_focus-ring-light);
  --_t-danger: var(--_danger-light);
  --_t-danger-bg: var(--_danger-bg-light);
  --_t-checker-a: var(--_checker-a-light);
  --_t-checker-b: var(--_checker-b-light);

  /* Public consumer overrides read without seeding public custom properties */
  --_bg: var(--y11n-bg, var(--_t-bg));
  --_surface: var(--y11n-surface, var(--_t-surface));
  --_surface-elevated: var(--y11n-surface-elevated, var(--_t-surface-elevated));
  --_border: var(--y11n-border, var(--_t-border));
  --_border-subtle: var(--y11n-border-subtle, var(--_t-border-subtle));
  --_text: var(--y11n-text, var(--_t-text));
  --_text-muted: var(--y11n-text-muted, var(--_t-text-muted));
  --_accent: var(--y11n-accent, var(--_t-accent));
  --_accent-hover: var(--y11n-accent-hover, var(--_t-accent-hover));
  --_accent-text: var(--y11n-accent-text, var(--_t-accent-text));
  --_focus-ring: var(--y11n-focus-ring, var(--_t-focus-ring));
  --_danger: var(--y11n-danger, var(--_t-danger));
  --_danger-bg: var(--y11n-danger-bg, var(--_t-danger-bg));
  --_checker-a: var(--y11n-checker-a, var(--_t-checker-a));
  --_checker-b: var(--y11n-checker-b, var(--_t-checker-b));
  --_radius: var(--y11n-radius, 0.5rem);
  --_stage-min-height: var(--y11n-stage-min-height, 420px);
}

@media (prefers-color-scheme: dark) {
  :host(:not([theme="light"])) {
    --_t-bg: var(--_bg-dark);
    --_t-surface: var(--_surface-dark);
    --_t-surface-elevated: var(--_surface-elevated-dark);
    --_t-border: var(--_border-dark);
    --_t-border-subtle: var(--_border-subtle-dark);
    --_t-text: var(--_text-dark);
    --_t-text-muted: var(--_text-muted-dark);
    --_t-accent: var(--_accent-dark);
    --_t-accent-hover: var(--_accent-hover-dark);
    --_t-accent-text: var(--_accent-text-dark);
    --_t-focus-ring: var(--_focus-ring-dark);
    --_t-danger: var(--_danger-dark);
    --_t-danger-bg: var(--_danger-bg-dark);
    --_t-checker-a: var(--_checker-a-dark);
    --_t-checker-b: var(--_checker-b-dark);
  }
}

@supports (color: light-dark(white, black)) {
  :host {
    --_t-bg: light-dark(var(--_bg-light), var(--_bg-dark));
    --_t-surface: light-dark(var(--_surface-light), var(--_surface-dark));
    --_t-surface-elevated: light-dark(var(--_surface-elevated-light), var(--_surface-elevated-dark));
    --_t-border: light-dark(var(--_border-light), var(--_border-dark));
    --_t-border-subtle: light-dark(var(--_border-subtle-light), var(--_border-subtle-dark));
    --_t-text: light-dark(var(--_text-light), var(--_text-dark));
    --_t-text-muted: light-dark(var(--_text-muted-light), var(--_text-muted-dark));
    --_t-accent: light-dark(var(--_accent-light), var(--_accent-dark));
    --_t-accent-hover: light-dark(var(--_accent-hover-light), var(--_accent-hover-dark));
    --_t-accent-text: light-dark(var(--_accent-text-light), var(--_accent-text-dark));
    --_t-focus-ring: light-dark(var(--_focus-ring-light), var(--_focus-ring-dark));
    --_t-danger: light-dark(var(--_danger-light), var(--_danger-dark));
    --_t-danger-bg: light-dark(var(--_danger-bg-light), var(--_danger-bg-dark));
    --_t-checker-a: light-dark(var(--_checker-a-light), var(--_checker-a-dark));
    --_t-checker-b: light-dark(var(--_checker-b-light), var(--_checker-b-dark));
  }
}

:host([theme="light"]) {
${LIGHT_TOKENS}}

:host([theme="dark"]) {
${DARK_TOKENS}}

:host([hidden]),
[hidden] {
  display: none !important;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

button,
input,
select {
  font: inherit;
  color: inherit;
}

.visually-hidden:where(:not(:focus-within, :active)) {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

.tabular {
  font-variant-numeric: tabular-nums;
}

.root {
  display: flex;
  flex-direction: column;
  background: var(--_surface);
  color: var(--_text);
  border: 1px solid var(--_border);
  border-radius: var(--_radius);
  overflow: clip;
  min-width: 0;
}

.slot-sink {
  display: none;
}

/* ---------- Buttons & Inputs ---------- */

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.375rem;
  min-block-size: 32px;
  min-inline-size: 32px;
  max-inline-size: 100%;
  padding: 0.25rem 0.625rem;
  border: 1px solid var(--_border);
  border-radius: 0.375rem;
  background: var(--_surface);
  color: var(--_text);
  cursor: pointer;
  white-space: normal;
  text-align: center;
  overflow-wrap: anywhere;
  font-weight: 500;
  line-height: 1.2;
}

.btn:hover:not(:disabled) {
  background: var(--_surface-elevated);
}

.btn[aria-pressed="true"],
.btn[aria-expanded="true"],
.btn.is-active {
  background: var(--_accent);
  color: var(--_accent-text);
  border-color: var(--_accent);
}

.btn[aria-pressed="true"]:hover:not(:disabled),
.btn[aria-expanded="true"]:hover:not(:disabled),
.btn.is-active:hover:not(:disabled) {
  background: var(--_accent-hover);
  border-color: var(--_accent-hover);
}

.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.btn-icon {
  padding: 0.25rem;
}

.btn-compact {
  padding: 0.2rem 0.45rem;
  font-size: 0.8125rem;
}

.btn svg {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
}

.indicator-dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 50%;
  background: currentColor;
  border: 1px solid currentColor;
  flex-shrink: 0;
}

.btn:not([aria-expanded="true"]) .indicator-dot {
  background: var(--_accent);
  border-color: var(--_accent);
}

.select,
.num-input {
  min-block-size: 32px;
  min-inline-size: 0;
  max-inline-size: 100%;
  padding: 0.2rem 0.45rem;
  border: 1px solid var(--_border);
  border-radius: 0.375rem;
  background: var(--_surface);
  color: var(--_text);
}

.select {
  text-overflow: ellipsis;
}

.num-input[aria-invalid="true"] {
  border-color: var(--_danger);
  background: var(--_danger-bg);
}

.num-input {
  width: 4.75rem;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.check-label {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  min-block-size: 32px;
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
  cursor: pointer;
  user-select: none;
}

.check-label input[type="checkbox"] {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  accent-color: var(--_accent);
  margin: 0;
}

.check-label span {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

/* Focus indicators */
:where(button, input, select, [tabindex="0"]):focus-visible {
  outline: 2px solid var(--_focus-ring);
  outline-offset: 2px;
}

/* ---------- Native Range Sliders ---------- */

input[type="range"] {
  --slider-track-size: 0.375rem;
  --slider-thumb-size: 1.125rem;
  --slider-track-radius: 999px;
  --slider-thumb-radius: 50%;
  --slider-track-color: var(--_border-subtle);
  --slider-fill-color: var(--_accent);
  --slider-thumb-color: var(--_accent);
  --slider-direction: to right;
  --attr-min: 0;
  --attr-max: 100;
  --control-value: 50;
  --slider-progress: calc(progress(var(--control-value), var(--attr-min), var(--attr-max)) * 100%);

  appearance: none;
  flex: 1 1 auto;
  inline-size: 100%;
  min-inline-size: 4rem;
  block-size: 32px;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0.25rem;
  background: transparent;
  cursor: pointer;
}

@supports not (opacity: progress(1, 0, 100)) {
  input[type="range"] {
    --slider-progress: calc(
      (var(--control-value) - var(--attr-min)) /
      max(1, (var(--attr-max) - var(--attr-min))) * 100%
    );
  }
}

input[type="range"]:dir(rtl) {
  --slider-direction: to left;
}

input[type="range"]::-webkit-slider-runnable-track {
  block-size: var(--slider-track-size);
  border: 1px solid var(--_border);
  border-radius: var(--slider-track-radius);
  background: linear-gradient(
    var(--slider-direction),
    var(--slider-fill-color) var(--slider-progress),
    var(--slider-track-color) var(--slider-progress)
  );
}

input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  inline-size: var(--slider-thumb-size);
  block-size: var(--slider-thumb-size);
  margin-block-start: calc((var(--slider-track-size) - var(--slider-thumb-size)) / 2 - 1px);
  border: 2px solid var(--_surface);
  border-radius: var(--slider-thumb-radius);
  background: var(--slider-thumb-color);
  box-shadow: 0 0 0 1px var(--_border);
}

input[type="range"]::-moz-range-track {
  block-size: var(--slider-track-size);
  border: 1px solid var(--_border);
  border-radius: var(--slider-track-radius);
  background: var(--slider-track-color);
}

input[type="range"]::-moz-range-progress {
  block-size: var(--slider-track-size);
  border-radius: var(--slider-track-radius);
  background: var(--slider-fill-color);
}

input[type="range"]::-moz-range-thumb {
  inline-size: var(--slider-thumb-size);
  block-size: var(--slider-thumb-size);
  border: 2px solid var(--_surface);
  border-radius: var(--slider-thumb-radius);
  background: var(--slider-thumb-color);
  box-shadow: 0 0 0 1px var(--_border);
}

input[type="range"]:focus-visible {
  outline: 2px solid var(--_focus-ring);
  outline-offset: 2px;
}

/* ---------- Toolbar & Mode Bar ---------- */

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  background: var(--_surface-elevated);
  border-bottom: 1px solid var(--_border-subtle);
}

.toolbar-section {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.mode-group {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.zoom-readout {
  min-inline-size: 3.5rem;
  text-align: center;
}

.mode-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  padding: 0.5rem 0.75rem;
  background: var(--_surface);
  border-bottom: 1px solid var(--_border-subtle);
  min-inline-size: 0;
}

.mode-bar-section {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.mode-bar-section > span {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.image-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.chip-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 0.25rem;
  background: color-mix(in oklab, currentColor 14%, transparent);
  font-size: 0.75rem;
  font-weight: 700;
  flex-shrink: 0;
}

.slider-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-inline-size: 0;
  max-inline-size: 100%;
  flex: 1 1 11rem;
}

.slider-label {
  font-weight: 500;
}

.slider-value {
  min-inline-size: 3rem;
  text-align: right;
  font-weight: 600;
  color: var(--_text-muted);
}

.pair-pickers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.pair-pickers .select {
  max-inline-size: min(100%, 14rem);
  flex: 1 1 auto;
}

.inline-field {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.inline-field label {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--_text-muted);
}

.diff-details {
  min-inline-size: 0;
  max-inline-size: 100%;
  font-size: 0.8125rem;
}

.diff-details summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--_text);
  padding: 0.25rem 0.5rem;
  border: 1px solid var(--_border);
  border-radius: 0.375rem;
  background: var(--_surface-elevated);
  min-block-size: 32px;
  display: inline-flex;
  align-items: center;
}

.diff-breakdown-panel {
  margin-top: 0.5rem;
  padding: 0.5rem;
  border: 1px solid var(--_border-subtle);
  border-radius: 0.375rem;
  background: var(--_surface);
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.diff-spatial-text {
  margin: 0;
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.diff-breakdown-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 0.375rem;
  font-size: 0.75rem;
}

.diff-breakdown-table th,
.diff-breakdown-table td {
  padding: 0.2rem 0.4rem;
  border: 1px solid var(--_border-subtle);
  text-align: left;
}

.onion-layers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.tint-legend {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.75rem;
  color: var(--_text-muted);
}

.tint-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem 0.4rem;
  border-radius: 999px;
  border: 1px solid var(--_border);
  font-weight: 600;
}

.diff-badge {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  background: var(--_surface-elevated);
  border: 1px solid var(--_border-subtle);
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--_text-muted);
}

/* ---------- Workspace (Stage + Dockable Inspector) ---------- */

.workspace {
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--_bg);
}

.stage-shell {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: var(--_stage-min-height);
  display: flex;
  flex-direction: column;
}

.stage-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: var(--_stage-min-height);
  overflow: hidden;
  user-select: none;
  touch-action: pan-y;
  background: repeating-conic-gradient(var(--_checker-a) 0 25%, var(--_checker-b) 0 50%) 0 / 16px 16px;
}

.stage-viewport.native-pinch {
  touch-action: pan-y pinch-zoom;
}

.stage-viewport.is-pannable {
  cursor: grab;
}

.stage-viewport.is-zoomed {
  touch-action: none;
}

.stage-viewport.is-dragging {
  cursor: grabbing;
  touch-action: none;
}

/* Component zoom off: the browser's pinch-zoom must work even when a second finger joins a drag */
.stage-viewport.native-pinch.is-dragging {
  touch-action: pan-y pinch-zoom;
}

/* Neither component pan nor zoom: every touch gesture belongs to the page */
.stage-viewport.native-touch,
.stage-viewport.native-touch.is-dragging {
  touch-action: auto;
}

.stage-viewport.is-toggle-cursor {
  cursor: pointer;
}

.stage-viewport:focus-visible {
  outline: none;
}

/* Two-tone focus indicator painted ABOVE image layers so contrast > 7:1 over ANY image color */
.stage-viewport:focus-visible::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 20;
  pointer-events: none;
  border: 3px solid #09090b;
  box-shadow: inset 0 0 0 3px #ffffff;
}

/* Empty / 1-image notice */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2rem 1rem;
  min-height: var(--_stage-min-height);
  text-align: center;
  color: var(--_text-muted);
  background: var(--_bg);
}

.empty-state strong {
  color: var(--_text);
  font-size: 1rem;
}

.single-preview,
.single-preview-still {
  max-width: min(100%, 420px);
  max-height: 260px;
  object-fit: contain;
  border: 1px solid var(--_border);
  border-radius: 0.375rem;
  background: repeating-conic-gradient(var(--_checker-a) 0 25%, var(--_checker-b) 0 50%) 0 / 16px 16px;
}

/* ---------- Overlay Stage (Toggle / Fade / Onion / Difference) ---------- */

.overlay-canvas {
  position: absolute;
  inset: 0;
  overflow: hidden;
}

.camera-world {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  transform-style: flat;
  will-change: transform;
}

.ref-frame {
  position: relative;
  transform-style: flat;
}

.ref-frame.is-clipped {
  overflow: hidden;
}

.ref-frame.is-fade-root,
.ref-frame.is-onion-all-root {
  isolation: isolate;
}

@supports (mix-blend-mode: plus-lighter) {
  .ref-frame.is-fade-root .stage-layer.is-fade-layer,
  .ref-frame.is-onion-all-root .stage-layer.is-onion-additive {
    mix-blend-mode: plus-lighter;
  }
}

.ref-frame.is-diff-root {
  isolation: isolate;
  overflow: hidden;
  background: #000000;
  forced-color-adjust: none;
  filter: brightness(var(--_diff-gain, 1)) invert(var(--_diff-invert, 0));
}

.diff-surface {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #000000;
  forced-color-adjust: none;
  isolation: isolate;
  pointer-events: none;
}

.diff-surface.is-diff-compare {
  mix-blend-mode: difference;
}

.ref-frame.show-ghost-outline {
  outline: 2px dashed #ffffff;
  box-shadow: 0 0 0 2px #09090b;
}

.ref-frame.show-ref-bounds {
  outline: 1px dashed var(--_border);
}

.stage-layer {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
  transform-style: flat;
  pointer-events: none;
}

.stage-layer img,
.stage-layer canvas.still-canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: fill;
  max-width: none;
  max-height: none;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
}

.stage-viewport.is-crisp img,
.stage-viewport.is-crisp canvas.still-canvas {
  image-rendering: pixelated;
}

.stage-layer.is-diff-compare {
  mix-blend-mode: difference;
}

.stage-layer.is-tint-base img,
.stage-layer.is-tint-base canvas.still-canvas {
  filter: sepia(1) saturate(3) hue-rotate(-50deg);
}

.stage-layer.is-tint-compare img,
.stage-layer.is-tint-compare canvas.still-canvas {
  filter: sepia(1) saturate(3) hue-rotate(150deg);
}

/* Sticky touch-reachable bar BELOW stage when zoomed so mobile users can exit pan & unlock scroll
   without overlapping Set Base OR shifting stage-viewport top on first cursor-anchored zoom from Fit */
.stage-floating-controls {
  position: sticky;
  bottom: 0;
  z-index: 12;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 0.375rem;
  padding: 0.375rem 0.5rem;
  background: var(--_surface-elevated);
  border-top: 1px solid var(--_border-subtle);
}

.stage-unlock-btn {
  background: var(--_surface);
}

/* Non-obstructing overlay badge (bottom-left, pointer-events: none) */
.stage-badge {
  position: absolute;
  left: 0.625rem;
  bottom: 0.625rem;
  z-index: 5;
  pointer-events: none;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  max-inline-size: calc(100% - 1.25rem);
  white-space: normal;
  overflow-wrap: anywhere;
  padding: 0.25rem 0.625rem;
  border-radius: 0.375rem;
  background: color-mix(in oklab, var(--_surface) 90%, transparent);
  color: var(--_text);
  border: 1px solid var(--_border);
  font-size: 0.75rem;
  font-weight: 600;
  backdrop-filter: blur(4px);
}

.stage-badge[hidden] {
  display: none;
}

/* Error banner / card inside stage / pane — constrained strictly inside viewport so Retry never clips */
.error-card {
  position: absolute;
  inset: 0.75rem;
  z-index: 6;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: safe center;
  gap: 0.5rem;
  padding: 0.75rem;
  max-inline-size: calc(100% - 1.5rem);
  max-block-size: calc(100% - 1.5rem);
  overflow-y: auto;
  overflow-x: hidden;
  border-radius: 0.375rem;
  border: 1px solid var(--_danger);
  background: var(--_danger-bg);
  color: var(--_danger);
  text-align: center;
}

.error-card > p,
.error-card > span {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.error-card > .btn {
  align-self: center;
  flex-shrink: 0;
}

.error-banner {
  position: absolute;
  top: 0.5rem;
  left: 0.5rem;
  right: 0.5rem;
  z-index: 6;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  padding: 0.5rem 0.625rem;
  max-inline-size: calc(100% - 1rem);
  max-block-size: calc(100% - 1rem);
  overflow-y: auto;
  overflow-x: hidden;
  border-radius: 0.375rem;
  border: 1px solid var(--_danger);
  background: var(--_danger-bg);
  color: var(--_danger);
  font-size: 0.8125rem;
}

.error-banner-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.375rem 0.5rem;
  min-inline-size: 0;
  max-inline-size: 100%;
}

.error-banner-row > span {
  flex: 1 1 8rem;
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
  word-break: break-word;
  text-align: left;
}

.error-banner-row > .btn {
  flex: 0 0 auto;
}

/* ---------- Side-by-Side Grid ---------- */

.sbs-grid {
  display: grid;
  gap: 2px;
  background: var(--_border);
  min-height: var(--_stage-min-height);
  height: 100%;
  grid-template-columns: 1fr;
}

.sbs-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 220px;
  background: var(--_surface);
}

.sbs-pane-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.25rem 0.5rem;
  padding: 0.3rem 0.5rem;
  background: var(--_surface-elevated);
  border-bottom: 1px solid var(--_border-subtle);
  font-size: 0.75rem;
  min-inline-size: 0;
}

.sbs-pane-title {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  flex: 1 1 6rem;
  min-inline-size: 0;
  max-inline-size: 100%;
  font-weight: 600;
}

.sbs-pane-meta > button {
  /* Fits "Base (A)" and "Set Base" alike, so Flip swapping them never rewraps a header */
  min-inline-size: 5.5em;
  justify-content: center;
}

.sbs-pane-name {
  /* One line: pane geometry never depends on label text or role (the full name is in the title) */
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.sbs-pane-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  color: var(--_text-muted);
  min-inline-size: 0;
  max-inline-size: 100%;
}

.sbs-pane-meta > span {
  min-inline-size: 0;
  max-inline-size: 100%;
  overflow-wrap: anywhere;
}

.sbs-pane-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 190px;
  overflow: hidden;
  background: repeating-conic-gradient(var(--_checker-a) 0 25%, var(--_checker-b) 0 50%) 0 / 16px 16px;
}

/* Dual-contrast synced crosshair */
.crosshair-x,
.crosshair-y {
  position: absolute;
  pointer-events: none;
  z-index: 4;
}

.crosshair-x {
  left: 0;
  right: 0;
  height: 2px;
  border-top: 1px dashed #ffffff;
  border-bottom: 1px dashed #09090b;
}

.crosshair-y {
  top: 0;
  bottom: 0;
  width: 2px;
  border-left: 1px dashed #ffffff;
  border-right: 1px dashed #09090b;
}

/* ---------- Wipe ---------- */

.wipe-ui {
  position: absolute;
  inset: 0;
  z-index: 7;
  pointer-events: none;
}

.wipe-ui[hidden] {
  display: none;
}

/* Wipe's clip surfaces sit where the reference frame is and clip in its coordinates */
.wipe-surface {
  position: absolute;
  inset: 0;
  overflow: visible;
  transform-style: flat;
}

/* Dual-contrast divider (same treatment as the crosshair, visible in forced colours too) */
.wipe-divider {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 4px;
  transform: translateX(-50%);
  border-left: 1px solid #09090b;
  border-right: 1px solid #09090b;
  background: #ffffff;
}

.wipe-handle {
  position: absolute;
  top: 50%;
  width: 44px;
  height: 44px;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  /* Declared before any contact: setting it at pointerdown is too late under Pointer Events */
  touch-action: none;
  cursor: ew-resize;
  border: 2px solid #09090b;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 0 0 2px #ffffff, 0 2px 6px rgb(0 0 0 / 0.45);
}

.wipe-handle::before,
.wipe-handle::after {
  content: '';
  position: absolute;
  top: 50%;
  border: 6px solid transparent;
  transform: translateY(-50%);
}

.wipe-handle::before {
  left: 5px;
  border-right-color: #09090b;
}

.wipe-handle::after {
  right: 5px;
  border-left-color: #09090b;
}

/* Visually hidden, but with the grip's geometry so it stays reachable and announces in place */
.wipe-ui .wipe-range {
  position: absolute;
  top: 50%;
  inline-size: 44px;
  block-size: 44px;
  min-inline-size: 0;
  width: 44px;
  height: 44px;
  margin: 0;
  transform: translate(-50%, -50%);
  opacity: 0;
  pointer-events: none;
  appearance: none;
  background: transparent;
}

.wipe-range:focus-visible + .wipe-handle {
  outline: 3px solid #ffffff;
  outline-offset: 2px;
  box-shadow: 0 0 0 2px #09090b, 0 0 0 7px #09090b;
}

.wipe-range:disabled + .wipe-handle {
  /* Inert: never in front of a Retry button */
  pointer-events: none;
  cursor: not-allowed;
  opacity: 0.5;
}

.wipe-side-label {
  position: absolute;
  top: 0.625rem;
  max-inline-size: calc(var(--_side-width, 50%) - 1rem);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 0.25rem 0.5rem;
  border-radius: 0.375rem;
  background: color-mix(in oklab, var(--_surface) 90%, transparent);
  color: var(--_text);
  border: 1px solid var(--_border);
  font-size: 0.75rem;
  font-weight: 600;
}

.wipe-side-label[hidden] {
  display: none;
}

.wipe-side-label-base {
  left: 0.5rem;
}

.wipe-side-label-compare {
  right: 0.5rem;
}

.diff-stage-legend {
  position: absolute;
  right: 0.625rem;
  top: 0.625rem;
  z-index: 5;
  margin: 0;
  max-inline-size: calc(100% - 1.25rem);
  padding: 0.25rem 0.625rem;
  border-radius: 0.375rem;
  background: color-mix(in oklab, var(--_surface) 90%, transparent);
  color: var(--_text);
  border: 1px solid var(--_border);
  font-size: 0.75rem;
  pointer-events: none;
}

.diff-stage-legend[hidden] {
  display: none;
}

.diff-legend {
  margin: 0;
  font-size: 0.75rem;
  color: var(--_text-muted);
}

/* The readout and its hidden sizers share one grid cell, which is as wide as the longest text */
.toggle-status,
.status-sizers {
  display: inline-grid;
}

.toggle-status > *,
.status-sizers > * {
  grid-area: 1 / 1;
}

.status-sizers {
  visibility: hidden;
}

.flip-group,
.blink-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.flip-group[hidden],
.blink-group[hidden] {
  display: none;
}

.help-note {
  margin: 0.75rem 0 0;
  font-size: 0.8125rem;
  color: var(--_text-muted);
}

.flip-readout,
.inline-note {
  font-size: 0.75rem;
  color: var(--_text-muted);
}

/* ---------- Unscaled Sibling Warp Handle Overlay ---------- */

.warp-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 10;
  /* overflow: clip prevents browser focus-scrolling from desyncing handles from the image */
  overflow: clip;
}

.warp-overlay[hidden] {
  display: none;
}

.warp-quad-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.warp-quad-outer {
  fill: none;
  stroke: #09090b;
  stroke-width: 3;
}

.warp-quad-inner {
  fill: none;
  stroke: #ffffff;
  stroke-width: 1.5;
  stroke-dasharray: 5 4;
}

.warp-handle {
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-inline-size: 32px;
  min-block-size: 32px;
  padding: 0;
  border: 2px solid #09090b;
  border-radius: 50%;
  background: #ffffff;
  color: #09090b;
  font-size: 0.6875rem;
  font-weight: 800;
  cursor: move;
  touch-action: none;
  box-shadow: 0 0 0 2px #ffffff, 0 2px 6px rgb(0 0 0 / 0.45);
}

.warp-handle[aria-pressed="true"] {
  background: var(--_accent);
  color: var(--_accent-text);
  border-color: #ffffff;
  box-shadow: 0 0 0 2px #09090b, 0 2px 8px rgb(0 0 0 / 0.55);
}

.warp-handle:focus-visible {
  outline: 3px solid #ffffff;
  outline-offset: 2px;
  box-shadow: 0 0 0 2px #09090b, 0 0 0 7px #09090b;
}

/* ---------- Transform & Align Inspector ---------- */

.inspector {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  padding: 0.75rem;
  background: var(--_surface);
  border-top: 1px solid var(--_border-subtle);
}

.inspector[hidden] {
  display: none;
}

.inspector-fieldset {
  margin: 0;
  padding: 0.625rem;
  border: 1px solid var(--_border-subtle);
  border-radius: 0.375rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  min-width: 0;
}

.inspector .inline-field {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
}

.inspector .select {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
}

.inspector .num-input {
  width: 3.75rem;
  padding-inline: 0.3rem;
}

.inspector .stepper-row {
  gap: 0.2rem;
}

.inspector .stepper-row .btn-compact {
  padding: 0.2rem 0.35rem;
}

.inspector-fieldset legend {
  padding: 0 0.25rem;
  font-size: 0.75rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--_text-muted);
}

.segmented-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem;
}

/* 9-point Anchor Grid */
.anchor-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.25rem;
  max-width: 11.5rem;
}

.anchor-btn {
  position: relative;
  min-inline-size: 34px;
  min-block-size: 34px;
  padding: 0;
}

.anchor-dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: currentColor;
}

/* Pan Pad (WCAG 2.5.7 single-pointer panning) */
.pan-pad {
  display: grid;
  grid-template-columns: repeat(3, 36px);
  grid-template-rows: repeat(3, 36px);
  gap: 0.25rem;
  width: fit-content;
}

.pan-up { grid-column: 2; grid-row: 1; }
.pan-left { grid-column: 1; grid-row: 2; }
.pan-center { grid-column: 2; grid-row: 2; }
.pan-right { grid-column: 3; grid-row: 2; }
.pan-down { grid-column: 2; grid-row: 3; }

/* Stepper rows (fine offset & active warp corner) */
.stepper-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem;
}

.stepper-axis {
  min-inline-size: 1.5rem;
  font-weight: 700;
  font-size: 0.75rem;
  color: var(--_text-muted);
}

.warp-corner-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.25rem;
}

.warp-corner-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-inline-size: 0;
  white-space: normal;
  text-align: left;
  overflow-wrap: anywhere;
  padding: 0.3rem 0.5rem;
  font-size: 0.75rem;
}

.warp-corner-coords {
  font-size: 0.7rem;
  opacity: 0.85;
}

.inline-warning {
  padding: 0.375rem 0.5rem;
  border-radius: 0.375rem;
  border: 1px solid var(--_danger);
  background: var(--_danger-bg);
  color: var(--_danger);
  font-size: 0.75rem;
  font-weight: 500;
}

.inline-warning[hidden] {
  display: none;
}

/* ---------- Status Bar ---------- */

.status-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.4rem 0.75rem;
  background: var(--_surface-elevated);
  border-top: 1px solid var(--_border-subtle);
  font-size: 0.75rem;
  color: var(--_text-muted);
}

.status-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.status-warning {
  color: var(--_danger);
  font-weight: 600;
}

/* ---------- Native Shortcuts Dialog ---------- */

dialog.shortcuts-dialog {
  box-sizing: border-box;
  max-width: min(calc(100vw - 1rem), 32rem);
  max-height: 90dvh;
  width: calc(100vw - 1rem);
  overflow-x: hidden;
  overflow-y: auto;
  padding: 1rem;
  border: 1px solid var(--_border);
  border-radius: var(--_radius);
  background: var(--_surface);
  color: var(--_text);
  box-shadow: 0 20px 50px rgb(0 0 0 / 0.35);
}

dialog.shortcuts-dialog.is-fallback-modal {
  position: fixed;
  inset: 50% auto auto 50%;
  transform: translate(-50%, -50%);
  z-index: 1000;
  margin: 0;
  box-shadow: 0 0 0 100vmax rgb(0 0 0 / 0.55), 0 20px 50px rgb(0 0 0 / 0.35);
}

dialog.shortcuts-dialog::backdrop {
  background: rgb(0 0 0 / 0.55);
}

.dialog-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  margin-bottom: 0.75rem;
  min-inline-size: 0;
}

.dialog-header h2 {
  margin: 0;
  font-size: 1.05rem;
  flex: 1 1 8rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.shortcuts-table {
  width: 100%;
  border-collapse: collapse;
  margin: 0.75rem 0;
  font-size: 0.8125rem;
  table-layout: fixed;
}

.shortcuts-table th,
.shortcuts-table td {
  text-align: left;
  padding: 0.375rem 0.5rem;
  border-bottom: 1px solid var(--_border-subtle);
  overflow-wrap: anywhere;
  word-break: break-word;
}

.shortcuts-table kbd {
  display: inline-block;
  max-inline-size: 100%;
  padding: 0.1rem 0.375rem;
  border: 1px solid var(--_border);
  border-radius: 0.25rem;
  background: var(--_surface-elevated);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  white-space: normal;
  overflow-wrap: anywhere;
}

@media (max-width: 560px) {
  dialog.shortcuts-dialog {
    padding: 0.75rem;
  }

  .shortcuts-table,
  .shortcuts-table thead,
  .shortcuts-table tbody,
  .shortcuts-table tr,
  .shortcuts-table th,
  .shortcuts-table td {
    display: block;
    width: 100%;
    min-inline-size: 0;
  }

  .shortcuts-table thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .shortcuts-table tr {
    padding: 0.375rem 0;
    border-bottom: 1px solid var(--_border-subtle);
  }

  .shortcuts-table td {
    padding: 0.125rem 0;
    border-bottom: 0;
  }

  .shortcuts-table td:first-child {
    font-weight: 600;
  }
}

/* ---------- Container Queries (Responsive Modular Layout) ---------- */

@container y11n-root (min-width: 440px) {
  .sbs-grid[data-count="2"],
  .sbs-grid[data-count="3"],
  .sbs-grid[data-count="4"],
  .sbs-grid[data-count="5"],
  .sbs-grid[data-count="6"] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container y11n-root (min-width: 760px) {
  .sbs-grid[data-count="3"],
  .sbs-grid[data-count="5"],
  .sbs-grid[data-count="6"] {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container y11n-root (min-width: 520px) and (max-width: 859px) {
  .inspector {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

@container y11n-root (min-width: 860px) {
  .workspace {
    flex-direction: row;
    align-items: stretch;
  }

  .inspector {
    width: 304px;
    flex-shrink: 0;
    border-top: 0;
    border-left: 1px solid var(--_border-subtle);
    max-height: 760px;
    overflow-y: auto;
  }
}

@container y11n-root (max-width: 519px) {
  .mode-group {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(5.25rem, 1fr));
    width: 100%;
  }

  .mode-btn {
    flex-direction: column;
    gap: 0.125rem;
    padding: 0.25rem 0.25rem;
    min-inline-size: 0;
    white-space: normal;
    text-align: center;
    font-size: 0.75rem;
  }

  .inspector-fieldset {
    min-inline-size: 0;
  }

  .inline-field {
    flex-wrap: wrap;
    max-inline-size: 100%;
  }
}

/* ---------- Coarse Pointer Target Sizing (WCAG 2.5.8) ---------- */

@media (pointer: coarse) {
  .btn,
  .select,
  .num-input,
  .check-label,
  .warp-handle {
    min-block-size: 44px;
    min-inline-size: 44px;
  }

  input[type="range"] {
    block-size: 44px;
    --slider-thumb-size: 1.5rem;
  }

  .pan-pad {
    grid-template-columns: repeat(3, 44px);
    grid-template-rows: repeat(3, 44px);
  }
}

/* ---------- Reduced Motion ---------- */

@media (prefers-reduced-motion: no-preference) {
  .btn:not([aria-pressed="true"]):not([aria-expanded="true"]) {
    transition: border-color 120ms ease;
  }
}

/* ---------- Forced Colors Mode (Windows High Contrast) ---------- */

@media (forced-colors: active) {
  :host,
  :host([theme="light"]),
  :host([theme="dark"]) {
${FORCED_COLOR_TOKENS}  }

  .root,
  .inspector-fieldset,
  .btn,
  .select,
  .num-input,
  .stage-badge,
  .sbs-pane,
  dialog.shortcuts-dialog {
    border: 1px solid ButtonBorder;
  }

  .btn[aria-pressed="true"],
  .btn[aria-expanded="true"],
  .btn.is-active {
    forced-color-adjust: none;
    background: Highlight;
    color: HighlightText;
    border-color: Highlight;
  }

  .anchor-dot {
    forced-color-adjust: none;
    background: currentColor;
    border: 1px solid currentColor;
  }

  /* Separate WebKit and Firefox pseudo-element blocks (never comma-combined) */
  input[type="range"]::-webkit-slider-runnable-track {
    forced-color-adjust: none;
    background: Canvas;
    border: 1px solid ButtonBorder;
  }

  input[type="range"]::-webkit-slider-thumb {
    forced-color-adjust: none;
    background: Highlight;
    border: 2px solid CanvasText;
    box-shadow: none;
  }

  input[type="range"]::-moz-range-track {
    forced-color-adjust: none;
    background: Canvas;
    border: 1px solid ButtonBorder;
  }

  input[type="range"]::-moz-range-progress {
    forced-color-adjust: none;
    background: Highlight;
  }

  input[type="range"]::-moz-range-thumb {
    forced-color-adjust: none;
    background: Highlight;
    border: 2px solid CanvasText;
    box-shadow: none;
  }

  .warp-quad-outer {
    stroke: Canvas;
  }

  .warp-quad-inner {
    stroke: Highlight;
  }

  .warp-handle {
    forced-color-adjust: none;
    background: Canvas;
    color: CanvasText;
    border: 2px solid Highlight;
    box-shadow: none;
  }

  .warp-handle[aria-pressed="true"] {
    background: Highlight;
    color: HighlightText;
  }

  .stage-viewport:focus-visible::after {
    forced-color-adjust: none;
    border: 3px solid Highlight;
    outline: 2px solid Canvas;
    outline-offset: -5px;
    box-shadow: inset 0 0 0 3px Canvas;
  }

  .warp-handle:focus-visible,
  :where(button, input, select, summary):focus-visible {
    outline: 2px solid Highlight;
    outline-offset: 2px;
    box-shadow: none;
  }

  .crosshair-x {
    forced-color-adjust: none;
    border-top: 2px dashed Highlight;
    border-bottom: 2px solid Canvas;
  }

  .crosshair-y {
    forced-color-adjust: none;
    border-left: 2px dashed Highlight;
    border-right: 2px solid Canvas;
  }

  .wipe-divider {
    forced-color-adjust: none;
    background: Highlight;
    border-left: 1px solid Canvas;
    border-right: 1px solid Canvas;
  }

  .wipe-handle {
    forced-color-adjust: none;
    background: Canvas;
    border: 2px solid Highlight;
    box-shadow: none;
  }

  .wipe-handle::before {
    border-right-color: CanvasText;
  }

  .wipe-handle::after {
    border-left-color: CanvasText;
  }

  .wipe-range:focus-visible + .wipe-handle {
    outline: 2px solid Highlight;
    outline-offset: 2px;
    box-shadow: none;
  }

  .wipe-side-label,
  .diff-stage-legend {
    border: 1px solid ButtonBorder;
  }
}

/* ---------- layout="fill" (every rule gated) ---------- */

:host([layout="fill"]) {
  min-block-size: 0;
  min-inline-size: 0;
  --_stage-min-height: var(--y11n-stage-min-height, 120px);
}

/* Scrolls (not clips) when the host is shorter than its content */
:host([layout="fill"]) .root {
  block-size: 100%;
  min-block-size: 0;
  overflow: auto;
}

/*
 * Absolutely positioned descendants (visually hidden label text) are contained by the scroller
 * they sit in: with the initial containing block they escaped .root's and the in-place inspector's
 * scrolling and made the page itself overflow (a stacked inspector's hidden labels below the fold)
 */
:host([layout="fill"]) .root,
:host([layout="fill"]) .inspector {
  position: relative;
}

:host([layout="fill"]) .root:focus-visible {
  outline-offset: -2px;
}

:host([layout="fill"]) .toolbar,
:host([layout="fill"]) .mode-bar,
:host([layout="fill"]) .status-bar {
  flex: none;
}

:host([layout="fill"]) .workspace {
  flex: 1 0 auto;
  min-block-size: var(--_stage-min-height);
}

:host([layout="fill"]) .stage-viewport {
  min-height: 0;
}

:host([layout="fill"]) .sbs-grid,
:host([layout="fill"]) .sbs-pane-viewport {
  min-height: 0;
}

:host([layout="fill"]) .sbs-pane {
  min-height: 0;
  container: y11n-pane / inline-size;
}

/* One-line pane header: same height at any width */
:host([layout="fill"]) .sbs-pane-header {
  flex-wrap: nowrap;
  padding-block: 2px;
}

:host([layout="fill"]) .sbs-pane-title {
  flex: 1 1 0;
  min-inline-size: 0;
}

:host([layout="fill"]) .sbs-pane-meta {
  flex-wrap: nowrap;
  flex-shrink: 0;
}

:host([layout="fill"]) .sbs-pane-meta > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@container y11n-pane (max-width: 219.98px) {
  :host([layout="fill"]) .sbs-pane-meta > span {
    display: none;
  }
}

:host([layout="fill"]) .empty-state {
  display: grid;
  grid-template-columns: minmax(0, auto) auto;
  align-content: center;
  justify-content: center;
  justify-items: start;
  gap: 0.25rem 0.75rem;
  padding: 0.75rem;
  min-height: 0;
  block-size: 100%;
  text-align: start;
}

:host([layout="fill"]) .empty-state > * {
  grid-column: 1;
}

:host([layout="fill"]) .empty-state > :is(.single-preview, .single-preview-still) {
  grid-column: 2;
  grid-row: 1 / span 2;
  align-self: center;
  max-block-size: 5rem;
  max-inline-size: 10rem;
}

:host([layout="fill"]) .inspector {
  flex: none;
  max-block-size: var(--y11n-inspector-max-block-size, 16rem);
  overflow-y: auto;
}

@container y11n-root (min-width: 860px) {
  :host([layout="fill"]) .inspector {
    contain: size;
    align-self: stretch;
    overflow-y: auto;
    max-block-size: none;
  }
}

/* ---------- inspector-placement (explicit values only; auto keeps the rules above) ---------- */

@container y11n-root (min-width: 520px) {
  :host([inspector-placement="end"]) .workspace,
  :host([inspector-placement="start"]) .workspace {
    flex-direction: row;
    align-items: stretch;
  }

  :host([inspector-placement="end"]) .inspector,
  :host([inspector-placement="start"]) .inspector {
    display: flex;
    width: var(--y11n-inspector-width, 304px);
    flex-shrink: 0;
    border-top: 0;
    border-left: 0;
    max-height: 760px;
    overflow-y: auto;
  }

  :host([inspector-placement="end"]) .inspector {
    border-inline-start: 1px solid var(--_border-subtle);
  }

  :host([inspector-placement="start"]) .inspector {
    border-inline-end: 1px solid var(--_border-subtle);
  }

  :host([layout="fill"][inspector-placement="end"]) .inspector,
  :host([layout="fill"][inspector-placement="start"]) .inspector {
    flex: none;
    contain: size;
    align-self: stretch;
    max-height: none;
    max-block-size: none;
  }
}

@container y11n-root (min-width: 860px) {
  :host([inspector-placement="bottom"]) .workspace {
    flex-direction: column;
    align-items: stretch;
  }

  :host([inspector-placement="bottom"]) .inspector {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    width: auto;
    flex-shrink: 1;
    border-left: 0;
    border-top: 1px solid var(--_border-subtle);
    max-height: none;
    overflow-y: visible;
  }

  :host([layout="fill"][inspector-placement="bottom"]) .inspector {
    flex: none;
    contain: none;
    align-self: auto;
    max-block-size: var(--y11n-inspector-max-block-size, 16rem);
    overflow-y: auto;
  }
}

/* ---------- <y11n-compare-panel>: a region hosted outside the comparison ---------- */

:host([y11n-panel]) {
  display: block;
  inline-size: 100%;
  min-inline-size: 0;
  contain-intrinsic-inline-size: auto var(--y11n-panel-fallback-inline-size, 0px);
}

:host([y11n-panel]:not([y11n-state~="attached"])),
:host([y11n-panel][y11n-state~="empty"]) {
  display: none;
}

:host([y11n-panel]) .root.panel {
  display: block;
  overflow: visible;
}

:host([y11n-panel]) .root.panel > .mode-group,
:host([y11n-panel]) .root.panel > .toolbar-section {
  padding: 0.5rem 0.75rem;
  background: var(--_surface-elevated);
}

:host([y11n-panel]) .root.panel > .mode-bar {
  border-bottom: 0;
}

:host([y11n-panel]) .root.panel > .status-bar {
  border-top: 0;
}

:host([y11n-panel]) .root.panel > .toolbar {
  border-bottom: 0;
}

/*
 * A region in a panel contains its own absolutely positioned descendants (visually hidden label
 * text): Chromium's moveBefore() crashed the renderer moving a subtree whose absolute descendants
 * had their containing block outside it (a panel before its comparison, region returning home).
 */
:host([y11n-panel]) .root.panel > * {
  position: relative;
}

:host([y11n-panel]) .inspector-summary {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 0.8125rem;
  color: var(--_text-muted);
}

:host([y11n-panel]) .inspector {
  width: auto;
  max-height: none;
  max-block-size: none;
  border-left: 0;
  border-top: 0;
  border-inline-start: 0;
}

:host([y11n-panel][y11n-state~="theme-light"]) {
${LIGHT_TOKENS}}

:host([y11n-panel][y11n-state~="theme-dark"]) {
${DARK_TOKENS}}

@media (forced-colors: active) {
  :host([y11n-panel]),
  :host([y11n-panel][y11n-state~="theme-light"]),
  :host([y11n-panel][y11n-state~="theme-dark"]) {
${FORCED_COLOR_TOKENS}  }
}
`;

const sheetCache = new WeakMap<Document, CSSStyleSheet>();
const ownedSheets = new WeakSet<CSSStyleSheet>();

/**
 * Attaches the shared constructed CSSStyleSheet (scoped to the shadow root's current
 * ownerDocument so cross-document / iframe adoption preserves styles) without clobbering
 * consumer-adopted stylesheets. When constructable stylesheets are unavailable, supports
 * CSP-compliant `style-href` external stylesheets or a `nonce`-attributed `<style>` fallback.
 */
export function attachComponentStyles(shadowRoot: ShadowRoot, host?: Element): void {
  const doc = shadowRoot.ownerDocument;
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : undefined);
  const SheetCtor = win?.CSSStyleSheet ?? (typeof CSSStyleSheet !== 'undefined' ? CSSStyleSheet : undefined);

  if (
    SheetCtor &&
    'replaceSync' in SheetCtor.prototype &&
    'adoptedStyleSheets' in shadowRoot
  ) {
    try {
      let sheet = sheetCache.get(doc);
      if (!sheet) {
        sheet = new SheetCtor();
        sheet.replaceSync(COMPONENT_CSS);
        sheetCache.set(doc, sheet);
        ownedSheets.add(sheet);
      }
      const existing = [...shadowRoot.adoptedStyleSheets];
      // Clean up any obsolete fallback <style>/<link> nodes when constructed stylesheet is active
      shadowRoot.querySelector('style[data-y11n-styles]')?.remove();
      shadowRoot.querySelector('link[data-y11n-styles]')?.remove();
      if (existing.includes(sheet)) {
        return;
      }
      const oldIdx = existing.findIndex((s) => ownedSheets.has(s));
      if (oldIdx >= 0) {
        existing[oldIdx] = sheet;
        shadowRoot.adoptedStyleSheets = existing;
      } else {
        shadowRoot.adoptedStyleSheets = [sheet, ...existing];
      }
      return;
    } catch {
      // Fall through to CSP-aware fallback
    }
  }

  const targetHost = host ?? shadowRoot.host;
  const styleHref = targetHost?.getAttribute('style-href')?.trim() ?? '';
  if (styleHref) {
    shadowRoot.querySelector('style[data-y11n-styles]')?.remove();
    let link = shadowRoot.querySelector<HTMLLinkElement>('link[data-y11n-styles]');
    if (!link) {
      link = doc.createElement('link');
      link.rel = 'stylesheet';
      link.setAttribute('data-y11n-styles', '');
      shadowRoot.prepend(link);
    }
    if (link.getAttribute('href') !== styleHref) {
      link.setAttribute('href', styleHref);
    }
    return;
  }

  // Remove any stale external stylesheet link when style-href is removed
  shadowRoot.querySelector('link[data-y11n-styles]')?.remove();

  const nonce =
    (targetHost as (Element & { nonce?: string }) | null)?.nonce ||
    targetHost?.getAttribute('nonce') ||
    targetHost?.getAttribute('style-nonce') ||
    '';

  const existingStyle = shadowRoot.querySelector<HTMLStyleElement>('style[data-y11n-styles]');
  if (existingStyle) {
    const existingNonce = existingStyle.dataset['y11nNonce'] ?? '';
    if (existingNonce === nonce) {
      return;
    }
    // Replace any previously CSP-blocked <style> with a fresh element carrying the nonce BEFORE insertion
    existingStyle.remove();
  }

  const style = doc.createElement('style');
  style.setAttribute('data-y11n-styles', '');
  if (nonce) {
    style.dataset['y11nNonce'] = nonce;
    style.nonce = nonce;
    style.setAttribute('nonce', nonce);
  }
  style.textContent = COMPONENT_CSS;
  shadowRoot.prepend(style);
}
