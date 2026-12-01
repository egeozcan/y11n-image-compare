const ICON_SBS = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="3" width="7" height="14" rx="1.5"/><rect x="11" y="3" width="7" height="14" rx="1.5"/></svg>`;
const ICON_TOGGLE = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="4" width="10" height="12" rx="1.5"/><path d="M12.5 7h3.5a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 16 16h-3.5"/><path d="M7.5 10l2-2m-2 2l2 2"/></svg>`;
const ICON_FADE = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="8" cy="10" r="5"/><circle cx="12" cy="10" r="5" stroke-dasharray="2.5 2"/></svg>`;
const ICON_ONION = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M10 3L17 7l-7 4-7-4 7-4z"/><path d="M3 10.5l7 4 7-4"/><path d="M3 14l7 4 7-4"/></svg>`;
const ICON_DIFF = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="7"/><path d="M10 3v14"/><path d="M10 6h5M10 10h6M10 14h5"/></svg>`;
const ICON_SLIDERS = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 5h14M3 10h14M3 15h14"/><circle cx="7" cy="5" r="2" fill="currentColor"/><circle cx="13" cy="10" r="2" fill="currentColor"/><circle cx="9" cy="15" r="2" fill="currentColor"/></svg>`;
const ICON_HELP = `<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="7.5"/><path d="M8 7.8a2.2 2.2 0 1 1 3.2 2c-.7.4-1.2.9-1.2 1.7"/><circle cx="10" cy="14.2" r="0.8" fill="currentColor" stroke="none"/></svg>`;

const ANCHOR_ITEMS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'top-left', label: 'Align top left' },
  { value: 'top-center', label: 'Align top center' },
  { value: 'top-right', label: 'Align top right' },
  { value: 'center-left', label: 'Align center left' },
  { value: 'center', label: 'Align center' },
  { value: 'center-right', label: 'Align center right' },
  { value: 'bottom-left', label: 'Align bottom left' },
  { value: 'bottom-center', label: 'Align bottom center' },
  { value: 'bottom-right', label: 'Align bottom right' },
];

function renderAnchorButtons(): string {
  return ANCHOR_ITEMS.map(
    (item) =>
      `<button type="button" class="btn anchor-btn" data-anchor="${item.value}" aria-label="${item.label}" aria-pressed="false" title="${item.label}"><span class="anchor-dot" aria-hidden="true"></span></button>`,
  ).join('');
}

let cachedTemplate: HTMLTemplateElement | null = null;

