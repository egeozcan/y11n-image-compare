import { isVisiblyUsable } from '../core/dom-utils';
import {
  PANEL_PROTOCOL,
  PANEL_SCOPE_COUNT_KEY,
  type PanelClient,
  type PanelRegion,
  type PanelWarningDetail,
  type RegionHostProtocol,
} from './panel-protocol';

/** Every region, in a fixed order (`detachedRegions` lists them in this order) */
export const PANEL_REGIONS: readonly PanelRegion[] = [
  'toolbar',
  'mode-switcher',
  'view-controls',
  'controls',
  'inspector',
  'status-bar',
];

/** The main element's side of {@link RegionHost} */
export interface RegionHostCallbacks {
  /** The node the controllers hold and render into for a region (the node that moves) */
  getRegionElement(region: PanelRegion): HTMLElement;
  /** Where the inspector goes when it is in place, from the current `inspector-placement` */
  getInspectorHome(): { parent: Node; ref: Node | null };
  /** The set of hosted regions changed (after the nodes moved) */
  onRegionsChanged(detached: PanelRegion[]): void;
  /** The inspector is about to return in place; `focusInside`: a control in it has focus */
  onInspectorReturning(focusInside: boolean): void;
  getActiveElement(): Element | null;
  focusFallback(exitingEl?: Element): void;
  setRegionMoving(moving: boolean): void;
  attachStyles(root: ShadowRoot): void;
  /** Registers a shadow root hosting a region (focus checks, click delegation) */
  addRoot(root: ShadowRoot): void;
  removeRoot(root: ShadowRoot): void;
}

type MovableParent = Node & { moveBefore?: (node: Node, child: Node | null) => void };

/**
 * Moves a region node without losing focus or edits: `moveBefore` keeps focus (and fires no
 * events) where supported; elsewhere `insertBefore` drops it and the focused control is focused
 * again. While moving, the toolbar ignores the focus loss (`setRegionMoving`).
 */
export function moveRegion(
  node: HTMLElement,
  parent: Node,
  ref: Node | null,
  io: Pick<RegionHostCallbacks, 'getActiveElement' | 'focusFallback' | 'setRegionMoving'>,
  mainRoot: ShadowRoot,
): void {
  const before = io.getActiveElement();
  const active = before !== null && node.contains(before) ? (before as HTMLElement) : null;
  let focusVisible = false;
  if (active) {
    try {
      focusVisible = active.matches(':focus-visible');
    } catch {
      // Engines without :focus-visible
    }
  }
  io.setRegionMoving(true);
  try {
    const target = parent as MovableParent;
    let moved = false;
    if (typeof target.moveBefore === 'function') {
      try {
        target.moveBefore(node, ref);
        moved = true;
      } catch {
        // HierarchyRequestError (e.g. the comparison is disconnected): plain insertion below
      }
    }
    if (!moved) parent.insertBefore(node, ref);
    if (active && io.getActiveElement() !== active) {
      if (active.isConnected && isVisiblyUsable(active, mainRoot)) {
        active.focus({ preventScroll: true, focusVisible } as FocusOptions);
      }
      // Nowhere to put it back (the destination is hidden): the first usable control
      if (io.getActiveElement() !== active) io.focusFallback(node);
    }
  } finally {
    io.setRegionMoving(false);
  }
}

/**
 * Owns which `<y11n-compare-panel>` hosts which of a comparison's regions: claims and the waiting
 * queue, moving the region nodes (with a comment placeholder at their home), handing a region
 * straight from one panel to the next, and telling panels how to present themselves. The
 * comparison exposes it to panels under the `REGION_HOST_KEY` brand ({@link RegionHostProtocol}).
 */
export class RegionHost implements RegionHostProtocol {
  readonly protocol = PANEL_PROTOCOL;
  readonly #el: HTMLElement;
  readonly #main: ShadowRoot;
  readonly #cb: RegionHostCallbacks;
  /** Claimants per region in claim order; the first one holds the region while the target is live */
  readonly #queues = new Map<PanelRegion, PanelClient[]>();
  readonly #holders = new Map<PanelRegion, PanelClient>();
  /** Home markers of the moved regions (the inspector's home is computed instead) */
  readonly #placeholders = new Map<PanelRegion, Comment>();
  /** The target is connected (a disconnect counts only once it outlasts the current task) */
  #live = false;
  #theme: 'light' | 'dark' | null = null;
  #idObserver: MutationObserver | null = null;
  #recheckQueued = false;

