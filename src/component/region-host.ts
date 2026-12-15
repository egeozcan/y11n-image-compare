import { isVisiblyUsable } from '../core/dom-utils';
import { Y11N_CUSTOM_PROPERTIES } from './custom-properties';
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

/** Sets an attribute (`null` removes it), writing only when the value changes */
function setAttr(el: Element, name: string, value: string | null): void {
  if (el.getAttribute(name) === value) return;
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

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
      const refocus = (): boolean => {
        if (active.isConnected && isVisiblyUsable(active, mainRoot)) {
          active.focus({ preventScroll: true, focusVisible } as FocusOptions);
        }
        return io.getActiveElement() === active;
      };
      if (!refocus()) {
        // Into a panel whose container is not rendered yet (an app showing it right after the
        // move, in the same task): try again at the next frame before giving up on the control
        if (node.getRootNode() !== mainRoot && typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const doc = node.ownerDocument;
            if (io.getActiveElement() !== null || (doc.activeElement !== null && doc.activeElement !== doc.body)) return;
            if (!refocus()) io.focusFallback(node);
          });
        } else {
          // Nowhere to put it back (the destination is hidden): the first usable control
          io.focusFallback(node);
        }
      }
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
  /** The public custom properties a panel carries over from its target (read by the panel) */
  readonly customProperties = Y11N_CUSTOM_PROPERTIES;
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
  /** The comparison's accessible name, the prefix of detached regions' names */
  #label = 'Image comparison';
  /** Original `aria-label` of each region while it is detached (restored on release) */
  readonly #names = new Map<PanelRegion, string | null>();
  /** While a region is detached: the comparison's `hidden` / `inert`, and `dir` / `lang` in its tree scope */
  #observer: MutationObserver | null = null;
  #observing: Node | null = null;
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
    this.#syncObserver();
    if (!this.#live || client.element.ownerDocument !== this.#el.ownerDocument) {
      client.update({ attached: false, empty: false, theme: null });
      return;
    }
    if (this.#holders.has(client.region)) {
      client.update({ attached: false, empty: false, theme: null });
      // After the releases deferred in this task (a framework replacing the holding panel with an
      // identical one, in either order): warn only if this panel still waits then
      queueMicrotask(() =>
        queueMicrotask(() => {
          const queue = this.#queues.get(client.region);
          if (!queue?.includes(client) || this.#holders.get(client.region) === client) return;
          this.#warn({
            code: 'PANEL_REGION_TAKEN',
            message: `The "${client.region}" region is already hosted by another panel; this panel waits until it is released.`,
          });
        }),
      );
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
    this.#syncObserver();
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

  /**
   * End of every render: pushes emptiness and theme to the panels holding a region. Region names
   * are rewritten only when the label changed (never on ordinary renders: no re-announcement).
   */
  syncAfterRender(theme: 'light' | 'dark' | null, label: string): void {
    this.#theme = theme;
    if (label !== this.#label) {
      this.#label = label;
      for (const region of this.#holders.keys()) this.#name(region, true);
    }
    this.#push();
  }

  /** `refreshPanelStyles()`: panels recompute the custom properties they carry over */
  refreshStyles(): void {
    for (const client of this.#holders.values()) client.refreshStyles();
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
    // Moved within the task with regions kept: the tree scope (and so dir / lang) may differ
    this.#syncObserver();
    this.#mirror();
    // `for` panels may resolve elsewhere now (the comparison may have moved to another scope)
    this.#queueRecheck(true);
    this.#notifyScope();
  }

  /**
   * The comparison's `id` changed: panels waiting for that id (or resolved through `for` to the old
   * one) re-resolve
   */
  idChanged(): void {
    if (this.#el.isConnected) this.#notifyScope();
  }

  /** Tells the panels waiting or resolved through `for` in this tree scope to re-resolve */
  #notifyScope(): void {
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
    this.#syncObserver();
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
    this.#name(region, true);
    this.#mirror();
    client.frame.toggleAttribute('inert', this.#el.hasAttribute('inert'));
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
    this.#name(region, false);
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

  /** A hidden comparison empties every panel: no controls drive an invisible comparison */
  #isEmpty(region: PanelRegion): boolean {
    return this.#el.hasAttribute('hidden') || this.#cb.getRegionElement(region).hidden;
  }

  #push(): void {
    const inert = this.#el.hasAttribute('inert');
    for (const [region, client] of this.#holders) {
      client.frame.toggleAttribute('inert', inert);
      client.update({ attached: true, empty: this.#isEmpty(region), theme: this.#theme });
    }
  }

  /**
   * Only the outermost detached element is named after its comparison
   * ("Homepage redesign: Mode options"); the status bar, unnamed in place, becomes a named group
   */
  #name(region: PanelRegion, detached: boolean): void {
    const node = this.#cb.getRegionElement(region);
    const status = region === 'status-bar';
    if (detached) {
      if (!this.#names.has(region)) this.#names.set(region, node.getAttribute('aria-label'));
      setAttr(node, 'aria-label', `${this.#label}: ${this.#names.get(region) ?? 'Status'}`);
      if (status) setAttr(node, 'role', 'group');
    } else if (this.#names.has(region)) {
      setAttr(node, 'aria-label', this.#names.get(region)!);
      this.#names.delete(region);
      if (status) node.removeAttribute('role');
    }
  }

  /** Panel frames take the comparison's direction and language, not those of where they sit */
  #mirror(): void {
    if (this.#holders.size === 0) return;
    const dir = this.#el.ownerDocument.defaultView?.getComputedStyle(this.#el).direction || null;
    let lang: string | null = null;
    for (let n: Node | null = this.#el; n && lang === null; n = n.parentNode ?? (n as ShadowRoot).host ?? null) {
      if (n.nodeType === 1) lang = (n as Element).getAttribute('lang');
    }
    for (const client of this.#holders.values()) {
      setAttr(client.frame, 'dir', dir);
      setAttr(client.frame, 'lang', lang);
    }
  }

  #changed(): void {
    // IDREFs cannot cross shadow roots: Transform & Align controls the inspector only in one root
    const button = this.#cb.getRegionElement('view-controls').querySelector('[data-action="toggle-inspector"]');
    const together = !this.#holders.has('inspector') && !this.#holders.has('toolbar') && !this.#holders.has('view-controls');
    if (button) setAttr(button, 'aria-controls', together ? 'y11n-inspector' : null);
    this.#syncObserver();
    this.#cb.onRegionsChanged(this.detachedRegions);
  }

  #warn(detail: PanelWarningDetail): void {
    this.#el.dispatchEvent(new CustomEvent('y11n-panel-warning', { detail, bubbles: true, composed: true }));
  }

  /** `for` panels re-resolve (after a reconnect: the comparison may be in another scope now) */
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

  /**
   * One observer, only while a region is detached: the comparison's `hidden` / `inert`, and `dir` /
   * `lang` anywhere in its tree scope (its `id` comes through `idChanged`)
   */
  #syncObserver(): void {
    const want: Node | null = this.#holders.size > 0 ? this.#el.getRootNode() : null;
    if (want === this.#observing) return;
    this.#observer?.disconnect();
    this.#observer = null;
    this.#observing = want;
    if (!want || typeof MutationObserver === 'undefined') return;
    this.#observer = new MutationObserver((records) => {
      const names = new Set(records.map((r) => r.attributeName));
      if (names.has('dir') || names.has('lang')) this.#mirror();
      if (names.has('hidden') || names.has('inert')) this.#push();
    });
    this.#observer.observe(this.#el, { attributeFilter: ['hidden', 'inert'] });
    this.#observer.observe(want, { subtree: true, attributeFilter: ['dir', 'lang'] });
  }
}
