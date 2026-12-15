import { PANEL_BOOT_CSS } from './panel-boot-css';
import {
  PANEL_PROTOCOL,
  PANEL_SCOPE_COUNT_KEY,
  REGION_HOST_KEY,
  STYLE_RECOMPUTES_KEY,
  type PanelClient,
  type PanelPresentation,
  type PanelRegion,
  type PanelWarningDetail,
  type RegionHostProtocol,
} from './panel-protocol';

// This module must not import the comparison (controllers, styles, state): the panel entry is a
// separate bundle and talks to its target only through the protocol.

const REGIONS: readonly string[] = ['toolbar', 'mode-switcher', 'view-controls', 'controls', 'inspector', 'status-bar'];

/** The canonical region name (`status` is an alias of `status-bar`), or null if unknown */
function canonicalRegion(value: string | null): PanelRegion | null {
  const v = value?.trim().toLowerCase() ?? '';
  if (v === 'status') return 'status-bar';
  return REGIONS.includes(v) ? (v as PanelRegion) : null;
}

/** `inner` is `outer` or inside it, across shadow boundaries */
function composedContains(outer: Node, inner: Node): boolean {
  let node: Node | null = inner;
  while (node) {
    if (node === outer) return true;
    node = node.parentNode ?? (node as ShadowRoot).host ?? null;
  }
  return false;
}

/** The parent in the flat tree (where custom properties inherit from) */
function flatParent(node: Node): Node | null {
  return (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
}

/** The nearest element containing both nodes in the flat tree */
function commonAncestor(a: Node, b: Node): Element | null {
  const above = new Set<Node>();
  for (let n: Node | null = b; n; n = flatParent(n)) above.add(n);
  for (let n = flatParent(a); n; n = flatParent(n)) if (above.has(n) && n.nodeType === 1) return n as Element;
  return null;
}

const isThemeAttribute = (name: string | null): boolean =>
  name === 'class' || name === 'style' || name?.startsWith('data-') === true;

type ScopeRoot = Node & { [PANEL_SCOPE_COUNT_KEY]?: number };
type BrandedTarget = HTMLElement & { [REGION_HOST_KEY]?: RegionHostProtocol };

const bootSheets = new WeakMap<Document, CSSStyleSheet>();
const ownBootSheets = new WeakSet<CSSStyleSheet>();

/** Adopts the boot sheet (or a `<style>`, nonced from the panel, where sheets cannot be adopted) */
function attachBootStyles(root: ShadowRoot, host: Element): void {
  const doc = root.ownerDocument;
  const Ctor = doc.defaultView?.CSSStyleSheet;
  if (Ctor && 'replaceSync' in Ctor.prototype && 'adoptedStyleSheets' in root) {
    try {
      let sheet = bootSheets.get(doc);
      if (!sheet) {
        sheet = new Ctor();
        sheet.replaceSync(PANEL_BOOT_CSS);
        bootSheets.set(doc, sheet);
        ownBootSheets.add(sheet);
      }
      const existing = root.adoptedStyleSheets.filter((s) => !ownBootSheets.has(s));
      root.adoptedStyleSheets = [...existing, sheet];
      root.querySelector('style[data-y11n-panel-boot]')?.remove();
      return;
    } catch {
      // Fall through to the <style> fallback
    }
  }
  const nonce = host.getAttribute('nonce') ?? '';
  const old = root.querySelector<HTMLStyleElement>('style[data-y11n-panel-boot]');
  if (old && (old.getAttribute('nonce') ?? '') === nonce) return;
  old?.remove();
  const style = doc.createElement('style');
  style.setAttribute('data-y11n-panel-boot', '');
  if (nonce) {
    style.nonce = nonce;
    style.setAttribute('nonce', nonce);
  }
  style.textContent = PANEL_BOOT_CSS;
  // After the component styles a target may have prepended
  root.insertBefore(style, root.querySelector('.root'));
}

// SSR-safe base class so importing the package in Node/SSR never throws ReferenceError
const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as unknown as typeof HTMLElement);

interface Resolution {
  target: HTMLElement;
  host: RegionHostProtocol;
  region: PanelRegion;
  viaFor: boolean;
}

/**
 * `<y11n-compare-panel for="cmp" region="toolbar">`: hosts one region of a `<y11n-image-compare>`
 * anywhere in the page. The comparison moves its own region node into this element's shadow root
 * (controls, state and events stay the comparison's); the panel only resolves its target and
 * presents itself (`y11n-state`: `attached`, `empty`, `waiting`, `theme-light` / `theme-dark`).
 */
