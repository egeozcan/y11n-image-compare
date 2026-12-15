/**
 * Type-checked against the built `dist/` typings by `scripts/check-dist.mjs` (not part of the root
 * tsconfig, so `pnpm typecheck` never depends on a build). Imports both entries by package name.
 */
import { defineY11nImageCompare, type CompareWarningDetail, type PanelRegion } from 'y11n-image-compare';
import { defineY11nComparePanel, Y11nComparePanel, type PanelWarningDetail } from 'y11n-image-compare/panel';

defineY11nImageCompare('x-compare');
defineY11nComparePanel('x-panel');

const panel = document.createElement('y11n-compare-panel');
const isPanel: Y11nComparePanel = panel;
const forId: string = panel.htmlFor;
const region: PanelRegion | null = panel.region;
const attached: boolean = isPanel.attached && !panel.empty;

const cmp = document.createElement('y11n-image-compare');
cmp.inspectorPlacement = 'start';
cmp.layout = 'fill';
const detached: PanelRegion[] = cmp.detachedRegions;

cmp.addEventListener('y11n-regions-change', (e) => {
  const list: PanelRegion[] = e.detail.detachedRegions;
  void list;
});

function describeWarning(code: CompareWarningDetail['code']): string {
  switch (code) {
    case 'MAX_IMAGES_EXCEEDED':
    case 'INVALID_WARP_QUAD':
    case 'IMAGE_LOAD_ERROR':
    case 'INVALID_IMAGE_INPUT':
    case 'INVALID_MODES':
    case 'CROSS_REALM_ADOPTION':
      return code;
    default: {
      const never: never = code;
      return never;
    }
  }
}

function describePanelWarning(code: PanelWarningDetail['code']): string {
  switch (code) {
    case 'PANEL_REGION_TAKEN':
    case 'INVALID_PANEL_REGION':
    case 'INVALID_PANEL_TARGET':
    case 'PANEL_PROTOCOL_MISMATCH':
      return code;
    default: {
      const never: never = code;
      return never;
    }
  }
}

panel.addEventListener('y11n-panel-warning', (e) => {
  describePanelWarning(e.detail.code);
});

export { attached, describeWarning, detached, forId, region };
