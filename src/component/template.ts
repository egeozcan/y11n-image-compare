import { addPart, syncStateParts } from '../core/dom-utils';

const SVG_NS = 'http://www.w3.org/2000/svg';

type Child = Node | string | null | undefined;

function h<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs?: Record<string, string | boolean>,
  children?: readonly Child[],
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false) continue;
      if (v === true) {
        node.setAttribute(k, '');
      } else {
        node.setAttribute(k, v);
      }
    }
  }
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined) continue;
      node.append(typeof child === 'string' ? doc.createTextNode(child) : child);
    }
  }
  return node;
}

function s<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs?: Record<string, string>,
  children?: readonly SVGElement[],
): SVGElementTagNameMap[K] {
  const node = doc.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
  }
  if (children) {
    for (const child of children) {
      node.append(child);
    }
  }
  return node;
}

function iconSvg(doc: Document, shapes: readonly SVGElement[]): SVGSVGElement {
  return s(
    doc,
    'svg',
    {
      'aria-hidden': 'true',
      part: 'icon',
      viewBox: '0 0 20 20',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.6',
    },
    shapes,
  );
}

function buildIcons(doc: Document) {
  return {
    sbs: iconSvg(doc, [
      s(doc, 'rect', { x: '2', y: '3', width: '7', height: '14', rx: '1.5' }),
      s(doc, 'rect', { x: '11', y: '3', width: '7', height: '14', rx: '1.5' }),
    ]),
    toggle: iconSvg(doc, [
      s(doc, 'rect', { x: '2.5', y: '4', width: '10', height: '12', rx: '1.5' }),
      s(doc, 'path', { d: 'M12.5 7h3.5a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 16 16h-3.5' }),
      s(doc, 'path', { d: 'M7.5 10l2-2m-2 2l2 2' }),
    ]),
    fade: iconSvg(doc, [
      s(doc, 'circle', { cx: '8', cy: '10', r: '5' }),
      s(doc, 'circle', { cx: '12', cy: '10', r: '5', 'stroke-dasharray': '2.5 2' }),
    ]),
    wipe: iconSvg(doc, [
      s(doc, 'rect', { x: '2.5', y: '3', width: '15', height: '14', rx: '1.5' }),
      s(doc, 'path', { d: 'M10 3v14' }),
      s(doc, 'path', { d: 'M4.5 7.5h3M4.5 10h3M4.5 12.5h3', 'stroke-dasharray': '1.5 1.5' }),
    ]),
    onion: iconSvg(doc, [
      s(doc, 'path', { d: 'M10 3L17 7l-7 4-7-4 7-4z' }),
      s(doc, 'path', { d: 'M3 10.5l7 4 7-4' }),
      s(doc, 'path', { d: 'M3 14l7 4 7-4' }),
    ]),
    diff: iconSvg(doc, [
      s(doc, 'circle', { cx: '10', cy: '10', r: '7' }),
      s(doc, 'path', { d: 'M10 3v14' }),
      s(doc, 'path', { d: 'M10 6h5M10 10h6M10 14h5' }),
    ]),
    sliders: iconSvg(doc, [
      s(doc, 'path', { d: 'M3 5h14M3 10h14M3 15h14' }),
      s(doc, 'circle', { cx: '7', cy: '5', r: '2', fill: 'currentColor' }),
      s(doc, 'circle', { cx: '13', cy: '10', r: '2', fill: 'currentColor' }),
      s(doc, 'circle', { cx: '9', cy: '15', r: '2', fill: 'currentColor' }),
    ]),
    help: iconSvg(doc, [
      s(doc, 'circle', { cx: '10', cy: '10', r: '7.5' }),
      s(doc, 'path', { d: 'M8 7.8a2.2 2.2 0 1 1 3.2 2c-.7.4-1.2.9-1.2 1.7' }),
      s(doc, 'circle', { cx: '10', cy: '14.2', r: '0.8', fill: 'currentColor', stroke: 'none' }),
    ]),
  };
}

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

/**
 * Part names applied by selector to every matching control in the static template, so repeated
 * control types share one styling hook. Elements created at runtime (image chips, Side-by-Side
 * panes, error cards, onion layer checkboxes) get the same names where they are built.
 */
const CONTROL_PARTS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['.btn', ['button']],
  ['.mode-btn', ['mode-button']],
  ['.anchor-btn', ['anchor-button']],
  ['[data-pan]', ['pan-button']],
  ['[data-fit]', ['fit-button']],
  ['.warp-corner-btn', ['warp-corner-button']],
  ['.warp-handle', ['warp-handle']],
  ['input[type="range"]:not(.wipe-range)', ['slider']],
  ['[data-ref="blink-btn"]', ['blink-button']],
  ['[data-ref="blink-rate"]', ['blink-rate']],
  ['[data-ref="swap-pair-btn"]', ['flip-button']],
  ['[data-ref="measure-again-btn"]', ['measure-again-button']],
  ['.slider-label', ['slider-label']],
  ['.slider-value', ['slider-value']],
  ['select', ['select']],
  ['input[type="number"]', ['number-input']],
  ['input[type="checkbox"]', ['checkbox']],
  ['.inspector-fieldset', ['inspector-section']],
  ['.inspector-fieldset > legend', ['inspector-legend']],
];

const templateCache = new WeakMap<Document, HTMLTemplateElement>();

/**
 * Builds the Shadow DOM template purely via DOM APIs (zero `innerHTML` sinks)
 * so strict Trusted Types CSP (`require-trusted-types-for 'script'; trusted-types 'none'`)
 * works seamlessly without relaxing host policies.
 */
