import { Y11nComparePanel } from './component/y11n-compare-panel';

export { Y11nComparePanel } from './component/y11n-compare-panel';
export type { PanelRegion, PanelWarningDetail, RegionsChangeDetail } from './component/panel-protocol';

export const PANEL_TAG_NAME = 'y11n-compare-panel';

/** Registers the panel element (under another tag name if given); does nothing if already defined */
export function defineY11nComparePanel(tagName: string = PANEL_TAG_NAME): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) {
    return;
  }
  if (tagName === PANEL_TAG_NAME) {
    customElements.define(PANEL_TAG_NAME, Y11nComparePanel);
    return;
  }
  // Distinct subclass allows registering alternate custom tag names without throwing NotSupportedError
  class Y11nComparePanelAlias extends Y11nComparePanel {}
  customElements.define(tagName, Y11nComparePanelAlias);
}

defineY11nComparePanel();

declare global {
  interface HTMLElementTagNameMap {
    'y11n-compare-panel': Y11nComparePanel;
  }
}