export class Y11nComparePanel extends BaseHTMLElement {
  public static readonly observedAttributes = ['for', 'region', 'inactive', 'hidden', 'nonce'] as const;

  readonly #shadow: ShadowRoot;
  readonly #frame: HTMLDivElement;
  readonly #internals: ElementInternals | null;
  /** Explicit `target` property (wins over `for`) */
  #targetRef: WeakRef<HTMLElement> | null = null;
  /** The current claim */
  #client: PanelClient | null = null;
  #claimTarget: WeakRef<HTMLElement> | null = null;
  #claimHost: WeakRef<RegionHostProtocol> | null = null;
  #presentation: PanelPresentation = { attached: false, empty: false, theme: null };
  /** Root node where this panel is counted and listens for comparisons connecting */
  #scope: ScopeRoot | null = null;
  #lastWarning = '';
  readonly #awaitingDefinition = new Set<string>();
  /** The target whose custom properties this panel carries over (while attached) */
  #styleTarget: HTMLElement | null = null;
  #styleDoc: Document | null = null;
  #styleObserver: MutationObserver | null = null;
  /** `:host { --y11n-…: … }` copied from the target, adopted after every other sheet */
  #styleCss = '';
  #styleSheet: CSSStyleSheet | null = null;
  /** See {@link STYLE_RECOMPUTES_KEY} */
  [STYLE_RECOMPUTES_KEY] = 0;

  /** Attached panels per document: `<html>` / `<body>` and media watchers exist only for them */
  static readonly #watchers = new Map<Document, { panels: Set<Y11nComparePanel>; stop: () => void }>();
  /** Panels whose carried-over properties are recomputed at the next frame (one per frame) */
  static readonly #dirty = new Set<Y11nComparePanel>();
  static #frameQueued = false;

  constructor() {
    super();
    // No attribute is written here: `document.createElement` must not throw
    this.#shadow = this.attachShadow({ mode: 'open' });
    this.#frame = this.ownerDocument.createElement('div');
    this.#frame.className = 'root panel';
    this.#frame.setAttribute('part', 'base');
    this.#shadow.append(this.#frame);
    attachBootStyles(this.#shadow, this);
    let internals: ElementInternals | null = null;
    try {
      internals = typeof this.attachInternals === 'function' ? this.attachInternals() : null;
    } catch {
      internals = null;
    }
    this.#internals = internals;
  }

  // ---------- Lifecycle ----------

  public connectedCallback(): void {
    this.#upgradeProperties();
    if (!this.hasAttribute('y11n-panel')) this.setAttribute('y11n-panel', '');
    this.#resolve();
  }

  public disconnectedCallback(): void {
    // A move (appendChild elsewhere, moveBefore) reconnects within the task: keep the region then
    queueMicrotask(() => {
      if (!this.isConnected) this.#resolve();
    });
  }

  public adoptedCallback(): void {
    // A constructed sheet belongs to its document: start over in the new one
    const old = this.#styleSheet;
    this.#styleSheet = null;
    this.#styleCss = '';
    try {
      if (old) this.#shadow.adoptedStyleSheets = this.#shadow.adoptedStyleSheets.filter((s) => s !== old);
    } catch {
      // Already dropped by the engine
    }
    attachBootStyles(this.#shadow, this);
    this.#resolve();
  }

  public attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (oldValue === newValue) return;
    if (name === 'nonce') {
      attachBootStyles(this.#shadow, this);
      this.#placeStyles();
      return;
    }
    if (this.isConnected) this.#resolve();
  }

  // ---------- Public API ----------

  /** The id of the comparison in this panel's tree scope (as on `<label>` / `<output>`) */
  public get htmlFor(): string {
    return this.getAttribute('for') ?? '';
  }
  public set htmlFor(value: string) {
    this.setAttribute('for', String(value));
  }

  /** The hosted region (canonical name: `status` reads as `status-bar`), or null if invalid */
  public get region(): PanelRegion | null {
    return canonicalRegion(this.getAttribute('region'));
  }
  public set region(value: PanelRegion | 'status' | null) {
    if (value === null) this.removeAttribute('region');
    else this.setAttribute('region', String(value));
  }

  /** An element reference to the comparison; wins over `for`. `null` goes back to `for`. */
  public get target(): HTMLElement | null {
    return this.#targetRef?.deref() ?? null;
  }
  public set target(value: HTMLElement | null) {
    this.#targetRef = value ? new WeakRef(value) : null;
    if (this.isConnected) this.#resolve();
  }

  /** An inactive panel releases (or never claims) its region and shows nothing */
  public get inactive(): boolean {
    return this.hasAttribute('inactive');
  }
  public set inactive(value: boolean) {
    this.toggleAttribute('inactive', Boolean(value));
  }

  /** The region is in this panel now */
  public get attached(): boolean {
    return this.#frame.firstElementChild !== null;
  }

  /** Attached, but nothing in the region is visible */
  public get empty(): boolean {
    return this.attached && this.#presentation.empty;
  }

  // ---------- Resolution ----------

  #upgradeProperties(): void {
    for (const prop of ['target', 'region', 'inactive', 'htmlFor'] as const) {
      if (Object.prototype.hasOwnProperty.call(this, prop)) {
        const value = (this as unknown as Record<string, unknown>)[prop];
        delete (this as unknown as Record<string, unknown>)[prop];
        (this as unknown as Record<string, unknown>)[prop] = value;
      }
    }
  }

  /** Whether this panel wants a region at all (connected, active, valid region) */
  #active(): boolean {
    return this.isConnected && !this.hasAttribute('inactive') && !this.hasAttribute('hidden');
  }

