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

export function closestInShadow<T extends Element = HTMLElement>(
  shadow: ShadowRoot,
  target: EventTarget | null,
  selector: string,
): T | null {
  if (!isElementNode(target)) return null;
  const matched = target.closest<T>(selector);
  return matched && matched.getRootNode() === shadow ? matched : null;
}
