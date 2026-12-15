/**
 * Realm-neutral DOM helpers so event delegation and focus checks continue working
 * after a component is adopted into a same-origin <iframe> (different Window/Element constructors).
 */

export function isElementNode(node: unknown): node is Element {
  return typeof node === 'object' && node !== null && (node as Node).nodeType === 1;
}

export function isHtmlButton(node: unknown): node is HTMLButtonElement {
  return isElementNode(node) && node.localName === 'button';
}

export function isShadowElement(shadow: ShadowRoot, node: unknown): node is HTMLElement {
  return isElementNode(node) && node.getRootNode() === shadow;
}

/**
 * `target.closest(selector)`, accepted only inside the given shadow root(s): the main root and any
 * root hosting one of the component's regions.
 */
export function closestInShadow<T extends Element = HTMLElement>(
  roots: ShadowRoot | readonly ShadowRoot[],
  target: EventTarget | null,
  selector: string,
): T | null {
  if (!isElementNode(target)) return null;
  const matched = target.closest<T>(selector);
  if (!matched) return null;
  const root = matched.getRootNode();
  const accepted = Array.isArray(roots) ? (roots as readonly Node[]).includes(root) : root === roots;
  return accepted ? matched : null;
}

/**
 * Whether a programmatic focus target can be seen and used. In the main shadow root this is the
 * in-place rule (no `[hidden]` ancestor); a region hosted in another root can also be hidden by
 * the app's own CSS, which the component cannot see, so there the element must be rendered too.
 */
export function isVisiblyUsable(el: Element, mainRoot: ShadowRoot): boolean {
  if (el.closest('[hidden]') !== null) return false;
  if (el.getRootNode() === mainRoot) return true;
  if (typeof el.checkVisibility === 'function') return el.checkVisibility();
  return el.getClientRects().length > 0;
}

function readParts(el: Element): string[] {
  return (el.getAttribute('part') ?? '').split(/\s+/).filter(Boolean);
}

/** Adds CSS Shadow Parts names to an element (keeps existing names, no duplicates). */
export function addPart(el: Element, ...names: string[]): void {
  const parts = readParts(el);
  let changed = false;
  for (const name of names) {
    if (!parts.includes(name)) {
      parts.push(name);
      changed = true;
    }
  }
  if (changed) el.setAttribute('part', parts.join(' '));
}

/** Adds or removes one part name; writes the attribute only when membership actually changes. */
export function togglePart(el: Element, name: string, on: boolean): void {
  const parts = readParts(el);
  const has = parts.includes(name);
  if (has === on) return;
  el.setAttribute('part', (on ? [...parts, name] : parts.filter((p) => p !== name)).join(' '));
}

/**
 * `::part()` cannot be combined with attribute selectors, so ARIA toggle state is mirrored into
 * part names: `pressed` for `aria-pressed="true"` and `expanded` for `aria-expanded="true"`.
 * Only elements that already expose a part are touched.
 */
export function syncStateParts(root: ParentNode): void {
  for (const el of root.querySelectorAll('[part][aria-pressed]')) {
    togglePart(el, 'pressed', el.getAttribute('aria-pressed') === 'true');
  }
  for (const el of root.querySelectorAll('[part][aria-expanded]')) {
    togglePart(el, 'expanded', el.getAttribute('aria-expanded') === 'true');
  }
}