  #resolve(): void {
    const want = this.#active() ? this.#computeTarget() : null;
    const currentTarget = this.#claimTarget?.deref() ?? null;
    const same =
      want !== null &&
      this.#client !== null &&
      currentTarget === want.target &&
      this.#client.region === want.region &&
      this.#client.viaFor === want.viaFor;
    if (!same) {
      const client = this.#client;
      const host = this.#claimHost?.deref() ?? null;
      this.#client = null;
      this.#claimTarget = null;
      this.#claimHost = null;
      this.#presentation = { attached: false, empty: false, theme: null };
      if (client && host) host.release(client);
      if (want) {
        const next = this.#makeClient(want.region, want.viaFor);
        this.#client = next;
        this.#claimTarget = new WeakRef(want.target);
        this.#claimHost = new WeakRef(want.host);
        want.host.claim(next);
      }
    }
    this.#syncScope();
    this.#writeState();
  }

  #computeTarget(): Resolution | null {
    const rawRegion = this.getAttribute('region');
    const region = canonicalRegion(rawRegion);
    if (!region) {
      this.#warn(
        'INVALID_PANEL_REGION',
        `"${rawRegion ?? ''}" is not a region. Use one of: ${REGIONS.join(', ')} (or status).`,
      );
      return null;
    }
    let target: HTMLElement | null = this.target;
    let viaFor = false;
    if (!target) {
      const id = this.getAttribute('for');
      const root = this.getRootNode() as Node & { getElementById?: (id: string) => HTMLElement | null };
      target = id && typeof root.getElementById === 'function' ? root.getElementById(id) : null;
      viaFor = target !== null;
    }
    if (!target) {
      this.#lastWarning = '';
      return null;
    }
    const host = (target as BrandedTarget)[REGION_HOST_KEY];
    if (!host) {
      const name = target.localName;
      if (name.includes('-') && typeof customElements !== 'undefined' && !customElements.get(name)) {
        // Not defined yet: try again once it is
        if (!this.#awaitingDefinition.has(name)) {
          this.#awaitingDefinition.add(name);
          void customElements.whenDefined(name).then(() => {
            this.#awaitingDefinition.delete(name);
            if (this.isConnected) this.#resolve();
          });
        }
        return null;
      }
      this.#warn('INVALID_PANEL_TARGET', `<${name}> is not an image comparison.`);
      return null;
    }
    if (host.protocol !== PANEL_PROTOCOL) {
      this.#warn(
        'PANEL_PROTOCOL_MISMATCH',
        `The comparison speaks panel protocol ${String(host.protocol)}, this panel ${PANEL_PROTOCOL}: load matching versions of the comparison and panel modules.`,
      );
      return null;
    }
    if (target.ownerDocument !== this.ownerDocument) {
      this.#warn('INVALID_PANEL_TARGET', 'The comparison is in another document.');
      return null;
    }
    if (composedContains(target, this)) {
      this.#warn('INVALID_PANEL_TARGET', 'A panel cannot be placed inside its comparison.');
      return null;
    }
    if (composedContains(this, target)) {
      this.#warn('INVALID_PANEL_TARGET', 'The comparison cannot be placed inside its panel.');
      return null;
    }
    this.#lastWarning = '';
    return { target, host, region, viaFor };
  }

  #makeClient(region: PanelRegion, viaFor: boolean): PanelClient {
    const client: PanelClient = {
      element: this,
      root: this.#shadow,
      frame: this.#frame,
      region,
      viaFor,
      update: (presentation) => {
        if (this.#client !== client) return;
        this.#presentation = presentation;
        this.#syncScope();
        this.#writeState();
      },
      recheck: () => {
        if (this.#client === client) this.#resolve();
      },
      refreshStyles: () => {
        if (this.#client === client) this.#refreshStyles();
      },
    };
    return client;
  }

  /**
   * While waiting or resolved through `for`, the panel is counted on its root node and hears about
   * comparisons connecting there (`y11n-compare-connected`)
   */
  #syncScope(): void {
    const attachedDirectly = this.#client !== null && this.#presentation.attached && !this.#client.viaFor;
    const want = this.#active() && !attachedDirectly ? (this.getRootNode() as ScopeRoot) : null;
    if (want === this.#scope) return;
    const old = this.#scope;
    if (old) {
      old.removeEventListener('y11n-compare-connected', this.#onCompareConnected);
      old[PANEL_SCOPE_COUNT_KEY] = Math.max(0, (old[PANEL_SCOPE_COUNT_KEY] ?? 1) - 1);
    }
    if (want) {
      want.addEventListener('y11n-compare-connected', this.#onCompareConnected);
      want[PANEL_SCOPE_COUNT_KEY] = (want[PANEL_SCOPE_COUNT_KEY] ?? 0) + 1;
    }
    this.#scope = want;
  }

  readonly #onCompareConnected = (): void => {
    if (this.isConnected) this.#resolve();
  };

  #writeState(): void {
    this.#watchStyles();
    if (!this.isConnected && !this.hasAttribute('y11n-state')) return;
    const attached = this.#client !== null && this.#presentation.attached;
    const tokens: string[] = [];
    if (attached) {
      tokens.push('attached');
      if (this.#presentation.empty) tokens.push('empty');
      if (this.#presentation.theme) tokens.push(`theme-${this.#presentation.theme}`);
    } else if (this.#active()) {
      tokens.push('waiting');
    }
    const value = tokens.join(' ');
    if (this.getAttribute('y11n-state') !== value) this.setAttribute('y11n-state', value);
    const states = this.#internals?.states;
    if (states) {
      for (const name of ['attached', 'empty', 'waiting']) {
        try {
          if (tokens.includes(name)) states.add(name);
          else states.delete(name);
        } catch {
          // Chrome 90–124 accept only dashed names; the attribute still drives styling
        }
      }
    }
  }

  // ---------- Custom properties carried over from the target ----------

  /**
   * While attached, the `--y11n-*` values set on the target (or between it and the nearest
   * ancestor it shares with this panel) are copied into a `:host` rule: it beats the component's
   * defaults and loses to any author rule on the panel. Inherited values (set on a common
   * ancestor) are not copied: they reach the panel anyway and stay live.
   */
  #watchStyles(): void {
    const target = this.#client && this.#presentation.attached ? (this.#claimTarget?.deref() ?? null) : null;
    if (target === this.#styleTarget) return;
    this.#styleObserver?.disconnect();
    this.#styleObserver = null;
    const doc = this.#styleDoc;
    const watcher = doc ? Y11nComparePanel.#watchers.get(doc) : undefined;
    if (watcher) {
      watcher.panels.delete(this);
      if (watcher.panels.size === 0) {
        watcher.stop();
        Y11nComparePanel.#watchers.delete(doc!);
      }
    }
    this.#styleTarget = target;
    this.#styleDoc = null;
    if (!target) {
      this.#writeStyles('');
      return;
    }
    if (typeof MutationObserver !== 'undefined') {
      this.#styleObserver = new MutationObserver(() => Y11nComparePanel.#schedule([this]));
      this.#styleObserver.observe(target, { attributeFilter: ['theme', 'style', 'class'] });
      this.#styleDoc = this.ownerDocument;
      Y11nComparePanel.#watch(this);
    }
    this.#refreshStyles();
  }

  /** `<html>` / `<body>` class, style and data-* changes, colour-scheme and contrast preferences */
  static #watch(panel: Y11nComparePanel): void {
    const doc = panel.ownerDocument;
    let watcher = Y11nComparePanel.#watchers.get(doc);
    if (!watcher) {
      const panels = new Set<Y11nComparePanel>();
      const schedule = (): void => Y11nComparePanel.#schedule(panels);
      const observer = new MutationObserver((records) => {
        if (records.some((r) => isThemeAttribute(r.attributeName))) schedule();
      });
      for (const el of [doc.documentElement, doc.body]) if (el) observer.observe(el, { attributes: true });
      const win = doc.defaultView;
      const queries =
        typeof win?.matchMedia === 'function'
          ? ['(prefers-color-scheme: dark)', '(prefers-contrast: no-preference)'].map((q) => win.matchMedia(q))
          : [];
      for (const q of queries) q.addEventListener?.('change', schedule);
      watcher = {
        panels,
        stop: () => {
          observer.disconnect();
          for (const q of queries) q.removeEventListener?.('change', schedule);
        },
      };
      Y11nComparePanel.#watchers.set(doc, watcher);
    }
    watcher.panels.add(panel);
  }

  /** Coalesces recomputes to one per animation frame */
  static #schedule(panels: Iterable<Y11nComparePanel>): void {
    for (const panel of panels) Y11nComparePanel.#dirty.add(panel);
    if (Y11nComparePanel.#frameQueued) return;
    Y11nComparePanel.#frameQueued = true;
    const run = (): void => {
      Y11nComparePanel.#frameQueued = false;
      const list = [...Y11nComparePanel.#dirty];
      Y11nComparePanel.#dirty.clear();
      for (const panel of list) panel.#refreshStyles();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 16);
  }

  #refreshStyles(): void {
    const target = this.#styleTarget;
    const names = this.#claimHost?.deref()?.customProperties;
    const win = this.ownerDocument.defaultView;
    if (!target || !names || !win || !this.isConnected) return;
    this[STYLE_RECOMPUTES_KEY] += 1;
    const ancestor = commonAncestor(target, this);
    const own = win.getComputedStyle(target);
    const shared = ancestor ? win.getComputedStyle(ancestor) : null;
    let css = '';
    for (const name of names) {
      const value = own.getPropertyValue(name).trim();
      if (value && value !== (shared?.getPropertyValue(name).trim() ?? '')) css += `${name}:${value};`;
    }
    this.#writeStyles(css && `:host{${css}}`);
  }

  #writeStyles(css: string): void {
    if (css === this.#styleCss) return;
    this.#styleCss = css;
    const root = this.#shadow;
    const Ctor = this.ownerDocument.defaultView?.CSSStyleSheet;
    if (Ctor && 'replaceSync' in Ctor.prototype && 'adoptedStyleSheets' in root) {
      try {
        this.#styleSheet ??= new Ctor();
        this.#styleSheet.replaceSync(css);
        this.#placeStyles();
        return;
      } catch {
        this.#styleSheet = null;
      }
    }
    let style = root.querySelector<HTMLStyleElement>('style[data-y11n-panel-theme]');
    if (!css) {
      style?.remove();
      return;
    }
    if (!style) {
      style = this.ownerDocument.createElement('style');
      style.setAttribute('data-y11n-panel-theme', '');
      const target = this.#styleTarget as (HTMLElement & { nonce?: string }) | null;
      const nonce = this.nonce || this.getAttribute('nonce') || target?.nonce || target?.getAttribute('nonce');
      if (nonce) style.nonce = nonce;
      root.append(style);
    }
    style.textContent = css;
    this.#placeStyles();
  }

  /** The carried-over sheet comes last (after the component, boot and any re-attached sheet) */
  #placeStyles(): void {
    const root = this.#shadow;
    const sheet = this.#styleSheet;
    if (sheet && 'adoptedStyleSheets' in root) {
      const others = root.adoptedStyleSheets.filter((s) => s !== sheet);
      const next = this.#styleCss ? [...others, sheet] : others;
      if (next.some((s, i) => root.adoptedStyleSheets[i] !== s) || next.length !== root.adoptedStyleSheets.length) {
        root.adoptedStyleSheets = next;
      }
      return;
    }
    const style = root.querySelector('style[data-y11n-panel-theme]');
    if (style && root.lastChild !== style) root.append(style);
  }

  #warn(code: Exclude<PanelWarningDetail['code'], 'PANEL_REGION_TAKEN'>, message: string): void {
    const key = `${code}|${message}`;
    if (key === this.#lastWarning) return;
    this.#lastWarning = key;
    this.dispatchEvent(
      new CustomEvent('y11n-panel-warning', {
        detail: { code, message } satisfies PanelWarningDetail,
        bubbles: true,
        composed: true,
      }),
    );
  }
}