  constructor(el: HTMLElement, mainRoot: ShadowRoot, cb: RegionHostCallbacks) {
    this.#el = el;
    this.#main = mainRoot;
    this.#cb = cb;
  }

  // ---------- Protocol (called by panels) ----------

  claim(client: PanelClient): void {
    const queue = this.#queue(client.region);
    if (queue.includes(client)) return;
    queue.push(client);
    this.#syncIdObserver();
    if (!this.#live || client.element.ownerDocument !== this.#el.ownerDocument) {
      client.update({ attached: false, empty: false, theme: null });
      return;
    }
    if (this.#holders.has(client.region)) {
      client.update({ attached: false, empty: false, theme: null });
      this.#warn({
        code: 'PANEL_REGION_TAKEN',
        message: `The "${client.region}" region is already hosted by another panel; this panel waits until it is released.`,
      });
      return;
    }
    this.#attach(client);
    this.#changed();
  }

  release(client: PanelClient): void {
    const queue = this.#queues.get(client.region);
    const i = queue ? queue.indexOf(client) : -1;
    if (!queue || i < 0) return;
    queue.splice(i, 1);
    this.#syncIdObserver();
    if (this.#holders.get(client.region) !== client) return;
    this.#holders.delete(client.region);
    const next = this.#live ? queue.find((c) => c.element.ownerDocument === this.#el.ownerDocument) : undefined;
    if (next) {
      // Straight from one panel to the next, never via home
      this.#attach(next);
    } else {
      this.#sendHome(client.region);
    }
    this.#cb.removeRoot(client.root);
    this.#changed();
  }

  attachStyles(root: ShadowRoot): void {
    this.#cb.attachStyles(root);
  }

  // ---------- Main element hooks ----------

  /** Regions currently hosted by a panel (canonical names, fixed order) */
  get detachedRegions(): PanelRegion[] {
    return PANEL_REGIONS.filter((r) => this.#holders.has(r));
  }

  isDetached(region: PanelRegion): boolean {
    return this.#holders.has(region);
  }

  /** End of every render: pushes emptiness and theme to the panels holding a region */
  syncAfterRender(theme: 'light' | 'dark' | null): void {
    this.#theme = theme;
    for (const [region, client] of this.#holders) {
      client.update({ attached: true, empty: this.#isEmpty(region), theme });
    }
  }

  connected(): void {
    this.#live = true;
    let changed = false;
    for (const region of PANEL_REGIONS) {
      if (this.#holders.has(region)) continue;
      const next = this.#queues.get(region)?.find((c) => c.element.ownerDocument === this.#el.ownerDocument);
      if (!next) continue;
      this.#attach(next);
      changed = true;
    }
    if (changed) this.#changed();
    // `for` panels may resolve elsewhere now (the comparison may have moved to another scope)
    this.#queueRecheck(true);
    const scope = this.#el.getRootNode() as Node & { [PANEL_SCOPE_COUNT_KEY]?: number };
    if ((scope[PANEL_SCOPE_COUNT_KEY] ?? 0) > 0) {
      scope.dispatchEvent(new Event('y11n-compare-connected'));
    }
  }

  /** Regions go home only if the comparison is still disconnected after this task (not a move) */
  disconnected(): void {
    queueMicrotask(() => {
      if (this.#el.isConnected || !this.#live) return;
      this.#live = false;
      if (this.#holders.size === 0) return;
      for (const [region, client] of [...this.#holders]) {
        this.#holders.delete(region);
        this.#sendHome(region);
        this.#cb.removeRoot(client.root);
        client.update({ attached: false, empty: false, theme: null });
      }
      this.#changed();
    });
  }

  /** Moved into another document: panels left behind lose their regions at once */
  adopted(): void {
    const doc = this.#el.ownerDocument;
    let changed = false;
    const stale: PanelClient[] = [];
    for (const queue of this.#queues.values()) {
      for (const client of [...queue]) {
        if (client.element.ownerDocument === doc) continue;
        queue.splice(queue.indexOf(client), 1);
        stale.push(client);
        if (this.#holders.get(client.region) === client) {
          this.#holders.delete(client.region);
          this.#sendHome(client.region);
          this.#cb.removeRoot(client.root);
          changed = true;
        }
        client.update({ attached: false, empty: false, theme: null });
      }
    }
    this.#syncIdObserver();
    if (changed) this.#changed();
    for (const client of stale) client.recheck();
  }

  /** `inspector-placement` changed: an in-place inspector moves to its new home */
  placeInspector(): void {
    if (this.#holders.has('inspector')) return;
    const node = this.#cb.getRegionElement('inspector');
    const { parent, ref } = this.#cb.getInspectorHome();
    const inPlace = node.parentNode === parent && (ref ? node.nextSibling === ref : parent.lastChild === node);
    if (!inPlace) this.#move(node, parent, ref);
  }

  // ---------- Internals ----------

  #queue(region: PanelRegion): PanelClient[] {
    let queue = this.#queues.get(region);
    if (!queue) {
      queue = [];
      this.#queues.set(region, queue);
    }
    return queue;
  }

  #attach(client: PanelClient): void {
    const { region } = client;
    const node = this.#cb.getRegionElement(region);
    this.#holders.set(region, client);
    this.#cb.attachStyles(client.root);
    this.#cb.addRoot(client.root);
    // Emptiness is known before the panel shows: never momentarily attached-but-empty and visible
    client.update({ attached: true, empty: this.#isEmpty(region), theme: this.#theme });
    if (region !== 'inspector' && !this.#placeholders.has(region) && node.parentNode) {
      const marker = node.ownerDocument.createComment(` y11n ${region} `);
      node.parentNode.insertBefore(marker, node);
      this.#placeholders.set(region, marker);
    }
    this.#move(node, client.frame, null);
  }

  #sendHome(region: PanelRegion): void {
    const node = this.#cb.getRegionElement(region);
    if (region === 'inspector') {
      const active = this.#cb.getActiveElement();
      this.#cb.onInspectorReturning(active !== null && node.contains(active));
      const { parent, ref } = this.#cb.getInspectorHome();
      this.#move(node, parent, ref);
      return;
    }
    const marker = this.#placeholders.get(region);
    this.#placeholders.delete(region);
    if (!marker?.parentNode) return;
    this.#move(node, marker.parentNode, marker);
    marker.remove();
  }

  #move(node: HTMLElement, parent: Node, ref: Node | null): void {
    moveRegion(node, parent, ref, this.#cb, this.#main);
  }

  #isEmpty(region: PanelRegion): boolean {
    return this.#cb.getRegionElement(region).hidden;
  }

  #changed(): void {
    this.#cb.onRegionsChanged(this.detachedRegions);
  }

  #warn(detail: PanelWarningDetail): void {
    this.#el.dispatchEvent(new CustomEvent('y11n-panel-warning', { detail, bubbles: true, composed: true }));
  }

  /** `for` panels re-resolve (after a reconnect, or when the comparison's `id` changes) */
  #queueRecheck(onlyViaFor: boolean): void {
    if (this.#recheckQueued) return;
    if (![...this.#queues.values()].some((q) => q.some((c) => !onlyViaFor || c.viaFor))) return;
    this.#recheckQueued = true;
    queueMicrotask(() => {
      this.#recheckQueued = false;
      for (const queue of [...this.#queues.values()]) {
        for (const client of [...queue]) if (client.viaFor) client.recheck();
      }
    });
  }

  /** Watches the comparison's `id` only while `for`-resolved panels claim a region */
  #syncIdObserver(): void {
    const needed = [...this.#queues.values()].some((q) => q.some((c) => c.viaFor));
    if (needed && !this.#idObserver && typeof MutationObserver !== 'undefined') {
      this.#idObserver = new MutationObserver(() => this.#queueRecheck(true));
      this.#idObserver.observe(this.#el, { attributes: true, attributeFilter: ['id'] });
    } else if (!needed && this.#idObserver) {
      this.#idObserver.disconnect();
      this.#idObserver = null;
    }
  }
}
