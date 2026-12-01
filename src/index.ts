import { Y11nImageCompare } from './component/y11n-image-compare';

export { Y11nImageCompare } from './component/y11n-image-compare';
export {
  computeCssMatrix3d,
  computeHomography,
  createDefaultQuad,
  isValidConvexQuad,
} from './core/homography';
export {
  computeFadePairOpacities,
  computeFadeSequence,
  computeFitScale,
  computeImagePlacement,
  computeOnionAllLayerOpacities,
  computeReferenceDimensions,
  getAnchorFactors,
  screenToWorld,
  worldToScreen,
  zoomAndPanPinch,
  zoomAroundScreenPoint,
} from './core/math';
export type {
  AnchorPoint,
  CompareImageInput,
  CompareMode,
  CompareState,
  CompareWarningDetail,
  Dimensions,
  FadeScope,
  FitMode,
  FitReference,
  ImageLoadStatus,
  ImageOffset,
  ImagePlacement,
  OnionScope,
  Point2D,
  Quad,
  ResolvedImage,
  ThemeMode,
  ToggleScope,
  ViewportTransform,
  WarpCornerKey,
} from './types';
export { MAX_IMAGES, MAX_ZOOM, MIN_IMAGES, MIN_ZOOM } from './types';

export const TAG_NAME = 'y11n-image-compare';

export function defineY11nImageCompare(tagName: string = TAG_NAME): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, Y11nImageCompare);
  }
}

defineY11nImageCompare();

declare global {
  interface HTMLElementTagNameMap {
    'y11n-image-compare': Y11nImageCompare;
  }
}
