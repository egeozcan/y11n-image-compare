import { createDefaultQuad } from '../core/homography';
import {
  computeFadePairOpacities,
  computeFadeSequence,
  computeFitScale,
  computeImagePlacement,
  computeOnionAllLayerOpacities,
  computeReferenceDimensions,
  worldToScreen,
} from '../core/math';
import { canCompare, getImageOffset, getImageWarp, hasDimensionMismatch } from '../core/state';
import type {
  CompareState,
  Dimensions,
  Point2D,
  Quad,
  ResolvedImage,
  WarpCornerKey,
} from '../types';

const CORNER_KEYS: readonly WarpCornerKey[] = ['tl', 'tr', 'br', 'bl'];
const CORNER_NAMES: Record<WarpCornerKey, string> = {
  tl: 'Top-left',
  tr: 'Top-right',
  br: 'Bottom-right',
  bl: 'Bottom-left',
};

export interface StageRendererCallbacks {
  onImageLoad: (index: number, width: number, height: number) => void;
  onImageError: (index: number) => void;
  onRetryImage: (index: number) => void;
  onSetBaseImage: (index: number) => void;
}

interface PaneRecord {
  root: HTMLDivElement;
  headerIndex: HTMLSpanElement;
  headerName: HTMLSpanElement;
  headerDims: HTMLSpanElement;
  setBaseBtn: HTMLButtonElement;
  viewport: HTMLDivElement;
  camera: HTMLDivElement;
  refFrame: HTMLDivElement;
  layer: HTMLDivElement;
  img: HTMLImageElement;
  errorCard: HTMLDivElement;
  errorText: HTMLSpanElement;
  retryBtn: HTMLButtonElement;
  crosshairX: HTMLDivElement;
  crosshairY: HTMLDivElement;
  currentSrcKey: string;
}

interface OverlayLayerRecord {
  layer: HTMLDivElement;
  img: HTMLImageElement;
  currentSrcKey: string;
}

export class StageRenderer {
  private readonly shadow: ShadowRoot;
  private readonly callbacks: StageRendererCallbacks;

  private readonly stageShell: HTMLDivElement;
  private readonly stageViewport: HTMLDivElement;
  private readonly stageInstructions: HTMLParagraphElement;
  private readonly emptyState: HTMLDivElement;
  private readonly sbsGrid: HTMLDivElement;
  private readonly overlayCanvas: HTMLDivElement;
  private readonly stageBadge: HTMLDivElement;
  private readonly warpOverlay: HTMLDivElement;
  private readonly warpPolyOuter: SVGPolygonElement;
  private readonly warpPolyInner: SVGPolygonElement;
  private readonly warpHandles: Record<WarpCornerKey, HTMLButtonElement>;

  // Persistent DOM pools to avoid recreating <img> nodes or losing focus
  private readonly sbsPanes: PaneRecord[] = [];
  private overlayCamera: HTMLDivElement | null = null;
  private overlayRefFrame: HTMLDivElement | null = null;
  private readonly overlayLayers: OverlayLayerRecord[] = [];
  private overlayErrorCard: HTMLDivElement | null = null;
  private overlayErrorText: HTMLSpanElement | null = null;
  private overlayRetryBtn: HTMLButtonElement | null = null;
  private overlayErrorTargetIndex = -1;

  constructor(shadow: ShadowRoot, callbacks: StageRendererCallbacks) {
    this.shadow = shadow;
    this.callbacks = callbacks;

    this.stageShell = shadow.querySelector('.stage-shell')!;
    this.stageViewport = shadow.querySelector('[data-ref="stage-viewport"]')!;
    this.stageInstructions = shadow.querySelector('#y11n-stage-instructions')!;
    this.emptyState = shadow.querySelector('[data-ref="empty-state"]')!;
    this.sbsGrid = shadow.querySelector('[data-ref="sbs-grid"]')!;
    this.overlayCanvas = shadow.querySelector('[data-ref="overlay-canvas"]')!;
    this.stageBadge = shadow.querySelector('[data-ref="stage-badge"]')!;
    this.warpOverlay = shadow.querySelector('[data-ref="warp-overlay"]')!;
    this.warpPolyOuter = shadow.querySelector('[data-ref="warp-poly-outer"]')!;
    this.warpPolyInner = shadow.querySelector('[data-ref="warp-poly-inner"]')!;
    this.warpHandles = {
      tl: shadow.querySelector('.warp-handle[data-corner="tl"]')!,
      tr: shadow.querySelector('.warp-handle[data-corner="tr"]')!,
      br: shadow.querySelector('.warp-handle[data-corner="br"]')!,
      bl: shadow.querySelector('.warp-handle[data-corner="bl"]')!,
    };

    this.initOverlayScaffold();
  }

