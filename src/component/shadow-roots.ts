/**
 * The component's main shadow root plus the shadow roots that currently host one of its regions
 * (a region moved into a panel). Focus checks, delegated clicks and part syncing consult every
 * root. With nothing hosted elsewhere this behaves exactly like the main root alone.
 */
export class ShadowRoots {
  readonly main: ShadowRoot;
  readonly #hosted: ShadowRoot[] = [];
  readonly #onAdd: (root: ShadowRoot) => void;
  readonly #onRemove: (root: ShadowRoot) => void;

  constructor(
    main: ShadowRoot,
    hooks: { onAdd?: (root: ShadowRoot) => void; onRemove?: (root: ShadowRoot) => void } = {},
  ) {
    this.main = main;
    this.#onAdd = hooks.onAdd ?? (() => {});
    this.#onRemove = hooks.onRemove ?? (() => {});
  }

  /** Roots hosting a region, in registration order (the main root is never listed) */
  get hosted(): readonly ShadowRoot[] {
    return this.#hosted;
  }

  /** The main root first, then the hosted roots */
  all(): ShadowRoot[] {
    return [this.main, ...this.#hosted];
  }

  add(root: ShadowRoot): void {
    if (root === this.main || this.#hosted.includes(root)) return;
    this.#hosted.push(root);
    this.#onAdd(root);
  }

  remove(root: ShadowRoot): void {
    const i = this.#hosted.indexOf(root);
    if (i < 0) return;
    this.#hosted.splice(i, 1);
    this.#onRemove(root);
  }

  /** The focused element when it is in the main root or in a root hosting a region, else null */
  getActiveElement(): Element | null {
    const active = this.main.activeElement;
    if (active !== null) return active;
    for (const root of this.#hosted) {
      const hostedActive = root.activeElement;
      if (hostedActive !== null) return hostedActive;
    }
    return null;
  }
}
