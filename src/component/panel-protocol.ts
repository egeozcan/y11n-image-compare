/**
 * The contract between `<y11n-image-compare>` (the target, which owns its regions) and
 * `<y11n-compare-panel>` (which hosts one of them). The two are built as separate bundles, so each
 * carries its own copy of this module: it therefore holds only `Symbol.for(...)` keys (identical
 * across copies) and types. Never add a plain `Symbol()` or any runtime logic here.
 */

/** Brand on a comparison element; its value is the element's {@link RegionHostProtocol} */
export const REGION_HOST_KEY: unique symbol = Symbol.for('y11n-image-compare.region-host') as never;

/**
 * Number of panels in a tree scope (a document or shadow root) that are waiting or resolved through
 * `for`, stored on that root node. A comparison connecting in a scope with panels tells them with a
 * non-composed `y11n-compare-connected` event; pages without panels see no event.
 */
export const PANEL_SCOPE_COUNT_KEY: unique symbol = Symbol.for('y11n-image-compare.panel-scope-count') as never;

/**
 * Test hook: on a panel, the number of times it recomputed the custom properties it carries over
 * from its target (the cost check asserts at most one recompute per frame)
 */
export const STYLE_RECOMPUTES_KEY: unique symbol = Symbol.for('y11n-image-compare.panel-style-recomputes') as never;

/** Regions a panel can host (`status` is accepted as an alias of `status-bar`) */
export type PanelRegion = 'toolbar' | 'mode-switcher' | 'view-controls' | 'controls' | 'inspector' | 'status-bar';

/** `y11n-regions-change` event detail */
export interface RegionsChangeDetail {
  /** Regions currently hosted by a panel (canonical names) */
  detachedRegions: PanelRegion[];
}

/** `y11n-panel-warning` event detail */
export interface PanelWarningDetail {
  code: 'PANEL_REGION_TAKEN' | 'INVALID_PANEL_REGION' | 'INVALID_PANEL_TARGET' | 'PANEL_PROTOCOL_MISMATCH';
  message: string;
}

/** What a target tells a panel about how to present itself */
export interface PanelPresentation {
  /** The panel holds its region */
  attached: boolean;
  /** Nothing in the region is visible (hidden by opt-outs, not ready, …) */
  empty: boolean;
  /** The target's explicit theme; `null` follows the OS */
  theme: 'light' | 'dark' | null;
}

/** A panel's side of one claim (a new client per claim: its region never changes) */
export interface PanelClient {
  readonly element: HTMLElement;
  readonly root: ShadowRoot;
  /** The element the region is moved into */
  readonly frame: HTMLElement;
  readonly region: PanelRegion;
  /** Resolved through the `for` attribute (not the `target` property) */
  readonly viaFor: boolean;
  update(presentation: PanelPresentation): void;
  /** Re-run target resolution (the target's `id`, document or connection changed) */
  recheck(): void;
  /** Recompute the custom properties carried over from the target (`refreshPanelStyles()`) */
  refreshStyles(): void;
}

/** A target's side, found under {@link REGION_HOST_KEY} */
export interface RegionHostProtocol {
  readonly protocol: number;
  /**
   * The public `--y11n-*` custom properties: a panel copies those whose value on the target differs
   * from the one on their common ancestor (so the list never ships in the panel bundle)
   */
  readonly customProperties: readonly string[];
  claim(client: PanelClient): void;
  release(client: PanelClient): void;
  /** Attaches the component stylesheet (or its `nonce` / `style-href` fallback) to a panel root */
  attachStyles(root: ShadowRoot): void;
}

/** Current protocol number; a panel refuses a target with another one */
export const PANEL_PROTOCOL = 1;