  private initOverlayScaffold(): void {
    this.overlayCamera = document.createElement('div');
    this.overlayCamera.className = 'camera-world';

    this.overlayRefFrame = document.createElement('div');
    this.overlayRefFrame.className = 'ref-frame';

    this.overlayCamera.append(this.overlayRefFrame);
    this.overlayCanvas.append(this.overlayCamera);

    this.overlayErrorCard = document.createElement('div');
    this.overlayErrorCard.className = 'error-card';
    this.overlayErrorCard.hidden = true;

    this.overlayErrorText = document.createElement('span');
    this.overlayRetryBtn = document.createElement('button');
    this.overlayRetryBtn.type = 'button';
    this.overlayRetryBtn.className = 'btn btn-compact';
    this.overlayRetryBtn.textContent = 'Retry';
    this.overlayRetryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.overlayErrorTargetIndex >= 0) {
        if (this.shadow.activeElement === this.overlayRetryBtn) {
          this.stageViewport.focus();
        }
        this.callbacks.onRetryImage(this.overlayErrorTargetIndex);
      }
    });

    this.overlayErrorCard.append(this.overlayErrorText, this.overlayRetryBtn);
    this.overlayCanvas.append(this.overlayErrorCard);
  }

  public getStageViewport(): HTMLDivElement {
    return this.stageViewport;
  }

  public getStageShell(): HTMLDivElement {
    return this.stageShell;
  }

  public getPaneViewport(index: number): HTMLDivElement | null {
    return this.sbsPanes[index]?.viewport ?? null;
  }

  /**
   * Returns the rendered HTMLImageElement for a given image index (from active view pool)
   * for natural dimension queries or optional CORS-safe diff metrics.
   */
  public getRenderedImageElement(index: number, mode: CompareState['mode']): HTMLImageElement | null {
    if (mode === 'side-by-side') {
      return this.sbsPanes[index]?.img ?? null;
    }
    return this.overlayLayers[index]?.img ?? null;
  }

  /**
   * Measures the active CSS viewport box for camera math and warp projection.
   * Uses a safe fallback (640x420) when layout dimensions are 0 (e.g. happy-dom).
   */
  public getViewportDimensions(state: CompareState, paneIndex?: number): Dimensions {
    let targetEl: HTMLElement = this.stageViewport;
    if (state.mode === 'side-by-side') {
      const idx = paneIndex ?? state.activeIndex;
      const paneVp = this.sbsPanes[idx]?.viewport ?? this.sbsPanes[0]?.viewport;
      if (paneVp) targetEl = paneVp;
    }
    const rect = targetEl.getBoundingClientRect();
    return {
      width: rect.width > 10 ? rect.width : 640,
      height: rect.height > 10 ? rect.height : 420,
    };
  }

  /**
   * Returns the effective scale for the current mode and viewport.
   */
  public getEffectiveScale(state: CompareState, paneIndex?: number): number {
    const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
    const vp = this.getViewportDimensions(state, paneIndex);
    return state.isFit ? computeFitScale(vp, ref) : state.zoom;
  }

  public render(state: CompareState): void {
    const active = canCompare(state);
    this.stageViewport.classList.toggle('is-crisp', state.crispPixels);
    this.stageViewport.classList.toggle('is-toggle-cursor', active && state.mode === 'toggle');
    this.stageViewport.classList.toggle('is-pannable', active && state.mode !== 'toggle');
    this.stageViewport.classList.toggle('is-zoomed', active && !state.isFit);

    if (active) {
      if (!this.stageViewport.hasAttribute('tabindex')) {
        this.stageViewport.setAttribute('tabindex', '0');
      }
      this.stageViewport.setAttribute('aria-roledescription', 'interactive image viewport');
      this.stageViewport.setAttribute('aria-describedby', 'y11n-stage-instructions');
      this.stageInstructions.textContent = state.shortcutsEnabled
        ? 'Interactive comparison viewport. When focused, use arrow keys to pan, plus and minus to zoom, 0 to reset view, 1 through 6 to select images, and Space or Enter in Toggle mode to switch images. Single-pointer pan and alignment buttons are available in Transform and Align.'
        : 'Interactive comparison viewport. When focused, use arrow keys to pan and Space or Enter in Toggle mode to switch images. Single-character shortcuts are currently disabled. Single-pointer pan and alignment buttons are available in Transform and Align.';
    } else {
      this.stageViewport.removeAttribute('tabindex');
      this.stageViewport.removeAttribute('aria-roledescription');
      this.stageViewport.removeAttribute('aria-describedby');
    }

    if (!active) {
      this.renderEmptyState(state);
      this.sbsGrid.hidden = true;
      this.overlayCanvas.hidden = true;
      this.stageBadge.hidden = true;
      this.warpOverlay.hidden = true;
      return;
    }

    this.emptyState.hidden = true;

    const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);

    if (state.mode === 'side-by-side') {
      this.sbsGrid.hidden = false;
      this.overlayCanvas.hidden = true;
      this.stageBadge.hidden = true;
      this.renderSideBySide(state, ref);
    } else {
      this.sbsGrid.hidden = true;
      this.overlayCanvas.hidden = false;
      this.renderOverlayMode(state, ref);
    }

    this.renderWarpOverlay(state, ref);
  }

  /** Fast path for synced crosshair updates during pointermove without full layout/homography re-render. */
  public renderCrosshair(state: CompareState): void {
    if (state.mode !== 'side-by-side' || !canCompare(state)) return;
    const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
    const count = state.images.length;
    for (let i = 0; i < count; i++) {
      const pane = this.sbsPanes[i];
      if (!pane) continue;
      if (state.syncCrosshair && state.crosshairWorld) {
        const vp = this.getViewportDimensions(state, i);
        const scale = state.isFit ? computeFitScale(vp, ref) : state.zoom;
        const pt = worldToScreen(state.crosshairWorld, vp, ref, state.panX, state.panY, scale);
        const inside = pt.x >= 0 && pt.x <= vp.width && pt.y >= 0 && pt.y <= vp.height;
        pane.crosshairX.hidden = !inside;
        pane.crosshairY.hidden = !inside;
        if (inside) {
          pane.crosshairX.style.top = `${pt.y}px`;
          pane.crosshairY.style.left = `${pt.x}px`;
        }
      } else {
        pane.crosshairX.hidden = true;
        pane.crosshairY.hidden = true;
      }
    }
  }

  private renderEmptyState(state: CompareState): void {
    this.emptyState.hidden = false;
    const count = state.images.length;
    const single = state.images[0];

    // Update empty state surgically without wiping if message matches
    const key = `${count}:${single?.src ?? ''}:${single?.alt ?? ''}:${single?.status ?? ''}`;
    if (this.emptyState.dataset['renderKey'] === key) {
      return;
    }
    this.emptyState.dataset['renderKey'] = key;
    this.emptyState.replaceChildren();

    const heading = document.createElement('strong');
    const detail = document.createElement('p');
    detail.style.margin = '0';

    if (count === 0) {
      heading.textContent = 'No images to compare';
      detail.textContent =
        'Add 2 to 6 <img> elements inside <y11n-image-compare> or set the .images property.';
      this.emptyState.append(heading, detail);
    } else if (single) {
      heading.textContent = 'Add at least 1 more image to compare';
      detail.textContent = `1 image loaded (${single.label}). Supports 2 to 6 images.`;
      const preview = document.createElement('img');
      preview.className = 'single-preview';
      preview.addEventListener('load', () => {
        if (preview.naturalWidth > 0 && preview.naturalHeight > 0) {
          this.callbacks.onImageLoad(0, preview.naturalWidth, preview.naturalHeight);
        }
      });
      preview.addEventListener('error', () => {
        this.callbacks.onImageError(0);
      });
      this.applyImageAttributes(preview, single);
      this.emptyState.append(heading, detail, preview);
    }
  }

  private ensureSideBySidePanes(count: number): void {
    while (this.sbsPanes.length < count) {
      const idx = this.sbsPanes.length;
      const pane = this.createPaneRecord(idx);
      this.sbsPanes.push(pane);
      this.sbsGrid.append(pane.root);
    }
    for (let i = 0; i < this.sbsPanes.length; i++) {
      this.sbsPanes[i]!.root.hidden = i >= count;
    }
  }

  private createPaneRecord(index: number): PaneRecord {
    const root = document.createElement('div');
    root.className = 'sbs-pane';
    root.dataset['paneIndex'] = String(index);

    const header = document.createElement('div');
    header.className = 'sbs-pane-header';

    const title = document.createElement('div');
    title.className = 'sbs-pane-title';
    const headerIndex = document.createElement('span');
    headerIndex.className = 'chip-index tabular';
    headerIndex.textContent = String(index + 1);
    const headerName = document.createElement('span');
    headerName.className = 'sbs-pane-name';
    title.append(headerIndex, headerName);

    const meta = document.createElement('div');
    meta.className = 'sbs-pane-meta';
    const headerDims = document.createElement('span');
    headerDims.className = 'tabular';
    const setBaseBtn = document.createElement('button');
    setBaseBtn.type = 'button';
    setBaseBtn.className = 'btn btn-compact';
    setBaseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSetBaseImage(index);
    });
    meta.append(headerDims, setBaseBtn);
    header.append(title, meta);

    const viewport = document.createElement('div');
    viewport.className = 'sbs-pane-viewport';
    viewport.dataset['paneIndex'] = String(index);

    const camera = document.createElement('div');
    camera.className = 'camera-world';

    const refFrame = document.createElement('div');
    refFrame.className = 'ref-frame';

    const layer = document.createElement('div');
    layer.className = 'stage-layer';

    const img = document.createElement('img');
    img.decoding = 'async';
    img.addEventListener('load', () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        this.callbacks.onImageLoad(index, img.naturalWidth, img.naturalHeight);
      }
    });
    img.addEventListener('error', () => {
      this.callbacks.onImageError(index);
    });

    layer.append(img);
    refFrame.append(layer);
    camera.append(refFrame);

    const errorCard = document.createElement('div');
    errorCard.className = 'error-card';
    errorCard.hidden = true;
    const errorText = document.createElement('span');
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'btn btn-compact';
    retryBtn.textContent = 'Retry';
    retryBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.shadow.activeElement === retryBtn) {
        this.stageViewport.focus();
      }
      this.callbacks.onRetryImage(index);
    });
    errorCard.append(errorText, retryBtn);

    const crosshairX = document.createElement('div');
    crosshairX.className = 'crosshair-x';
    crosshairX.hidden = true;
    crosshairX.setAttribute('aria-hidden', 'true');

    const crosshairY = document.createElement('div');
    crosshairY.className = 'crosshair-y';
    crosshairY.hidden = true;
    crosshairY.setAttribute('aria-hidden', 'true');

    viewport.append(camera, errorCard, crosshairX, crosshairY);
    root.append(header, viewport);

    return {
      root,
      headerIndex,
      headerName,
      headerDims,
      setBaseBtn,
      viewport,
      camera,
      refFrame,
      layer,
      img,
      errorCard,
      errorText,
      retryBtn,
      crosshairX,
      crosshairY,
      currentSrcKey: '',
    };
  }

  private renderSideBySide(state: CompareState, ref: Dimensions): void {
    const count = state.images.length;
    this.sbsGrid.dataset['count'] = String(count);
    this.ensureSideBySidePanes(count);

    for (let i = 0; i < count; i++) {
      const image = state.images[i]!;
      const pane = this.sbsPanes[i]!;

      pane.headerName.textContent = image.label;
      pane.headerDims.textContent =
        image.status === 'loaded'
          ? `${image.naturalWidth}×${image.naturalHeight}`
          : image.status === 'error'
            ? 'Error'
            : 'Loading…';

      const isBase = i === state.activeIndex;
      const btnText = isBase ? 'Base (A)' : 'Set Base';
      pane.setBaseBtn.textContent = btnText;
      pane.setBaseBtn.setAttribute('aria-pressed', String(isBase));
      pane.setBaseBtn.setAttribute('aria-label', `${btnText}: ${image.label}`);

      this.syncImageSource(pane.img, image, (key) => {
        pane.currentSrcKey = key;
      }, pane.currentSrcKey);

      if (image.status === 'error') {
        pane.errorCard.hidden = false;
        pane.errorText.textContent = `Failed to load ${image.label}`;
        pane.layer.hidden = true;
      } else {
        pane.errorCard.hidden = true;
        pane.layer.hidden = false;
      }

      const vp = this.getViewportDimensions(state, i);
      const scale = state.isFit ? computeFitScale(vp, ref) : state.zoom;
      const origin = worldToScreen({ x: 0, y: 0 }, vp, ref, state.panX, state.panY, scale);

      pane.camera.style.transform = `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${scale})`;
      pane.refFrame.style.width = `${ref.width}px`;
      pane.refFrame.style.height = `${ref.height}px`;

      const imgW = image.naturalWidth || ref.width;
      const imgH = image.naturalHeight || ref.height;
      const placement = computeImagePlacement(
        imgW,
        imgH,
        ref,
        state.fit,
        state.anchor,
        getImageOffset(state, i),
        getImageWarp(state, i),
      );
      pane.refFrame.classList.toggle('is-clipped', placement.clipToRef);
      this.applyLayerPlacement(pane.layer, placement);

      // Synced crosshair
      if (state.syncCrosshair && state.crosshairWorld) {
        const pt = worldToScreen(state.crosshairWorld, vp, ref, state.panX, state.panY, scale);
        const inside = pt.x >= 0 && pt.x <= vp.width && pt.y >= 0 && pt.y <= vp.height;
        pane.crosshairX.hidden = !inside;
        pane.crosshairY.hidden = !inside;
        if (inside) {
          pane.crosshairX.style.top = `${pt.y}px`;
          pane.crosshairY.style.left = `${pt.x}px`;
        }
      } else {
        pane.crosshairX.hidden = true;
        pane.crosshairY.hidden = true;
      }
    }
  }

  private ensureOverlayLayers(count: number): void {
    if (!this.overlayRefFrame) return;
    while (this.overlayLayers.length < count) {
      const idx = this.overlayLayers.length;
      const layer = document.createElement('div');
      layer.className = 'stage-layer';
      layer.dataset['imageIndex'] = String(idx);

      const img = document.createElement('img');
      img.decoding = 'async';
      img.addEventListener('load', () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.callbacks.onImageLoad(idx, img.naturalWidth, img.naturalHeight);
        }
      });
      img.addEventListener('error', () => {
        this.callbacks.onImageError(idx);
      });

      layer.append(img);
      this.overlayRefFrame.append(layer);
      this.overlayLayers.push({ layer, img, currentSrcKey: '' });
    }
    for (let i = 0; i < this.overlayLayers.length; i++) {
      this.overlayLayers[i]!.layer.hidden = i >= count;
    }
  }

  private renderOverlayMode(state: CompareState, ref: Dimensions): void {
    if (!this.overlayCamera || !this.overlayRefFrame) return;

    const count = state.images.length;
    this.ensureOverlayLayers(count);

    const vp = this.getViewportDimensions(state);
    const scale = state.isFit ? computeFitScale(vp, ref) : state.zoom;
    const origin = worldToScreen({ x: 0, y: 0 }, vp, ref, state.panX, state.panY, scale);

    this.overlayCamera.style.transform = `translate3d(${origin.x}px, ${origin.y}px, 0) scale(${scale})`;
    this.overlayRefFrame.style.width = `${ref.width}px`;
    this.overlayRefFrame.style.height = `${ref.height}px`;

    const isDiff = state.mode === 'difference';
    this.overlayRefFrame.classList.toggle('is-diff-root', isDiff);
    this.overlayRefFrame.classList.toggle(
      'show-ghost-outline',
      state.mode === 'toggle' && state.fit === 'warp',
    );
    this.overlayRefFrame.classList.toggle(
      'show-ref-bounds',
      state.mode === 'toggle' && state.fit !== 'warp' && hasDimensionMismatch(state.images),
    );
    if (isDiff) {
      this.overlayRefFrame.style.setProperty('--_diff-gain', String(state.diffGain));
      this.overlayRefFrame.style.setProperty('--_diff-invert', state.diffInvert ? '1' : '0');
    } else {
      this.overlayRefFrame.style.removeProperty('--_diff-gain');
      this.overlayRefFrame.style.removeProperty('--_diff-invert');
    }

    let anyClip = false;

    // Precompute opacities & visibility per mode
    const opacities = new Map<number, number>();
    const zOrders = new Map<number, number>();
    const classes = new Map<number, { diffCompare?: boolean; tintBase?: boolean; tintCompare?: boolean }>();

    if (state.mode === 'toggle') {
      opacities.set(state.activeIndex, 1);
      zOrders.set(state.activeIndex, 2);
    } else if (state.mode === 'fade') {
      if (state.fadeScope === 'sequence' && count > 2) {
        const seq = computeFadeSequence(state.fade, count);
        opacities.set(seq.lowerIndex, seq.lowerOpacity);
        zOrders.set(seq.lowerIndex, 1);
        if (seq.upperIndex !== seq.lowerIndex) {
          opacities.set(seq.upperIndex, seq.upperOpacity);
          zOrders.set(seq.upperIndex, 2);
        }
      } else {
        const pair = computeFadePairOpacities(state.fade);
        opacities.set(state.activeIndex, pair.baseOpacity);
        zOrders.set(state.activeIndex, 1);
        opacities.set(state.compareIndex, pair.compareOpacity);
        zOrders.set(state.compareIndex, 2);
      }
    } else if (state.mode === 'onion-skin') {
      opacities.set(state.activeIndex, 1);
      zOrders.set(state.activeIndex, 1);
      if (state.onionTint) {
        classes.set(state.activeIndex, { tintBase: true });
      }

      if (state.onionScope === 'all' && count > 2) {
        const visibleOverlays: number[] = [];
        for (let i = 0; i < count; i++) {
          if (i !== state.activeIndex && state.onionLayerVisibility[i] !== false) {
            visibleOverlays.push(i);
          }
        }
        const normalized = computeOnionAllLayerOpacities(visibleOverlays, state.onionOpacity);
        visibleOverlays.forEach((imgIdx, orderIdx) => {
          opacities.set(imgIdx, normalized[imgIdx] ?? 0);
          zOrders.set(imgIdx, orderIdx + 2);
          if (state.onionTint) {
            classes.set(imgIdx, { tintCompare: true });
          }
        });
      } else {
        opacities.set(state.compareIndex, state.onionOpacity / 100);
        zOrders.set(state.compareIndex, 2);
        if (state.onionTint) {
          classes.set(state.compareIndex, { tintCompare: true });
        }
      }
    } else if (state.mode === 'difference') {
      opacities.set(state.activeIndex, 1);
      zOrders.set(state.activeIndex, 1);
      opacities.set(state.compareIndex, 1);
      zOrders.set(state.compareIndex, 2);
      classes.set(state.compareIndex, { diffCompare: true });
    }

    let firstVisibleErrorIdx = -1;

    for (let i = 0; i < count; i++) {
      const image = state.images[i]!;
      const rec = this.overlayLayers[i]!;
      this.syncImageSource(
        rec.img,
        image,
        (key) => {
          rec.currentSrcKey = key;
        },
        rec.currentSrcKey,
      );

      const opacity = opacities.get(i);
      const isVisible = opacity !== undefined;

      if (isVisible && image.status === 'error' && firstVisibleErrorIdx === -1) {
        firstVisibleErrorIdx = i;
      }

      rec.layer.hidden = !isVisible || image.status === 'error';
      if (!isVisible) {
        rec.layer.removeAttribute('aria-hidden');
        continue;
      }

      if (opacity <= 0) {
        rec.layer.setAttribute('aria-hidden', 'true');
      } else {
        rec.layer.removeAttribute('aria-hidden');
      }

      rec.layer.style.opacity = String(opacity);
      rec.layer.style.zIndex = String(zOrders.get(i) ?? 1);

      const cls = classes.get(i);
      rec.layer.classList.toggle('is-diff-compare', Boolean(cls?.diffCompare));
      rec.layer.classList.toggle('is-tint-base', Boolean(cls?.tintBase));
      rec.layer.classList.toggle('is-tint-compare', Boolean(cls?.tintCompare));

      const imgW = image.naturalWidth || ref.width;
      const imgH = image.naturalHeight || ref.height;
      const placement = computeImagePlacement(
        imgW,
        imgH,
        ref,
        state.fit,
        state.anchor,
        getImageOffset(state, i),
        getImageWarp(state, i),
      );
      if (placement.clipToRef) anyClip = true;
      this.applyLayerPlacement(rec.layer, placement);
    }

    this.overlayRefFrame.classList.toggle('is-clipped', anyClip);

    // Inline error card if an active visible image failed to load
    if (this.overlayErrorCard && this.overlayErrorText) {
      if (firstVisibleErrorIdx >= 0) {
        const failedImg = state.images[firstVisibleErrorIdx]!;
        this.overlayErrorTargetIndex = firstVisibleErrorIdx;
        this.overlayErrorText.textContent = `Failed to load ${failedImg.label}`;
        this.overlayErrorCard.hidden = false;
      } else {
        this.overlayErrorTargetIndex = -1;
        this.overlayErrorCard.hidden = true;
      }
    }

    // Non-obstructing bottom-left stage badge
    this.renderStageBadge(state);
  }

  private renderStageBadge(state: CompareState): void {
    if (!state.showLabels) {
      this.stageBadge.hidden = true;
      return;
    }

    const base = state.images[state.activeIndex];
    const compare = state.images[state.compareIndex];
    if (!base) {
      this.stageBadge.hidden = true;
      return;
    }

    this.stageBadge.hidden = false;
    if (state.mode === 'toggle') {
      const dims = base.status === 'loaded' ? ` · ${base.naturalWidth}×${base.naturalHeight}` : '';
      this.stageBadge.textContent = `${state.activeIndex + 1}/${state.images.length} · ${base.label}${dims}`;
    } else if (state.mode === 'fade') {
      if (state.fadeScope === 'sequence' && state.images.length > 2) {
        const seq = computeFadeSequence(state.fade, state.images.length);
        const low = state.images[seq.lowerIndex]!;
        const high = state.images[seq.upperIndex]!;
        this.stageBadge.textContent = `${low.label} → ${high.label} (${Math.round(state.fade)}%)`;
      } else {
        this.stageBadge.textContent = `${base.label} ↔ ${compare?.label ?? ''} (${Math.round(state.fade)}%)`;
      }
    } else if (state.mode === 'onion-skin') {
      if (state.onionScope === 'all' && state.images.length > 2) {
        this.stageBadge.textContent = `Base: ${base.label} + Layers (${Math.round(state.onionOpacity)}%)`;
      } else {
        this.stageBadge.textContent = `${base.label} + ${compare?.label ?? ''} (${Math.round(state.onionOpacity)}%)`;
      }
    } else if (state.mode === 'difference') {
      this.stageBadge.textContent = `Diff: ${base.label} vs ${compare?.label ?? ''} (${state.diffGain}×${state.diffInvert ? ' inverted' : ''})`;
    }
  }

  private renderWarpOverlay(state: CompareState, ref: Dimensions): void {
    const showWarp = state.fit === 'warp' && canCompare(state);
    this.warpOverlay.hidden = !showWarp;
    if (!showWarp) return;

    const targetIdx = state.warpTargetIndex;
    const quad: Quad = getImageWarp(state, targetIdx) ?? createDefaultQuad(ref.width, ref.height);
    const offset = getImageOffset(state, targetIdx);

    // Compute overlay bounds relative to stage-shell.
    // In Side-by-Side mode, bound warpOverlay strictly to the target pane's viewport
    // so handles and wireframe never spill over adjacent panes or occlude pane header buttons.
    const shellRect = this.stageShell.getBoundingClientRect();
    let vpEl: HTMLElement = this.stageViewport;
    let paneIdx: number | undefined;
    if (state.mode === 'side-by-side') {
      paneIdx = targetIdx;
      const paneVp = this.sbsPanes[targetIdx]?.viewport;
      if (paneVp) vpEl = paneVp;
    }

    const vpRect = vpEl.getBoundingClientRect();
    const vpDims = this.getViewportDimensions(state, paneIdx);
    const scale = state.isFit ? computeFitScale(vpDims, ref) : state.zoom;

    if (state.mode === 'side-by-side' && shellRect.width > 0 && vpRect.width > 0) {
      this.warpOverlay.style.left = `${vpRect.left - shellRect.left}px`;
      this.warpOverlay.style.top = `${vpRect.top - shellRect.top}px`;
      this.warpOverlay.style.width = `${vpRect.width}px`;
      this.warpOverlay.style.height = `${vpRect.height}px`;
      this.warpOverlay.style.right = 'auto';
      this.warpOverlay.style.bottom = 'auto';
    } else {
      this.warpOverlay.style.left = '';
      this.warpOverlay.style.top = '';
      this.warpOverlay.style.width = '';
      this.warpOverlay.style.height = '';
      this.warpOverlay.style.right = '';
      this.warpOverlay.style.bottom = '';
    }

    const screenPts: Point2D[] = quad.map((pt) =>
      worldToScreen(
        { x: pt.x + offset.x, y: pt.y + offset.y },
        vpDims,
        ref,
        state.panX,
        state.panY,
        scale,
      ),
    );

    const pointsAttr = screenPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    this.warpPolyOuter.setAttribute('points', pointsAttr);
    this.warpPolyInner.setAttribute('points', pointsAttr);

    CORNER_KEYS.forEach((key, idx) => {
      const btn = this.warpHandles[key];
      const sp = screenPts[idx]!;
      const wp = quad[idx]!;
      btn.style.left = `${sp.x}px`;
      btn.style.top = `${sp.y}px`;
      btn.setAttribute('aria-pressed', String(state.selectedWarpCorner === key));
      btn.setAttribute(
        'aria-label',
        `${key.toUpperCase()} — ${CORNER_NAMES[key]} warp handle, X ${Math.round(wp.x)}, Y ${Math.round(wp.y)}. Use arrow keys to move, Shift plus arrow for 10 pixels, Backspace to reset.`,
      );
    });
  }

  private applyLayerPlacement(
    layer: HTMLDivElement,
    placement: ReturnType<typeof computeImagePlacement>,
  ): void {
    layer.style.width = `${placement.width}px`;
    layer.style.height = `${placement.height}px`;
    if (placement.matrix3d) {
      layer.style.transform = placement.matrix3d;
    } else if (placement.scaleX !== 1 || placement.scaleY !== 1) {
      layer.style.transform = `translate3d(${placement.x}px, ${placement.y}px, 0) scale(${placement.scaleX}, ${placement.scaleY})`;
    } else {
      layer.style.transform = `translate3d(${placement.x}px, ${placement.y}px, 0)`;
    }
  }

  private syncImageSource(
    img: HTMLImageElement,
    resolved: ResolvedImage,
    setKey: (key: string) => void,
    currentKey: string,
  ): void {
    const key = `${resolved.src}|${resolved.srcset ?? ''}|${resolved.sizes ?? ''}|${resolved.crossorigin ?? ''}|${resolved.referrerpolicy ?? ''}|${resolved.retryToken}`;
    img.alt = resolved.alt;

    if (key === currentKey) {
      // Recover if images were cleared/re-applied with identical URLs (no new load/error event fires)
      if (resolved.status === 'loading' && img.complete) {
        const expectedSrc = img.src;
        const idx = resolved.index;
        queueMicrotask(() => {
          if (img.src !== expectedSrc) return;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            this.callbacks.onImageLoad(idx, img.naturalWidth, img.naturalHeight);
          } else if (resolved.src) {
            this.callbacks.onImageError(idx);
          }
        });
      }
      return;
    }

    setKey(key);
    this.applyImageAttributes(img, resolved);

    // Defer synchronous complete notification to a microtask so render() is never re-entered mid-loop
    if (img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const expectedSrc = img.src;
      const idx = resolved.index;
      queueMicrotask(() => {
        if (img.src === expectedSrc && img.naturalWidth > 0 && img.naturalHeight > 0) {
          this.callbacks.onImageLoad(idx, img.naturalWidth, img.naturalHeight);
        }
      });
    }
  }

  private applyImageAttributes(img: HTMLImageElement, resolved: ResolvedImage): void {
    img.alt = resolved.alt;
    // Strictly mirror consumer attributes; never inject crossorigin="anonymous" automatically
    if (resolved.crossorigin !== undefined) {
      img.setAttribute('crossorigin', resolved.crossorigin);
    } else {
      img.removeAttribute('crossorigin');
    }
    if (resolved.referrerpolicy !== undefined) {
      img.setAttribute('referrerpolicy', resolved.referrerpolicy);
    } else {
      img.removeAttribute('referrerpolicy');
    }
    if (resolved.srcset !== undefined) {
      img.setAttribute('srcset', resolved.srcset);
    } else {
      img.removeAttribute('srcset');
    }
    if (resolved.sizes !== undefined) {
      img.setAttribute('sizes', resolved.sizes);
    } else {
      img.removeAttribute('sizes');
    }
    const src =
      resolved.retryToken > 0 && !resolved.src.startsWith('data:') && !resolved.src.startsWith('blob:')
        ? `${resolved.src}${resolved.src.includes('?') ? '&' : '?'}y11n_retry=${resolved.retryToken}`
        : resolved.src;
    img.src = src;
  }
}
