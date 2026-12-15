import { Y11nImageCompare } from './component/y11n-image-compare';

export { COMPONENT_CSS } from './component/styles';
export { Y11nImageCompare } from './component/y11n-image-compare';
export {
  computeCssMatrix3d,
  computeHomography,
  createDefaultQuad,
  invertHomography3x3,
  isValidConvexQuad,
  parseCssMatrix3d,
  projectPoint,
} from './core/homography';
export {
  clampPan,
  computeContentBounds,
  computeFadePairOpacities,
  computeFadeSequence,
  computeFitScale,
  computeImagePlacement,
  computeOnionAllLayerOpacities,
  computeReferenceDimensions,
  getAnchorFactors,
  getVisibleImageIndices,
  screenToWorld,
  worldToScreen,
  zoomAndPanPinch,
  zoomAroundScreenPoint,
} from './core/math';
export type {
  AnchorPoint,
  Bounds2D,
  CompareFeature,
  CompareImageInput,
  CompareMode,
  CompareState,
  CompareWarningDetail,
  DiffChangeDetail,
  DiffRegionSummary,
  DiffUnavailableReason,
  Dimensions,
  FadeScope,
  FitMode,
  FitReference,
  ImageLoadStatus,
  ImageOffset,
  ImagePlacement,
  InspectorPlacement,
  LayoutMode,
  OffsetFieldError,
  OnionScope,
  PanelRegion,
  PanelWarningDetail,
  Point2D,
  Quad,
  RegionsChangeDetail,
  ResolvedImage,
  SelectionChangeDetail,
  ThemeMode,
  ToggleScope,
  ViewportTransform,
  WarpCornerKey,
  WarpFieldError,
} from './types';
export {
  FEATURES,
  MAX_IMAGES,
  MAX_OFFSET,
  MAX_WARP_COORD,
  MAX_ZOOM,
  MIN_IMAGES,
  MIN_OFFSET,
  MIN_ZOOM,
} from './types';

export const TAG_NAME = 'y11n-image-compare';

export function defineY11nImageCompare(tagName: string = TAG_NAME): void {
  if (typeof customElements === 'undefined' || customElements.get(tagName)) {
    return;
  }
  if (tagName === TAG_NAME && !customElements.get(TAG_NAME)) {
    customElements.define(TAG_NAME, Y11nImageCompare);
    return;
  }
  // Distinct subclass allows registering alternate custom tag names without throwing NotSupportedError
  class Y11nImageCompareAlias extends Y11nImageCompare {}
  customElements.define(tagName, Y11nImageCompareAlias);
}

defineY11nImageCompare();

declare global {
  interface HTMLElementTagNameMap {
    'y11n-image-compare': Y11nImageCompare;
  }
  interface HTMLElementEventMap {
    'y11n-diff-change': CustomEvent<import('./types').DiffChangeDetail>;
    'y11n-selection-change': CustomEvent<import('./types').SelectionChangeDetail>;
    'y11n-regions-change': CustomEvent<import('./types').RegionsChangeDetail>;
    'y11n-panel-warning': CustomEvent<import('./types').PanelWarningDetail>;
  }
}