export function getComponentTemplate(doc: Document = document): HTMLTemplateElement {
  const existing = templateCache.get(doc);
  if (existing) return existing;

  const tpl = doc.createElement('template');
  const icons = buildIcons(doc);

  const slotSink = h(doc, 'div', { class: 'slot-sink', hidden: true, 'aria-hidden': 'true' }, [
    h(doc, 'slot'),
  ]);

  // Primary Toolbar
  const modeGroup = h(doc, 'div', { class: 'mode-group', part: 'mode-group', role: 'group', 'aria-label': 'Comparison mode' }, [
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'side-by-side', 'aria-pressed': 'true' }, [
      icons.sbs,
      h(doc, 'span', undefined, ['Side-by-Side']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'toggle', 'aria-pressed': 'false' }, [
      icons.toggle,
      h(doc, 'span', undefined, ['Toggle']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'fade', 'aria-pressed': 'false' }, [
      icons.fade,
      h(doc, 'span', undefined, ['Fade']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'wipe', 'aria-pressed': 'false' }, [
      icons.wipe,
      h(doc, 'span', undefined, ['Wipe']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'onion-skin', 'aria-pressed': 'false' }, [
      icons.onion,
      h(doc, 'span', undefined, ['Onion']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn mode-btn', 'data-mode': 'difference', 'aria-pressed': 'false' }, [
      icons.diff,
      h(doc, 'span', undefined, ['Diff']),
    ]),
  ]);

  const zoomControls = h(doc, 'div', { class: 'toolbar-section', part: 'view-controls', role: 'group', 'aria-label': 'Zoom and view controls' }, [
    h(doc, 'button', { type: 'button', class: 'btn btn-icon', 'data-action': 'zoom-out', 'aria-label': 'Zoom out', title: 'Zoom out (-)' }, ['−']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact zoom-readout tabular', 'data-action': 'zoom-toggle', 'aria-label': 'Toggle Fit and 100% zoom', title: 'Toggle Fit / 100%' }, ['Fit']),
    h(doc, 'button', { type: 'button', class: 'btn btn-icon', 'data-action': 'zoom-in', 'aria-label': 'Zoom in', title: 'Zoom in (+)' }, ['+']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-view', title: 'Reset zoom and pan (0)' }, ['Reset']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-animation', 'data-ref': 'animation-toggle-btn', hidden: true, title: 'Play or pause animated images' }, ['Play Animation']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-labels', 'aria-pressed': 'true', title: 'Toggle image labels' }, ['Labels']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-inspector', 'aria-expanded': 'false', 'aria-controls': 'y11n-inspector' }, [
      icons.sliders,
      h(doc, 'span', undefined, ['Transform & Align']),
      h(doc, 'span', { class: 'indicator-dot', part: 'indicator', 'data-ref': 'transform-dot', hidden: true, 'aria-hidden': 'true' }),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn btn-icon', 'data-action': 'open-help', 'aria-label': 'Keyboard shortcuts and help', title: 'Keyboard shortcuts (?)' }, [
      icons.help,
    ]),
  ]);

  const toolbar = h(doc, 'div', { class: 'toolbar', part: 'toolbar', role: 'group', 'aria-label': 'Comparison controls' }, [
    modeGroup,
    zoomControls,
  ]);

  // Mode bar
  const selectionArea = h(doc, 'div', { class: 'mode-bar-section', 'data-ref': 'selection-area' }, [
    h(doc, 'div', { class: 'image-chips', part: 'image-chips', role: 'group', 'aria-label': 'Images', 'data-ref': 'image-chips' }),
    h(doc, 'div', { class: 'pair-pickers', part: 'pair-pickers', 'data-ref': 'pair-pickers', hidden: true }, [
      h(doc, 'span', { class: 'inline-field' }, [
        h(doc, 'label', { for: 'y11n-select-base' }, ['Base (A)']),
        h(doc, 'select', { id: 'y11n-select-base', class: 'select', 'data-ref': 'select-base' }),
      ]),
      h(doc, 'span', { class: 'inline-field', 'data-ref': 'compare-picker-field' }, [
        h(doc, 'label', { for: 'y11n-select-compare' }, ['Compare (B)']),
        h(doc, 'select', { id: 'y11n-select-compare', class: 'select', 'data-ref': 'select-compare' }),
      ]),
    ]),
    // Flip has its own visibility rule (pair views), independent of the pickers
    h(doc, 'div', { class: 'flip-group', part: 'flip-group', 'data-ref': 'flip-group', hidden: true }, [
      h(doc, 'button', {
        type: 'button',
        class: 'btn btn-compact',
        'data-action': 'swap-pair',
        'data-ref': 'swap-pair-btn',
        'aria-label': 'Swap Base and Compare',
        'aria-describedby': 'y11n-flip-readout',
        title: 'Swap Base and Compare',
      }, ['Swap']),
      h(doc, 'span', { id: 'y11n-flip-readout', class: 'flip-readout', part: 'flip-readout', 'data-ref': 'flip-readout' }),
    ]),
  ]);

  const sbsPanel = h(doc, 'div', { class: 'mode-bar-section', 'data-panel': 'side-by-side' }, [
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-crosshair', 'aria-pressed': 'true', title: 'Sync hover crosshair across all panes' }, ['Sync Crosshair']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-keyboard-crosshair', 'data-ref': 'keyboard-crosshair-btn', 'aria-pressed': 'false', title: 'Keyboard-controlled crosshair (C). Move with arrow keys; press Esc to exit' }, ['Crosshair Cursor']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-crisp', 'aria-pressed': 'false', title: 'Disable image smoothing to inspect individual pixels' }, ['Crisp Pixels']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-wheel-zoom', 'aria-pressed': 'false', title: 'Allow plain scroll wheel to zoom instead of scrolling the page' }, ['Wheel Zoom']),
  ]);

  const togglePanel = h(doc, 'div', { class: 'mode-bar-section', 'data-panel': 'toggle', hidden: true }, [
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'prev-image', title: 'Previous image ([ or Shift+Click)' }, ['Prev']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'next-image', title: 'Next image (] or Click)' }, ['Next']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-scope', 'aria-pressed': 'false', 'data-ref': 'toggle-scope-btn', hidden: true, title: 'Restrict toggling to Base (A) and Compare (B)' }, ['Pair A↔B Only']),
    // The sizers hold every text the readout can show, so a longer label never reflows the bar
    h(doc, 'span', { class: 'toggle-status' }, [
      h(doc, 'span', { class: 'tabular', 'data-ref': 'toggle-status' }, ['Click image to switch']),
      h(doc, 'span', { class: 'status-sizers tabular', 'data-ref': 'toggle-status-sizers', 'aria-hidden': 'true' }),
    ]),
    h(doc, 'div', { class: 'blink-group', part: 'blink-group', role: 'group', 'aria-label': 'Blink', 'data-ref': 'blink-group' }, [
      h(doc, 'button', {
        type: 'button',
        class: 'btn btn-compact',
        'data-action': 'toggle-blink',
        'data-ref': 'blink-btn',
        'aria-pressed': 'false',
        title: 'Automatically alternate between images',
      }, ['Blink']),
      h(doc, 'div', { class: 'slider-group blink-rate-group' }, [
        h(doc, 'label', { class: 'slider-label', for: 'y11n-blink-rate' }, ['Rate']),
        h(doc, 'input', { id: 'y11n-blink-rate', type: 'range', min: '1', max: '3', step: '1', value: '2', 'data-ref': 'blink-rate' }),
        h(doc, 'span', { class: 'slider-value tabular', 'data-ref': 'blink-rate-value' }, ['2/s']),
      ]),
      h(doc, 'span', { id: 'y11n-blink-reason', class: 'inline-note', 'data-ref': 'blink-reason', hidden: true }),
    ]),
  ]);

  const fadePanel = h(doc, 'div', { class: 'mode-bar-section fade-panel', 'data-panel': 'fade', hidden: true }, [
    h(doc, 'div', { class: 'slider-group fade-slider-group' }, [
      h(doc, 'label', { class: 'slider-label', for: 'y11n-fade-slider' }, ['Fade']),
      h(doc, 'button', { type: 'button', class: 'fade-endpoint', 'data-action': 'fade-start', 'data-ref': 'fade-start-label', 'data-short': 'A', title: 'Jump to 0%' }, [
        h(doc, 'span', { class: 'fade-endpoint-full', 'data-ref': 'fade-start-full' }, ['A']),
      ]),
      h(doc, 'input', { id: 'y11n-fade-slider', type: 'range', min: '0', max: '100', step: '1', value: '50', 'data-ref': 'fade-slider' }),
      h(doc, 'button', { type: 'button', class: 'fade-endpoint', 'data-action': 'fade-end', 'data-ref': 'fade-end-label', 'data-short': 'B', title: 'Jump to 100%' }, [
        h(doc, 'span', { class: 'fade-endpoint-full', 'data-ref': 'fade-end-full' }, ['B']),
      ]),
      h(doc, 'span', { class: 'slider-value tabular', 'data-ref': 'fade-value' }, ['50%']),
    ]),
    h(doc, 'span', { class: 'fade-sequence-label tabular', 'data-ref': 'fade-sequence-label', hidden: true }),
    h(doc, 'div', { class: 'fade-stops', role: 'group', 'aria-label': 'Sequence frames', 'data-ref': 'fade-stops', hidden: true }),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-fade-scope', 'aria-pressed': 'false', 'data-ref': 'fade-scope-btn', hidden: true, title: 'Scrub continuously across all images' }, ['All Sequence']),
  ]);

  const wipePanel = h(doc, 'div', { class: 'mode-bar-section', 'data-panel': 'wipe', hidden: true }, [
    h(doc, 'span', { class: 'wipe-readout-group' }, [
      h(doc, 'span', { class: 'slider-label' }, ['Divider']),
      h(doc, 'span', { class: 'slider-value tabular', 'data-ref': 'wipe-value' }, ['50%']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-wipe', 'data-ref': 'reset-wipe-btn', disabled: true, title: 'Center Wipe divider at 50%' }, ['Center 50%']),
  ]);

  const onionPanel = h(doc, 'div', { class: 'mode-bar-section onion-panel', 'data-panel': 'onion-skin', hidden: true }, [
    h(doc, 'div', { class: 'slider-group' }, [
      h(doc, 'label', { class: 'slider-label', for: 'y11n-onion-slider' }, ['Overlay']),
      h(doc, 'input', { id: 'y11n-onion-slider', type: 'range', min: '0', max: '100', step: '1', value: '50', 'data-ref': 'onion-slider' }),
      h(doc, 'span', { class: 'slider-value tabular', 'data-ref': 'onion-value' }, ['50%']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-onion-scope', 'aria-pressed': 'false', 'data-ref': 'onion-scope-btn', hidden: true }, ['All Layers']),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-onion-tint', 'aria-pressed': 'false', 'data-ref': 'onion-tint-btn', title: 'Apply distinct color tints to distinguish overlapping layers' }, ['Color Tint']),
    h(doc, 'span', { class: 'tint-legend', 'data-ref': 'tint-legend', hidden: true }, [
      h(doc, 'span', { class: 'tint-badge tint-badge-warm', part: 'tint-badge' }, [
        h(doc, 'span', { class: 'tint-swatch tint-swatch-warm', 'aria-hidden': 'true' }),
        h(doc, 'span', undefined, ['A: Warm']),
      ]),
      h(doc, 'span', { class: 'tint-badge tint-badge-cool', part: 'tint-badge' }, [
        h(doc, 'span', { class: 'tint-swatch tint-swatch-cool', 'data-ref': 'tint-compare-swatch', 'aria-hidden': 'true' }),
        h(doc, 'span', { 'data-ref': 'tint-compare-badge' }, ['B: Cool']),
      ]),
    ]),
  ]);

  const onionLayersRow = h(doc, 'div', { class: 'onion-layers-row', 'data-ref': 'onion-layers-row', hidden: true }, [
    h(doc, 'div', { class: 'onion-layers-header' }, [
      h(doc, 'span', { class: 'onion-layers-label' }, ['Overlays:']),
      h(doc, 'span', { class: 'onion-layer-actions', 'data-ref': 'onion-layer-actions', hidden: true }, [
        h(doc, 'button', { type: 'button', class: 'btn btn-compact btn-micro', 'data-action': 'onion-all-layers', 'aria-label': 'All overlay layers' }, ['All']),
        h(doc, 'button', { type: 'button', class: 'btn btn-compact btn-micro', 'data-action': 'onion-none-layers', 'aria-label': 'None — hide all overlay layers' }, ['None']),
      ]),
    ]),
    h(doc, 'div', { class: 'onion-layers', part: 'onion-layers', role: 'group', 'aria-label': 'Visible onion skin layers', 'data-ref': 'onion-layers' }),
    h(doc, 'span', { class: 'inline-note', 'data-ref': 'onion-empty-note', hidden: true }, ['Select at least one overlay layer to adjust opacity.']),
  ]);

  const diffPanel = h(doc, 'div', { class: 'mode-bar-section diff-panel', 'data-panel': 'difference', hidden: true }, [
    h(doc, 'div', { class: 'slider-group diff-gain-group' }, [
      h(doc, 'label', { class: 'slider-label', for: 'y11n-diff-slider' }, ['Gain']),
      h(doc, 'input', { id: 'y11n-diff-slider', type: 'range', min: '1', max: '10', step: '1', value: '1', 'data-ref': 'diff-slider' }),
      h(doc, 'span', { class: 'slider-value tabular', 'data-ref': 'diff-value' }, ['1×']),
    ]),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-diff-invert', 'aria-pressed': 'false', 'data-ref': 'diff-invert-btn' }, ['Invert']),
    h(doc, 'span', { class: 'diff-badge tabular', part: 'diff-metrics', 'data-ref': 'diff-metrics', hidden: true }),
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'measure-again', 'data-ref': 'measure-again-btn', hidden: true }, ['Measure again']),
  ]);

  const diffSecondaryRow = h(doc, 'div', { class: 'diff-secondary-row', 'data-ref': 'diff-secondary-row', hidden: true }, [
    h(doc, 'details', { class: 'diff-details', part: 'diff-details', 'data-ref': 'diff-summary-details', hidden: true }, [
      h(doc, 'summary', undefined, ['Diff Breakdown']),
      h(doc, 'div', { class: 'diff-breakdown-panel' }, [
        h(doc, 'p', { class: 'diff-spatial-text', 'data-ref': 'diff-spatial-text' }),
        h(doc, 'table', { class: 'diff-breakdown-table', role: 'table', 'data-ref': 'diff-regions-table', hidden: true }, [
          h(doc, 'caption', { class: 'visually-hidden' }, ['Spatial pixel difference breakdown by region']),
          h(doc, 'thead', { class: 'visually-hidden', role: 'rowgroup' }, [
            h(doc, 'tr', { role: 'row' }, [
              h(doc, 'th', { scope: 'col', role: 'columnheader' }, ['Region']),
              h(doc, 'th', { scope: 'col', role: 'columnheader' }, ['Changed']),
            ]),
          ]),
          h(doc, 'tbody', { role: 'rowgroup', 'data-ref': 'diff-regions-body' }),
        ]),
      ]),
    ]),
    h(doc, 'div', { class: 'diff-legend-wrap' }, [
      h(doc, 'span', { class: 'diff-legend-swatch', 'data-ref': 'diff-legend-swatch', 'aria-hidden': 'true' }),
      h(doc, 'p', { class: 'diff-legend', part: 'diff-legend', 'data-ref': 'diff-legend' }),
    ]),
  ]);

  const modeBar = h(doc, 'div', { class: 'mode-bar', part: 'controls', role: 'group', 'aria-label': 'Mode options', 'data-ref': 'mode-bar' }, [
    selectionArea,
    h(doc, 'div', { class: 'mode-bar-section', 'data-ref': 'mode-specific-controls' }, [
      sbsPanel,
      togglePanel,
      fadePanel,
      wipePanel,
      onionPanel,
      diffPanel,
    ]),
    onionLayersRow,
    diffSecondaryRow,
  ]);

  // Stage & Warp Overlay
  const warpSvg = s(doc, 'svg', { class: 'warp-quad-svg', part: 'warp-quad', 'aria-hidden': 'true', 'data-ref': 'warp-quad-svg' }, [
    s(doc, 'polygon', { class: 'warp-quad-outer', 'data-ref': 'warp-poly-outer', points: '' }),
    s(doc, 'polygon', { class: 'warp-quad-inner', 'data-ref': 'warp-poly-inner', points: '' }),
  ]);

  const warpOverlay = h(doc, 'div', { class: 'warp-overlay', part: 'warp-overlay', role: 'group', 'aria-label': 'Warp corner handles', 'data-ref': 'warp-overlay', hidden: true }, [
    warpSvg,
    h(doc, 'button', { type: 'button', class: 'warp-handle', 'data-corner': 'tl', 'aria-pressed': 'true', 'aria-label': 'TL — Top-left warp handle' }, ['TL']),
    h(doc, 'button', { type: 'button', class: 'warp-handle', 'data-corner': 'tr', 'aria-pressed': 'false', 'aria-label': 'TR — Top-right warp handle' }, ['TR']),
    h(doc, 'button', { type: 'button', class: 'warp-handle', 'data-corner': 'br', 'aria-pressed': 'false', 'aria-label': 'BR — Bottom-right warp handle' }, ['BR']),
    h(doc, 'button', { type: 'button', class: 'warp-handle', 'data-corner': 'bl', 'aria-pressed': 'false', 'aria-label': 'BL — Bottom-left warp handle' }, ['BL']),
  ]);

  // Sticky floating unlock button (sibling after stage-viewport) so zoomed mobile users can always exit pan and restore page scroll
  const stageFloatingBar = h(doc, 'div', { class: 'stage-floating-controls', 'data-ref': 'stage-floating-controls', hidden: true }, [
    h(doc, 'button', {
      type: 'button',
      class: 'btn btn-compact stage-unlock-btn',
      part: 'unlock-button',
      'data-action': 'zoom-fit-unlock',
      'data-ref': 'stage-scroll-unlock-btn',
      title: 'Reset zoom to Fit and unlock page scrolling',
    }, ['Fit (Unlock Scroll)']),
  ]);

  const stageShell = h(doc, 'div', { class: 'stage-shell', part: 'stage' }, [
    h(doc, 'p', { id: 'y11n-stage-instructions', class: 'visually-hidden' }, [
      'Interactive comparison viewport. When focused, use arrow keys to pan (or press C in Side-by-Side mode to enter keyboard crosshair cursor mode, move with arrows, and Escape to exit), plus and minus to zoom, 0 to reset view, 1 through 6 to select images, and Space or Enter in Toggle mode to switch images. Single-pointer pan and alignment buttons are available in Transform and Align.',
    ]),
    h(doc, 'div', {
      class: 'stage-viewport',
      part: 'viewport',
      role: 'group',
      'aria-roledescription': 'interactive image viewport',
      'aria-label': 'Comparison viewport',
      'aria-describedby': 'y11n-stage-instructions',
      tabindex: '0',
      'data-ref': 'stage-viewport',
    }, [
      h(doc, 'div', { class: 'empty-state', part: 'empty-state', 'data-ref': 'empty-state', hidden: true }),
      h(doc, 'div', { class: 'sbs-grid', 'data-ref': 'sbs-grid', hidden: true }),
      h(doc, 'div', { class: 'overlay-canvas', 'data-ref': 'overlay-canvas', hidden: true }),
      h(doc, 'div', { class: 'stage-loading', 'data-ref': 'stage-loading', hidden: true, 'aria-hidden': 'true' }, ['Loading…']),
      h(doc, 'div', { class: 'stage-hint', 'data-ref': 'toggle-hint', hidden: true, 'aria-hidden': 'true' }, ['Click or tap image to switch']),
      h(doc, 'div', { class: 'stage-badge tabular', part: 'image-label', 'data-ref': 'stage-badge', hidden: true }),
      // Wipe: the divider is a native range (keyboard and touch screen readers) under a grip that is
      // its pointer proxy; both live in viewport space
      h(doc, 'div', { class: 'wipe-ui', 'data-ref': 'wipe-ui', hidden: true }, [
        h(doc, 'span', { class: 'wipe-side-label wipe-side-label-base', part: 'image-label wipe-label', 'data-ref': 'wipe-label-base', 'aria-hidden': 'true' }),
        h(doc, 'span', { class: 'wipe-side-label wipe-side-label-compare', part: 'image-label wipe-label', 'data-ref': 'wipe-label-compare', 'aria-hidden': 'true' }),
        h(doc, 'div', { class: 'wipe-divider', part: 'wipe-divider', 'data-ref': 'wipe-divider', 'aria-hidden': 'true' }),
        h(doc, 'input', {
          type: 'range',
          class: 'wipe-range',
          min: '1',
          max: '99',
          step: '1',
          value: '50',
          'aria-label': 'Wipe divider',
          'data-ref': 'wipe-range',
        }),
        h(doc, 'div', { class: 'wipe-handle', part: 'wipe-handle', 'data-ref': 'wipe-handle', 'aria-hidden': 'true' }),
      ]),
      h(doc, 'p', { class: 'diff-stage-legend', part: 'diff-legend', 'data-ref': 'diff-stage-legend', hidden: true }),
    ]),
    warpOverlay,
    // Placed AFTER the viewport so revealing it never shifts the viewport's layout origin
    // (keeps the first cursor-anchored zoom from Fit pinned under the cursor)
    stageFloatingBar,
  ]);

  // Inspector
  // `data-blink-lock`: alignment editing is locked while Blink shows another image
  const fitFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-blink-lock': '' }, [
    h(doc, 'legend', undefined, ['Fit & Stretch / Warp']),
    h(doc, 'div', { class: 'segmented-wrap', role: 'group', 'aria-label': 'Fit mode' }, [
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-fit': 'none', 'aria-pressed': 'false' }, ['Actual']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-fit': 'contain', 'aria-pressed': 'true' }, ['Contain']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-fit': 'cover', 'aria-pressed': 'false' }, ['Cover']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-fit': 'stretch', 'aria-pressed': 'false' }, ['Stretch']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-fit': 'warp', 'aria-pressed': 'false' }, ['4-Corner Warp']),
    ]),
    h(doc, 'div', { class: 'inline-field' }, [
      h(doc, 'label', { for: 'y11n-fit-ref' }, ['Reference size']),
      h(doc, 'select', { id: 'y11n-fit-ref', class: 'select', 'data-ref': 'fit-ref-select' }, [
        h(doc, 'option', { value: 'base' }, ['Base Image (A)']),
        h(doc, 'option', { value: 'largest' }, ['Largest Bounds']),
        h(doc, 'option', { value: 'smallest' }, ['Smallest Bounds']),
      ]),
    ]),
    h(doc, 'p', { class: 'inline-note', 'data-ref': 'fit-uniform-note', hidden: true }, [
      'Images share the same dimensions; Fit & Anchor affect mismatched sizes.',
    ]),
    h(doc, 'p', { class: 'inline-note', 'data-ref': 'anchor-note', hidden: true }),
  ]);

  const anchorFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-ref': 'anchor-fieldset', 'data-blink-lock': '' }, [
    h(doc, 'legend', undefined, ['Anchor Alignment']),
    h(
      doc,
      'div',
      { class: 'anchor-grid', part: 'anchor-grid', role: 'group', 'aria-label': '9-point anchor alignment' },
      ANCHOR_ITEMS.map((item) =>
        h(doc, 'button', {
          type: 'button',
          class: 'btn anchor-btn',
          'data-anchor': item.value,
          'aria-label': item.label,
          'aria-pressed': 'false',
          title: item.label,
        }, [h(doc, 'span', { class: 'anchor-dot', 'aria-hidden': 'true' })]),
      ),
    ),
  ]);

  const panFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-ref': 'pan-fieldset' }, [
    h(doc, 'legend', undefined, ['Viewport Pan']),
    h(doc, 'div', { class: 'pan-pad', part: 'pan-pad', role: 'group', 'aria-label': 'Single-pointer pan controls' }, [
      h(doc, 'button', { type: 'button', class: 'btn btn-icon pan-up', 'data-pan': 'up', 'aria-label': 'Pan up', title: 'Pan up' }, ['↑']),
      h(doc, 'button', { type: 'button', class: 'btn btn-icon pan-left', 'data-pan': 'left', 'aria-label': 'Pan left', title: 'Pan left' }, ['←']),
      h(doc, 'button', { type: 'button', class: 'btn btn-icon pan-center', 'data-pan': 'center', 'aria-label': 'Center view', title: 'Center pan' }, ['•']),
      h(doc, 'button', { type: 'button', class: 'btn btn-icon pan-right', 'data-pan': 'right', 'aria-label': 'Pan right', title: 'Pan right' }, ['→']),
      h(doc, 'button', { type: 'button', class: 'btn btn-icon pan-down', 'data-pan': 'down', 'aria-label': 'Pan down', title: 'Pan down' }, ['↓']),
    ]),
  ]);

  const displayFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-ref': 'display-fieldset' }, [
    h(doc, 'legend', undefined, ['Display & Input']),
    h(doc, 'div', { class: 'segmented-wrap' }, [
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-crisp-ins', 'aria-pressed': 'false', title: 'Disable image smoothing to inspect individual pixels' }, ['Crisp Pixels']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'toggle-wheel-zoom-ins', 'aria-pressed': 'false', title: 'Allow plain scroll wheel to zoom instead of scrolling the page' }, ['Wheel Zoom']),
    ]),
  ]);

  const offsetFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-blink-lock': '' }, [
    h(doc, 'legend', undefined, ['Fine Alignment Offset']),
    h(doc, 'div', { class: 'inline-field' }, [
      h(doc, 'label', { for: 'y11n-offset-target' }, ['Target ', h(doc, 'span', { class: 'visually-hidden' }, ['image for offset'])]),
      h(doc, 'select', { id: 'y11n-offset-target', class: 'select', 'data-ref': 'offset-target-select' }),
    ]),
    h(doc, 'div', { class: 'stepper-row' }, [
      h(doc, 'label', { class: 'stepper-axis', for: 'y11n-offset-x' }, ['X ', h(doc, 'span', { class: 'visually-hidden' }, ['offset in pixels (-4000 to 4000)'])]),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'x:-10', 'aria-label': '-10 X offset pixels' }, ['-10']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'x:-1', 'aria-label': '-1 X offset pixel' }, ['-1']),
      h(doc, 'input', { id: 'y11n-offset-x', type: 'number', min: '-4000', max: '4000', step: '1', class: 'num-input', 'data-ref': 'offset-x-input', value: '0' }),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'x:1', 'aria-label': '+1 X offset pixel' }, ['+1']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'x:10', 'aria-label': '+10 X offset pixels' }, ['+10']),
    ]),
    h(doc, 'div', { class: 'stepper-row' }, [
      h(doc, 'label', { class: 'stepper-axis', for: 'y11n-offset-y' }, ['Y ', h(doc, 'span', { class: 'visually-hidden' }, ['offset in pixels (-4000 to 4000)'])]),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'y:-10', 'aria-label': '-10 Y offset pixels' }, ['-10']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'y:-1', 'aria-label': '-1 Y offset pixel' }, ['-1']),
      h(doc, 'input', { id: 'y11n-offset-y', type: 'number', min: '-4000', max: '4000', step: '1', class: 'num-input', 'data-ref': 'offset-y-input', value: '0' }),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'y:1', 'aria-label': '+1 Y offset pixel' }, ['+1']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-offset-step': 'y:10', 'aria-label': '+10 Y offset pixels' }, ['+10']),
    ]),
    h(doc, 'p', { id: 'y11n-offset-error', class: 'inline-warning', 'data-ref': 'offset-error', hidden: true }),
    h(doc, 'div', { class: 'segmented-wrap' }, [
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-target-offset', 'data-ref': 'reset-target-offset-btn', disabled: true }, ['Reset Target']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-offsets', 'data-ref': 'reset-offsets-btn', disabled: true }, ['Reset All Offsets']),
    ]),
  ]);

  const warpFieldset = h(doc, 'fieldset', { class: 'inspector-fieldset', 'data-ref': 'warp-fieldset', 'data-blink-lock': '', hidden: true }, [
    h(doc, 'legend', undefined, ['4-Corner Warp']),
    h(doc, 'p', { class: 'inline-note', 'data-ref': 'warp-wipe-note', hidden: true }, [
      'Corner handles are hidden in Wipe mode; adjust coordinates below or switch modes to drag handles.',
    ]),
    h(doc, 'div', { class: 'inline-field' }, [
      h(doc, 'label', { for: 'y11n-warp-target' }, ['Target ', h(doc, 'span', { class: 'visually-hidden' }, ['image for warp'])]),
      h(doc, 'select', { id: 'y11n-warp-target', class: 'select', 'data-ref': 'warp-target-select' }),
    ]),
    h(doc, 'div', { class: 'warp-corner-grid', part: 'warp-corner-grid', role: 'group', 'aria-label': 'Select warp corner' }, [
      h(doc, 'button', { type: 'button', class: 'btn warp-corner-btn', 'data-select-corner': 'tl', 'aria-pressed': 'true' }, [
        h(doc, 'span', undefined, ['Top-Left (TL)']),
        h(doc, 'span', { class: 'warp-corner-coords tabular', 'data-ref': 'warp-readout-tl' }, ['0, 0']),
      ]),
      h(doc, 'button', { type: 'button', class: 'btn warp-corner-btn', 'data-select-corner': 'tr', 'aria-pressed': 'false' }, [
        h(doc, 'span', undefined, ['Top-Right (TR)']),
        h(doc, 'span', { class: 'warp-corner-coords tabular', 'data-ref': 'warp-readout-tr' }, ['0, 0']),
      ]),
      h(doc, 'button', { type: 'button', class: 'btn warp-corner-btn', 'data-select-corner': 'bl', 'aria-pressed': 'false' }, [
        h(doc, 'span', undefined, ['Bottom-Left (BL)']),
        h(doc, 'span', { class: 'warp-corner-coords tabular', 'data-ref': 'warp-readout-bl' }, ['0, 0']),
      ]),
      h(doc, 'button', { type: 'button', class: 'btn warp-corner-btn', 'data-select-corner': 'br', 'aria-pressed': 'false' }, [
        h(doc, 'span', undefined, ['Bottom-Right (BR)']),
        h(doc, 'span', { class: 'warp-corner-coords tabular', 'data-ref': 'warp-readout-br' }, ['0, 0']),
      ]),
    ]),
    h(doc, 'div', { class: 'stepper-row' }, [
      h(doc, 'label', { class: 'stepper-axis', for: 'y11n-warp-x' }, ['X ', h(doc, 'span', { class: 'visually-hidden' }, ['warp corner coordinate (-1000000 to 1000000)'])]),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'x:-10', 'aria-label': '-10 selected warp corner X' }, ['-10']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'x:-1', 'aria-label': '-1 selected warp corner X' }, ['-1']),
      h(doc, 'input', { id: 'y11n-warp-x', type: 'number', min: '-1000000', max: '1000000', step: '1', class: 'num-input', 'data-ref': 'warp-x-input', value: '0' }),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'x:1', 'aria-label': '+1 selected warp corner X' }, ['+1']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'x:10', 'aria-label': '+10 selected warp corner X' }, ['+10']),
    ]),
    h(doc, 'div', { class: 'stepper-row' }, [
      h(doc, 'label', { class: 'stepper-axis', for: 'y11n-warp-y' }, ['Y ', h(doc, 'span', { class: 'visually-hidden' }, ['warp corner coordinate (-1000000 to 1000000)'])]),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'y:-10', 'aria-label': '-10 selected warp corner Y' }, ['-10']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'y:-1', 'aria-label': '-1 selected warp corner Y' }, ['-1']),
      h(doc, 'input', { id: 'y11n-warp-y', type: 'number', min: '-1000000', max: '1000000', step: '1', class: 'num-input', 'data-ref': 'warp-y-input', value: '0' }),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'y:1', 'aria-label': '+1 selected warp corner Y' }, ['+1']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-warp-step': 'y:10', 'aria-label': '+10 selected warp corner Y' }, ['+10']),
    ]),
    h(doc, 'p', { id: 'y11n-warp-error', class: 'inline-warning', 'data-ref': 'warp-error', hidden: true }),
    h(doc, 'div', { class: 'segmented-wrap' }, [
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'undo-warp', 'data-ref': 'undo-warp-btn', disabled: true }, ['Undo']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-selected-warp' }, ['Reset Target Warp']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-all-warps' }, ['Reset All']),
    ]),
  ]);

  const inspectorFooter = h(doc, 'div', { class: 'inspector-footer', 'data-blink-lock': '' }, [
    h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'reset-all-transforms', 'data-ref': 'reset-all-transforms-btn', disabled: true }, ['Reset All Transforms']),
  ]);

  const inspector = h(doc, 'div', { id: 'y11n-inspector', class: 'inspector', part: 'inspector', role: 'region', 'aria-label': 'Transform and alignment settings', hidden: true }, [
    // Only while detached: the toolbar's transform dot does not travel with the inspector
    h(doc, 'p', { class: 'inspector-summary', part: 'inspector-summary', 'data-ref': 'inspector-summary', hidden: true }),
    fitFieldset,
    warpFieldset,
    anchorFieldset,
    panFieldset,
    displayFieldset,
    offsetFieldset,
    inspectorFooter,
  ]);

  const workspace = h(doc, 'div', { class: 'workspace', part: 'workspace' }, [stageShell, inspector]);

  const statusBar = h(doc, 'div', { class: 'status-bar', part: 'status-bar' }, [
    h(doc, 'div', { class: 'status-group' }, [
      h(doc, 'span', { class: 'tabular', 'data-ref': 'status-summary' }, ['Side-by-Side · Fit']),
      h(doc, 'span', { class: 'status-warning', part: 'status-warning', 'data-ref': 'status-warning', hidden: true }),
    ]),
    h(doc, 'div', { class: 'status-group' }, [
      h(doc, 'span', { class: 'tabular', 'data-ref': 'status-dimensions' }),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'quick-stretch', 'data-ref': 'quick-stretch-btn', hidden: true }, ['Stretch to match']),
    ]),
  ]);

  const liveAnnouncer = h(doc, 'div', { class: 'visually-hidden', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-ref': 'live-announcer' });
  const diffStatusLive = h(doc, 'div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-ref': 'diff-status-live' });
  const datasetStatusLive = h(doc, 'div', { class: 'visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-ref': 'dataset-status-live' });

  const shortcutRows: Array<[Child[], Child[], string]> = [
    [
      [h(doc, 'kbd', undefined, ['↑']), ' ', h(doc, 'kbd', undefined, ['↓']), ' ', h(doc, 'kbd', undefined, ['←']), ' ', h(doc, 'kbd', undefined, ['→'])],
      ['Pan viewport (hold ', h(doc, 'kbd', undefined, ['Shift']), ' for faster pan)'],
      'pan',
    ],
    [
      [h(doc, 'kbd', undefined, ['c'])],
      ['Turn the keyboard inspection crosshair (Crosshair Cursor) on or off in Side-by-Side mode'],
      'crosshair shortcuts mode:side-by-side',
    ],
    [
      [h(doc, 'kbd', undefined, ['↑']), ' ', h(doc, 'kbd', undefined, ['↓']), ' ', h(doc, 'kbd', undefined, ['←']), ' ', h(doc, 'kbd', undefined, ['→']), ' / ', h(doc, 'kbd', undefined, ['Home']), ' / ', h(doc, 'kbd', undefined, ['Escape'])],
      ['While Crosshair Cursor is active: move the crosshair 10px (', h(doc, 'kbd', undefined, ['Shift']), '+Arrow 1px), center it, or turn it off'],
      'crosshair mode:side-by-side controls|shortcuts',
    ],
    [
      [h(doc, 'kbd', undefined, ['+']), ' / ', h(doc, 'kbd', undefined, ['-'])],
      ['Zoom in / Zoom out'],
      'zoom shortcuts',
    ],
    [
      [h(doc, 'kbd', undefined, ['0']), ' / ', h(doc, 'kbd', undefined, ['f']), ' / ', h(doc, 'kbd', undefined, ['a'])],
      ['Reset view / Fit to stage / Actual 100%'],
      'zoom shortcuts',
    ],
    [
      [h(doc, 'kbd', undefined, ['1']), '–', h(doc, 'kbd', undefined, ['6'])],
      ['Jump directly to Image 1–6'],
      'shortcuts',
    ],
    [
      [h(doc, 'kbd', undefined, ['[']), ' / ', h(doc, 'kbd', undefined, [']'])],
      ['Previous / Next image (switches Base in Side-by-Side and pair views)'],
      'shortcuts',
    ],
    [
      [h(doc, 'kbd', undefined, ['Space']), ' / ', h(doc, 'kbd', undefined, ['Enter']), ' / Click'],
      ['Next image in Toggle mode (hold ', h(doc, 'kbd', undefined, ['Shift']), ' for previous)'],
      'mode:toggle',
    ],
    [
      ['Drag divider / Tap stage'],
      ['Move the Wipe divider there (in Wipe mode)'],
      'mode:wipe',
    ],
    [
      [h(doc, 'kbd', undefined, ['←']), ' ', h(doc, 'kbd', undefined, ['→']), ' / ', h(doc, 'kbd', undefined, ['Home']), ' / ', h(doc, 'kbd', undefined, ['End'])],
      ['When the Wipe divider is focused: move it 2% (', h(doc, 'kbd', undefined, ['Shift']), ' 10%), or to 1% / 99%'],
      'mode:wipe',
    ],
    [
      [h(doc, 'kbd', undefined, ['Ctrl']), '/', h(doc, 'kbd', undefined, ['⌘']), ' + Wheel / Double-click'],
      ['Zoom around cursor / Toggle Fit and 100% (except Toggle & Wipe)'],
      'zoom',
    ],
    [
      [h(doc, 'kbd', undefined, ['↑']), ' ', h(doc, 'kbd', undefined, ['↓']), ' ', h(doc, 'kbd', undefined, ['←']), ' ', h(doc, 'kbd', undefined, ['→']), ' / ', h(doc, 'kbd', undefined, ['Backspace'])],
      ['When a warp corner handle is focused: move 1px (', h(doc, 'kbd', undefined, ['Shift']), ' 10px) or reset corner'],
      // Wipe hides the handles: the row needs a mode that shows them
      'inspector mode:side-by-side|mode:toggle|mode:fade|mode:onion-skin|mode:difference',
    ],
    [
      [h(doc, 'kbd', undefined, ['?'])],
      ['Open this shortcuts dialog'],
      'help shortcuts',
    ],
  ];

  const dialog = h(doc, 'dialog', { class: 'shortcuts-dialog', part: 'dialog', 'aria-labelledby': 'y11n-shortcuts-title', 'data-ref': 'shortcuts-dialog' }, [
    h(doc, 'div', { class: 'dialog-header', part: 'dialog-header' }, [
      h(doc, 'h2', { id: 'y11n-shortcuts-title' }, ['Keyboard Shortcuts & Accessibility']),
      h(doc, 'button', { type: 'button', class: 'btn btn-compact', 'data-action': 'close-help' }, ['Close']),
    ]),
    h(doc, 'label', { class: 'check-label' }, [
      h(doc, 'input', { type: 'checkbox', checked: true, 'data-ref': 'shortcuts-enabled-checkbox' }),
      h(doc, 'span', undefined, ['Enable single-character shortcuts when viewport is focused']),
    ]),
    h(doc, 'table', { class: 'shortcuts-table', part: 'shortcuts-table' }, [
      h(doc, 'caption', { class: 'visually-hidden' }, ['Viewport keyboard shortcuts']),
      h(doc, 'thead', undefined, [
        h(doc, 'tr', undefined, [
          h(doc, 'th', { scope: 'col' }, ['Key']),
          h(doc, 'th', { scope: 'col' }, ['Action (when viewport focused)']),
        ]),
      ]),
      h(
        doc,
        'tbody',
        undefined,
        [
          // `data-requires`: features (or `mode:<name>`) the row's keys need; Help hides the rest
          ...shortcutRows.map(([keys, desc, requires]) =>
            h(doc, 'tr', { 'data-requires': requires }, [
              h(doc, 'td', undefined, keys),
              h(doc, 'td', undefined, desc),
            ]),
          ),
          h(doc, 'tr', { 'data-ref': 'shortcuts-empty', hidden: true }, [
            h(doc, 'td', { colspan: '2' }, ['No keyboard shortcuts are available in this comparison.']),
          ]),
        ],
      ),
    ]),
    // Flip is a native button (Enter or Space), not a shortcut key
    h(doc, 'p', { class: 'help-note', 'data-ref': 'help-flip-note' }, [
      'The Swap button exchanges Base and Compare in place and keeps the alignment. It is offered when two images are compared as a pair.',
    ]),
  ]);

  const root = h(doc, 'div', { class: 'root', part: 'base', role: 'region', 'aria-label': 'Image comparison' }, [
    toolbar,
    modeBar,
    workspace,
    statusBar,
    liveAnnouncer,
    diffStatusLive,
    datasetStatusLive,
    dialog,
  ]);

  for (const [selector, parts] of CONTROL_PARTS) {
    for (const el of root.querySelectorAll(selector)) addPart(el, ...parts);
  }
  syncStateParts(root);

  tpl.content.append(slotSink, root);
  templateCache.set(doc, tpl);
  return tpl;
}