export function getComponentTemplate(): HTMLTemplateElement {
  if (cachedTemplate) return cachedTemplate;

  const tpl = document.createElement('template');
  tpl.innerHTML = /* html */ `
    <div class="slot-sink" hidden aria-hidden="true">
      <slot></slot>
    </div>

    <div class="root" role="region" aria-label="Image comparison">
      <!-- Primary Toolbar -->
      <div class="toolbar" part="toolbar" role="group" aria-label="Comparison controls">
        <div class="mode-group" role="group" aria-label="Comparison mode">
          <button type="button" class="btn mode-btn" data-mode="side-by-side" aria-pressed="true">
            ${ICON_SBS}<span>Side-by-Side</span>
          </button>
          <button type="button" class="btn mode-btn" data-mode="toggle" aria-pressed="false">
            ${ICON_TOGGLE}<span>Toggle</span>
          </button>
          <button type="button" class="btn mode-btn" data-mode="fade" aria-pressed="false">
            ${ICON_FADE}<span>Fade</span>
          </button>
          <button type="button" class="btn mode-btn" data-mode="onion-skin" aria-pressed="false">
            ${ICON_ONION}<span>Onion</span>
          </button>
          <button type="button" class="btn mode-btn" data-mode="difference" aria-pressed="false">
            ${ICON_DIFF}<span>Diff</span>
          </button>
        </div>

        <div class="toolbar-section" role="group" aria-label="Zoom and view controls">
          <button type="button" class="btn btn-icon" data-action="zoom-out" aria-label="Zoom out" title="Zoom out (-)">−</button>
          <button type="button" class="btn btn-compact zoom-readout tabular" data-action="zoom-toggle" aria-label="Toggle Fit and 100% zoom" title="Toggle Fit / 100%">Fit</button>
          <button type="button" class="btn btn-icon" data-action="zoom-in" aria-label="Zoom in" title="Zoom in (+)">+</button>
          <button type="button" class="btn btn-compact" data-action="reset-view" title="Reset zoom and pan (0)">Reset</button>

          <button type="button" class="btn btn-compact" data-action="toggle-labels" aria-pressed="true" title="Toggle image labels">Labels</button>
          <button type="button" class="btn btn-compact" data-action="toggle-inspector" aria-expanded="false" aria-controls="y11n-inspector">
            ${ICON_SLIDERS}<span>Transform &amp; Align</span>
            <span class="indicator-dot" data-ref="transform-dot" hidden aria-hidden="true"></span>
          </button>
          <button type="button" class="btn btn-icon" data-action="open-help" aria-label="Keyboard shortcuts and help" title="Keyboard shortcuts (?)">
            ${ICON_HELP}
          </button>
        </div>
      </div>

      <!-- Contextual Mode Bar -->
      <div class="mode-bar" part="controls" role="group" aria-label="Mode options" data-ref="mode-bar">
        <div class="mode-bar-section" data-ref="selection-area">
          <!-- Image selector chips (Side-by-Side / Toggle) -->
          <div class="image-chips" role="group" aria-label="Images" data-ref="image-chips"></div>

          <!-- Pairwise A/B Pickers (Fade / Onion / Diff when N >= 2) -->
          <div class="pair-pickers" data-ref="pair-pickers" hidden>
            <span class="inline-field">
              <label for="y11n-select-base">Base (A)</label>
              <select id="y11n-select-base" class="select" data-ref="select-base"></select>
            </span>
            <button type="button" class="btn btn-compact" data-action="swap-pair" data-ref="swap-pair-btn" aria-label="Swap Base A and Compare B" title="Swap A and B">⇄</button>
            <span class="inline-field" data-ref="compare-picker-field">
              <label for="y11n-select-compare">Compare (B)</label>
              <select id="y11n-select-compare" class="select" data-ref="select-compare"></select>
            </span>
          </div>
        </div>

        <div class="mode-bar-section" data-ref="mode-specific-controls">
          <!-- Side-by-Side Controls -->
          <div class="mode-bar-section" data-panel="side-by-side">
            <button type="button" class="btn btn-compact" data-action="toggle-crosshair" aria-pressed="true">Sync Crosshair</button>
            <button type="button" class="btn btn-compact" data-action="toggle-keyboard-crosshair" data-ref="keyboard-crosshair-btn" aria-pressed="false">Crosshair Cursor</button>
            <button type="button" class="btn btn-compact" data-action="toggle-crisp" aria-pressed="false">Crisp Pixels</button>
            <button type="button" class="btn btn-compact" data-action="toggle-wheel-zoom" aria-pressed="false" title="Allow plain scroll wheel to zoom instead of scrolling the page">Wheel Zoom</button>
          </div>

          <!-- Toggle Controls -->
          <div class="mode-bar-section" data-panel="toggle" hidden>
            <button type="button" class="btn btn-compact" data-action="prev-image">Prev</button>
            <button type="button" class="btn btn-compact" data-action="next-image">Next</button>
            <button type="button" class="btn btn-compact" data-action="toggle-scope" aria-pressed="false" data-ref="toggle-scope-btn" hidden>Pair A↔B Only</button>
            <span class="tabular" data-ref="toggle-status">Click image to switch</span>
          </div>

          <!-- Fade Controls -->
          <div class="mode-bar-section" data-panel="fade" hidden>
            <div class="slider-group">
              <label class="slider-label" for="y11n-fade-slider">Fade</label>
              <input id="y11n-fade-slider" type="range" min="0" max="100" step="1" value="50" data-ref="fade-slider" />
              <span class="slider-value tabular" data-ref="fade-value">50%</span>
            </div>
            <button type="button" class="btn btn-compact" data-action="toggle-fade-scope" aria-pressed="false" data-ref="fade-scope-btn" hidden>All Sequence</button>
          </div>

          <!-- Onion Skin Controls -->
          <div class="mode-bar-section" data-panel="onion-skin" hidden>
            <div class="slider-group">
              <label class="slider-label" for="y11n-onion-slider">Opacity</label>
              <input id="y11n-onion-slider" type="range" min="0" max="100" step="1" value="50" data-ref="onion-slider" />
              <span class="slider-value tabular" data-ref="onion-value">50%</span>
            </div>
            <button type="button" class="btn btn-compact" data-action="toggle-onion-scope" aria-pressed="false" data-ref="onion-scope-btn" hidden>All Layers</button>
            <button type="button" class="btn btn-compact" data-action="toggle-onion-tint" aria-pressed="false" data-ref="onion-tint-btn">Color Tint</button>
            <span class="tint-legend" data-ref="tint-legend" hidden>
              <span class="tint-badge">A: Warm</span>
              <span class="tint-badge" data-ref="tint-compare-badge">B: Cool</span>
            </span>
            <div class="onion-layers" role="group" aria-label="Visible onion skin layers" data-ref="onion-layers" hidden></div>
          </div>

          <!-- Difference Controls -->
          <div class="mode-bar-section" data-panel="difference" hidden>
            <div class="slider-group">
              <label class="slider-label" for="y11n-diff-slider">Gain</label>
              <input id="y11n-diff-slider" type="range" min="1" max="10" step="1" value="1" data-ref="diff-slider" />
              <span class="slider-value tabular" data-ref="diff-value">1×</span>
            </div>
            <button type="button" class="btn btn-compact" data-action="toggle-diff-invert" aria-pressed="false" data-ref="diff-invert-btn">Invert</button>
            <span class="diff-badge tabular" data-ref="diff-metrics" hidden></span>
            <details class="diff-details" data-ref="diff-summary-details" hidden>
              <summary>Diff Breakdown</summary>
              <div class="diff-breakdown-panel">
                <p style="margin: 0;" data-ref="diff-spatial-text"></p>
                <table class="diff-breakdown-table" data-ref="diff-regions-table" hidden>
                  <caption class="visually-hidden">Spatial pixel difference breakdown by region</caption>
                  <thead>
                    <tr>
                      <th scope="col">Region</th>
                      <th scope="col">Changed</th>
                    </tr>
                  </thead>
                  <tbody data-ref="diff-regions-body"></tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      </div>

      <!-- Main Workspace (Stage + Dockable Transform & Align Inspector) -->
      <div class="workspace">
        <div class="stage-shell" part="stage">
          <p id="y11n-stage-instructions" class="visually-hidden">
            Interactive comparison viewport. When focused, use arrow keys to pan (or press C in Side-by-Side mode to enter keyboard crosshair cursor mode, move with arrows, and Escape to exit), plus and minus to zoom, 0 to reset view, 1 through 6 to select images, and Space or Enter in Toggle mode to switch images. Single-pointer pan and alignment buttons are available in Transform and Align.
          </p>

          <!-- Focusable Interactive Viewport -->
          <div
            class="stage-viewport"
            role="group"
            aria-roledescription="interactive image viewport"
            aria-label="Comparison viewport"
            aria-describedby="y11n-stage-instructions"
            tabindex="0"
            data-ref="stage-viewport"
          >
            <div class="empty-state" data-ref="empty-state" hidden></div>
            <div class="sbs-grid" data-ref="sbs-grid" hidden></div>
            <div class="overlay-canvas" data-ref="overlay-canvas" hidden></div>
            <div class="stage-badge tabular" part="image-label" data-ref="stage-badge" hidden></div>
          </div>

          <!-- Sibling Unscaled Warp Handle Overlay (prevents nested-interactive & zoom scaling issues) -->
          <div class="warp-overlay" part="warp-overlay" role="group" aria-label="Warp corner handles" data-ref="warp-overlay" hidden>
            <svg class="warp-quad-svg" aria-hidden="true" data-ref="warp-quad-svg">
              <polygon class="warp-quad-outer" data-ref="warp-poly-outer" points=""></polygon>
              <polygon class="warp-quad-inner" data-ref="warp-poly-inner" points=""></polygon>
            </svg>
            <button type="button" class="warp-handle" data-corner="tl" aria-pressed="true" aria-label="TL — Top-left warp handle">TL</button>
            <button type="button" class="warp-handle" data-corner="tr" aria-pressed="false" aria-label="TR — Top-right warp handle">TR</button>
            <button type="button" class="warp-handle" data-corner="br" aria-pressed="false" aria-label="BR — Bottom-right warp handle">BR</button>
            <button type="button" class="warp-handle" data-corner="bl" aria-pressed="false" aria-label="BL — Bottom-left warp handle">BL</button>
          </div>
        </div>

        <!-- Transform & Align Inspector -->
        <div id="y11n-inspector" class="inspector" part="inspector" role="region" aria-label="Transform and alignment settings" hidden>
          <!-- Fit / Stretch / Warp -->
          <fieldset class="inspector-fieldset">
            <legend>Fit &amp; Stretch / Warp</legend>
            <div class="segmented-wrap" role="group" aria-label="Fit mode">
              <button type="button" class="btn btn-compact" data-fit="none" aria-pressed="false">Actual</button>
              <button type="button" class="btn btn-compact" data-fit="contain" aria-pressed="true">Contain</button>
              <button type="button" class="btn btn-compact" data-fit="cover" aria-pressed="false">Cover</button>
              <button type="button" class="btn btn-compact" data-fit="stretch" aria-pressed="false">Stretch</button>
              <button type="button" class="btn btn-compact" data-fit="warp" aria-pressed="false">4-Corner Warp</button>
            </div>
            <div class="inline-field">
              <label for="y11n-fit-ref">Reference size</label>
              <select id="y11n-fit-ref" class="select" data-ref="fit-ref-select">
                <option value="base">Base Image (A)</option>
                <option value="largest">Largest Bounds</option>
                <option value="smallest">Smallest Bounds</option>
              </select>
            </div>
          </fieldset>

          <!-- 9-Point Anchor Alignment -->
          <fieldset class="inspector-fieldset">
            <legend>Anchor Alignment</legend>
            <div class="anchor-grid" role="group" aria-label="9-point anchor alignment">
              ${renderAnchorButtons()}
            </div>
          </fieldset>

          <!-- Pan Pad (WCAG 2.5.7 single-pointer panning) -->
          <fieldset class="inspector-fieldset">
            <legend>Viewport Pan</legend>
            <div class="pan-pad" role="group" aria-label="Single-pointer pan controls">
              <button type="button" class="btn btn-icon pan-up" data-pan="up" aria-label="Pan up" title="Pan up">↑</button>
              <button type="button" class="btn btn-icon pan-left" data-pan="left" aria-label="Pan left" title="Pan left">←</button>
              <button type="button" class="btn btn-icon pan-center" data-pan="center" aria-label="Center view" title="Center pan">•</button>
              <button type="button" class="btn btn-icon pan-right" data-pan="right" aria-label="Pan right" title="Pan right">→</button>
              <button type="button" class="btn btn-icon pan-down" data-pan="down" aria-label="Pan down" title="Pan down">↓</button>
            </div>
            <div class="segmented-wrap">
              <button type="button" class="btn btn-compact" data-action="toggle-crisp-ins" aria-pressed="false">Crisp Pixels</button>
              <button type="button" class="btn btn-compact" data-action="toggle-wheel-zoom-ins" aria-pressed="false">Wheel Zoom</button>
            </div>
          </fieldset>

          <!-- Per-Image Fine Offset -->
          <fieldset class="inspector-fieldset">
            <legend>Fine Alignment Offset</legend>
            <div class="inline-field">
              <label for="y11n-offset-target">Target <span class="visually-hidden">image for offset</span></label>
              <select id="y11n-offset-target" class="select" data-ref="offset-target-select"></select>
            </div>
            <div class="stepper-row">
              <label class="stepper-axis" for="y11n-offset-x">X <span class="visually-hidden">offset in pixels (-4000 to 4000)</span></label>
              <button type="button" class="btn btn-compact" data-offset-step="x:-10" aria-label="-10 X offset pixels">-10</button>
              <button type="button" class="btn btn-compact" data-offset-step="x:-1" aria-label="-1 X offset pixel">-1</button>
              <input id="y11n-offset-x" type="number" min="-4000" max="4000" step="1" class="num-input" data-ref="offset-x-input" value="0" />
              <button type="button" class="btn btn-compact" data-offset-step="x:1" aria-label="+1 X offset pixel">+1</button>
              <button type="button" class="btn btn-compact" data-offset-step="x:10" aria-label="+10 X offset pixels">+10</button>
            </div>
            <div class="stepper-row">
              <label class="stepper-axis" for="y11n-offset-y">Y <span class="visually-hidden">offset in pixels (-4000 to 4000)</span></label>
              <button type="button" class="btn btn-compact" data-offset-step="y:-10" aria-label="-10 Y offset pixels">-10</button>
              <button type="button" class="btn btn-compact" data-offset-step="y:-1" aria-label="-1 Y offset pixel">-1</button>
              <input id="y11n-offset-y" type="number" min="-4000" max="4000" step="1" class="num-input" data-ref="offset-y-input" value="0" />
              <button type="button" class="btn btn-compact" data-offset-step="y:1" aria-label="+1 Y offset pixel">+1</button>
              <button type="button" class="btn btn-compact" data-offset-step="y:10" aria-label="+10 Y offset pixels">+10</button>
            </div>
            <p id="y11n-offset-error" class="inline-warning" data-ref="offset-error" hidden></p>
            <button type="button" class="btn btn-compact" data-action="reset-offsets">Reset Offsets</button>
          </fieldset>

          <!-- 4-Corner Warp Controls -->
          <fieldset class="inspector-fieldset" data-ref="warp-fieldset" hidden>
            <legend>4-Corner Warp</legend>
            <div class="inline-field">
              <label for="y11n-warp-target">Target <span class="visually-hidden">image for warp</span></label>
              <select id="y11n-warp-target" class="select" data-ref="warp-target-select"></select>
            </div>
            <div class="warp-corner-grid" role="group" aria-label="Select warp corner">
              <button type="button" class="btn warp-corner-btn" data-select-corner="tl" aria-pressed="true">
                <span>Top-Left (TL)</span>
                <span class="warp-corner-coords tabular" data-ref="warp-readout-tl">0, 0</span>
              </button>
              <button type="button" class="btn warp-corner-btn" data-select-corner="tr" aria-pressed="false">
                <span>Top-Right (TR)</span>
                <span class="warp-corner-coords tabular" data-ref="warp-readout-tr">0, 0</span>
              </button>
              <button type="button" class="btn warp-corner-btn" data-select-corner="bl" aria-pressed="false">
                <span>Bottom-Left (BL)</span>
                <span class="warp-corner-coords tabular" data-ref="warp-readout-bl">0, 0</span>
              </button>
              <button type="button" class="btn warp-corner-btn" data-select-corner="br" aria-pressed="false">
                <span>Bottom-Right (BR)</span>
                <span class="warp-corner-coords tabular" data-ref="warp-readout-br">0, 0</span>
              </button>
            </div>
            <div class="stepper-row">
              <label class="stepper-axis" for="y11n-warp-x">X <span class="visually-hidden">warp corner coordinate</span></label>
              <button type="button" class="btn btn-compact" data-warp-step="x:-10" aria-label="-10 selected warp corner X">-10</button>
              <button type="button" class="btn btn-compact" data-warp-step="x:-1" aria-label="-1 selected warp corner X">-1</button>
              <input id="y11n-warp-x" type="number" step="1" class="num-input" data-ref="warp-x-input" value="0" />
              <button type="button" class="btn btn-compact" data-warp-step="x:1" aria-label="+1 selected warp corner X">+1</button>
              <button type="button" class="btn btn-compact" data-warp-step="x:10" aria-label="+10 selected warp corner X">+10</button>
            </div>
            <div class="stepper-row">
              <label class="stepper-axis" for="y11n-warp-y">Y <span class="visually-hidden">warp corner coordinate</span></label>
              <button type="button" class="btn btn-compact" data-warp-step="y:-10" aria-label="-10 selected warp corner Y">-10</button>
              <button type="button" class="btn btn-compact" data-warp-step="y:-1" aria-label="-1 selected warp corner Y">-1</button>
              <input id="y11n-warp-y" type="number" step="1" class="num-input" data-ref="warp-y-input" value="0" />
              <button type="button" class="btn btn-compact" data-warp-step="y:1" aria-label="+1 selected warp corner Y">+1</button>
              <button type="button" class="btn btn-compact" data-warp-step="y:10" aria-label="+10 selected warp corner Y">+10</button>
            </div>
            <p id="y11n-warp-error" class="inline-warning" data-ref="warp-error" hidden></p>
            <div class="segmented-wrap">
              <button type="button" class="btn btn-compact" data-action="undo-warp" data-ref="undo-warp-btn" disabled>Undo</button>
              <button type="button" class="btn btn-compact" data-action="reset-selected-warp">Reset Target Warp</button>
              <button type="button" class="btn btn-compact" data-action="reset-all-warps">Reset All</button>
            </div>
          </fieldset>
        </div>
      </div>

      <!-- Status Bar -->
      <div class="status-bar" part="status-bar">
        <div class="status-group">
          <span class="tabular" data-ref="status-summary">Side-by-Side · Fit</span>
          <span class="status-warning" data-ref="status-warning" hidden></span>
        </div>
        <div class="status-group">
          <span class="tabular" data-ref="status-dimensions"></span>
          <button type="button" class="btn btn-compact" data-action="quick-stretch" data-ref="quick-stretch-btn" hidden>Stretch to match</button>
        </div>
      </div>

      <!-- Persistent Polite Live Regions (separated so unrelated results never overwrite each other) -->
      <div class="visually-hidden" aria-live="polite" aria-atomic="true" data-ref="live-announcer"></div>
      <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-ref="diff-status-live"></div>
      <div class="visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-ref="dataset-status-live"></div>

      <!-- Native Keyboard Shortcuts Dialog -->
      <dialog class="shortcuts-dialog" aria-labelledby="y11n-shortcuts-title" data-ref="shortcuts-dialog">
        <div class="dialog-header">
          <h2 id="y11n-shortcuts-title">Keyboard Shortcuts &amp; Accessibility</h2>
          <button type="button" class="btn btn-compact" data-action="close-help">Close</button>
        </div>
        <label class="check-label">
          <input type="checkbox" checked data-ref="shortcuts-enabled-checkbox" />
          <span>Enable single-character shortcuts when viewport is focused</span>
        </label>
        <table class="shortcuts-table">
          <caption class="visually-hidden">Viewport keyboard shortcuts</caption>
          <thead>
            <tr>
              <th scope="col">Key</th>
              <th scope="col">Action (when viewport focused)</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd></td><td>Pan viewport (hold <kbd>Shift</kbd> for faster pan), or move inspection crosshair when Crosshair Cursor is active</td></tr>
            <tr><td><kbd>c</kbd> / <kbd>Escape</kbd></td><td>Toggle / exit keyboard inspection crosshair in Side-by-Side mode (<kbd>Home</kbd> centers, <kbd>Shift</kbd>+Arrow moves 1px)</td></tr>
            <tr><td><kbd>+</kbd> / <kbd>-</kbd></td><td>Zoom in / Zoom out</td></tr>
            <tr><td><kbd>0</kbd> / <kbd>f</kbd> / <kbd>a</kbd></td><td>Reset view / Fit to stage / Actual 100%</td></tr>
            <tr><td><kbd>1</kbd>–<kbd>6</kbd></td><td>Jump directly to Image 1–6</td></tr>
            <tr><td><kbd>[</kbd> / <kbd>]</kbd></td><td>Previous / Next image</td></tr>
            <tr><td><kbd>Space</kbd> / <kbd>Enter</kbd></td><td>Toggle next image (in Toggle mode)</td></tr>
            <tr><td><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + Wheel</td><td>Zoom around cursor</td></tr>
            <tr><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> / <kbd>Backspace</kbd></td><td>When a warp corner handle is focused: move 1px (<kbd>Shift</kbd> 10px) or reset corner</td></tr>
            <tr><td><kbd>?</kbd></td><td>Open this shortcuts dialog</td></tr>
          </tbody>
        </table>
      </dialog>
    </div>
  `;

  cachedTemplate = tpl;
  return tpl;
}
