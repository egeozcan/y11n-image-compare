import { closestInShadow, isElementNode } from '../core/dom-utils';
import { createDefaultQuad } from '../core/homography';
import {
  clampPan,
  computeContentBounds,
  computeReferenceDimensions,
  getVisibleImageIndices,
  screenToWorld,
  zoomAndPanPinch,
  zoomAroundScreenPoint,
} from '../core/math';
import {
  canCompare,
  getImageOffset,
  getImageWarp,
  isFeatureOn,
  plainWheelZoomActive,
  shortcutsActive,
  geometryReferenceIndex,
} from '../core/state';
import { MIN_ZOOM, type CompareMode, type CompareState, type Point2D, type WarpCornerKey } from '../types';
import type { StageRenderer } from './stage-renderer';

const CLICK_MOVE_THRESHOLD_PX = 6;
const KEYBOARD_PAN_STEP = 20;
const KEYBOARD_PAN_FAST_STEP = 80;
const ZOOM_FACTOR = 1.25;

const CORNER_INDEX: Record<WarpCornerKey, 0 | 1 | 2 | 3> = {
  tl: 0,
  tr: 1,
  br: 2,
  bl: 3,
};

export interface PointerControllerCallbacks {
  getState: () => CompareState;
  /** The focused element in the component's main shadow root or in a root hosting one of its regions */
  getActiveElement: () => Element | null;
  onPan: (panX: number, panY: number) => void;
  /**
   * Keyboard arrow-key pan step as a world-space delta (discrete, so direction reversals share the
   * flash budget). The host resolves and clamps the target, since a deferred step changes the base.
   */
  onKeyboardPan?: (dx: number, dy: number) => void;
  onZoom: (zoom: number, panX: number, panY: number) => void;
  onZoomStep: (direction: 1 | -1) => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
  onDoubleClickZoomToggle: () => void;
  onResetView: () => void;
  onToggleStep: (direction: 1 | -1) => void;
  onSelectIndex: (index: number) => void;
  onCrosshairMove: (worldPt: Point2D | null) => void;
  onToggleKeyboardCrosshair: () => void;
  onMoveKeyboardCrosshair: (dx: number, dy: number) => void;
  onCenterKeyboardCrosshair: () => void;
  onExitKeyboardCrosshair: () => void;
  onWarpCornerSelect: (corner: WarpCornerKey) => void;
  onWarpDragStart: (corner: WarpCornerKey) => void;
  onWarpCornerPreview: (corner: WarpCornerKey, worldPt: Point2D) => void;
  onWarpDragCommit: (corner: WarpCornerKey) => void;
  onWarpDragCancel: () => void;
  onWarpCornerNudge: (corner: WarpCornerKey, dx: number, dy: number) => void;
  onWarpCornerReset: (corner: WarpCornerKey) => void;
  onWarpCornerFocus: (corner: WarpCornerKey) => void;
  onDraggingChange: (dragging: boolean) => void;
  onOpenHelp: () => void;
  /** Wipe: a grip drag starts (the host snapshots the committed value for cancellation) */
  onWipeGestureStart: () => void;
  /** Wipe: a drag moved the divider to `pct` (1–99) */
  onWipePreview: (pct: number) => void;
  /** Wipe: the grip drag ended normally */
  onWipeGestureCommit: () => void;
  /** Wipe: the grip drag was cancelled (Escape, lost capture, release outside): roll back */
  onWipeGestureCancel: () => void;
  /** Wipe: a tap or click on the stage (or the grip) at `pct` */
  onWipeTap: (pct: number) => void;
  /** Wipe: a key on the divider control or its native `input` asked for `pct` */
  onWipeRequest: (pct: number, source: 'key' | 'input') => void;
  /** The value the Wipe range shows (requested, which may be ahead of the painted one) */
  getWipeRequested: () => number;
  /** Changes whenever Wipe's context (mode, pair, sources, availability) changes */
  getWipeContextToken: () => number;
}

interface ActivePointer {
  id: number;
  pointerType: string;
  x: number;
  y: number;
}

export class PointerController {
  private readonly shadow: ShadowRoot;
  private readonly renderer: StageRenderer;
  private readonly cb: PointerControllerCallbacks;
  private readonly stageViewport: HTMLDivElement;
  private readonly warpOverlay: HTMLDivElement;

  private readonly activePointers = new Map<number, ActivePointer>();
  private dragStart: {
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    paneIndex?: number;
    moved: boolean;
    canPan: boolean;
    /** A tap acts only in the mode the press began in (`modes`/`mode` can change mid-press) */
    startedInMode: CompareMode | null;
    /** Wipe: a tap acts only on the pair (and context) it began on */
    wipeContext: number;
  } | null = null;

  private pinchStart: {
    pointerIdA: number;
    pointerIdB: number;
    distance: number;
    midX: number;
    midY: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    paneIndex?: number;
  } | null = null;

  private warpDrag: {
    pointerId: number;
    corner: WarpCornerKey;
    paneIndex?: number;
    startPointerWorld: Point2D;
    startCornerWorld: Point2D;
    handleEl: HTMLButtonElement;
    moved: boolean;
  } | null = null;
  private suppressNextWarpClick = false;

  /** The Wipe grip/divider drag in progress: the single gesture owner while it lasts */
  private wipeDrag: {
    pointerId: number;
    targetEl: HTMLDivElement;
    startX: number;
    startY: number;
    /** Divider value at the grab: a drag moves it by the pointer's horizontal travel */
    startValue: number;
    moved: boolean;
  } | null = null;
  private readonly wipeDivider: HTMLDivElement;
  private readonly wipeHandle: HTMLDivElement;
  private readonly wipeRange: HTMLInputElement;

  public isDraggingWipe(): boolean {
    return this.wipeDrag !== null;
  }

  /**
   * Ends the Wipe grip drag without rollback: an author write superseded it, so a later Escape,
   * lost capture or release must not restore the pre-write value.
   */
  public endWipeGestureSilently(): void {
    const drag = this.wipeDrag;
    if (!drag) return;
    this.wipeDrag = null;
    try {
      if (drag.targetEl.hasPointerCapture(drag.pointerId)) drag.targetEl.releasePointerCapture(drag.pointerId);
    } catch {
      // Ignore
    }
  }

  /** Cancels the Wipe grip drag with rollback (mode or dataset change, Escape) */
  public cancelWipeGesture(): void {
    if (!this.wipeDrag) return;
    this.endWipeGestureSilently();
    this.cb.onWipeGestureCancel();
  }

  public isDraggingWarp(): boolean {
    return this.warpDrag !== null;
  }

  /** Cancels an active warp drag without invoking rollback (used when dataset is replaced mid-drag). */
  public abortWarpDragSilently(): void {
    if (!this.warpDrag) return;
    const { handleEl, pointerId } = this.warpDrag;
    this.warpDrag = null;
    this.suppressNextWarpClick = true;
    try {
      if (handleEl.hasPointerCapture(pointerId)) {
        handleEl.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore
    }
    this.cb.onDraggingChange(false);
  }

  constructor(
    shadow: ShadowRoot,
    renderer: StageRenderer,
    cb: PointerControllerCallbacks,
  ) {
    this.shadow = shadow;
    this.renderer = renderer;
    this.cb = cb;
    this.stageViewport = renderer.getStageViewport();
    this.warpOverlay = shadow.querySelector('[data-ref="warp-overlay"]')!;
    this.wipeDivider = renderer.getWipeDivider();
    this.wipeHandle = renderer.getWipeHandle();
    this.wipeRange = renderer.getWipeRange();
    this.bind();
  }

  private bind(): void {
    this.stageViewport.addEventListener('pointerdown', this.handleStagePointerDown);
    this.stageViewport.addEventListener('pointermove', this.handleStagePointerMove);
    this.stageViewport.addEventListener('pointerup', this.handleStagePointerUp);
    this.stageViewport.addEventListener('pointercancel', this.handleStagePointerUp);
    this.stageViewport.addEventListener('pointerleave', this.handleStagePointerLeave);
    this.stageViewport.addEventListener('dblclick', this.handleStageDblClick);
    this.stageViewport.addEventListener('wheel', this.handleWheel, { passive: false });
    this.stageViewport.addEventListener('keydown', this.handleStageKeyDown);

    this.warpOverlay.addEventListener('click', this.handleWarpClick);
    this.warpOverlay.addEventListener('pointerdown', this.handleWarpPointerDown);
    this.warpOverlay.addEventListener('pointermove', this.handleWarpPointerMove);
    this.warpOverlay.addEventListener('pointerup', this.handleWarpPointerUp);
    this.warpOverlay.addEventListener('pointercancel', this.handleWarpPointerCancel);
    this.warpOverlay.addEventListener('lostpointercapture', this.handleWarpLostCapture);
    this.warpOverlay.addEventListener('keydown', this.handleWarpKeyDown);
    this.warpOverlay.addEventListener('focusin', this.handleWarpFocusIn);

    for (const el of [this.wipeHandle, this.wipeDivider]) {
      el.addEventListener('pointerdown', this.handleWipePointerDown);
      el.addEventListener('pointermove', this.handleWipePointerMove);
      el.addEventListener('pointerup', this.handleWipePointerUp);
      el.addEventListener('pointercancel', this.handleWipePointerCancel);
      el.addEventListener('lostpointercapture', this.handleWipePointerCancel);
    }
    this.wipeRange.addEventListener('keydown', this.handleWipeKeyDown);
    this.wipeRange.addEventListener('input', this.handleWipeInput);
  }

  public resetInteractionState(): void {
    if (this.warpDrag) {
      const { handleEl, pointerId } = this.warpDrag;
      this.warpDrag = null;
      // The canceled drag's release must not select the corner, and the (possibly hidden)
      // handle must stop receiving the pointer
      this.suppressNextWarpClick = true;
      try {
        if (handleEl.hasPointerCapture(pointerId)) handleEl.releasePointerCapture(pointerId);
      } catch {
        // Ignore
      }
      this.cb.onWarpDragCancel();
    }
    for (const id of this.activePointers.keys()) {
      try {
        if (this.stageViewport.hasPointerCapture(id)) this.stageViewport.releasePointerCapture(id);
      } catch {
        // Ignore
      }
    }
    this.cancelWipeGesture();
    this.activePointers.clear();
    this.dragStart = null;
    this.pinchStart = null;
    this.stageViewport.classList.remove('is-dragging');
    this.cb.onDraggingChange(false);
  }

  public dispose(): void {
    this.resetInteractionState();
    this.stageViewport.removeEventListener('pointerdown', this.handleStagePointerDown);
    this.stageViewport.removeEventListener('pointermove', this.handleStagePointerMove);
    this.stageViewport.removeEventListener('pointerup', this.handleStagePointerUp);
    this.stageViewport.removeEventListener('pointercancel', this.handleStagePointerUp);
    this.stageViewport.removeEventListener('pointerleave', this.handleStagePointerLeave);
    this.stageViewport.removeEventListener('dblclick', this.handleStageDblClick);
    this.stageViewport.removeEventListener('wheel', this.handleWheel);
    this.stageViewport.removeEventListener('keydown', this.handleStageKeyDown);

    this.warpOverlay.removeEventListener('click', this.handleWarpClick);
    this.warpOverlay.removeEventListener('pointerdown', this.handleWarpPointerDown);
    this.warpOverlay.removeEventListener('pointermove', this.handleWarpPointerMove);
    this.warpOverlay.removeEventListener('pointerup', this.handleWarpPointerUp);
    this.warpOverlay.removeEventListener('pointercancel', this.handleWarpPointerCancel);
    this.warpOverlay.removeEventListener('lostpointercapture', this.handleWarpLostCapture);
    this.warpOverlay.removeEventListener('keydown', this.handleWarpKeyDown);
    this.warpOverlay.removeEventListener('focusin', this.handleWarpFocusIn);

    for (const el of [this.wipeHandle, this.wipeDivider]) {
      el.removeEventListener('pointerdown', this.handleWipePointerDown);
      el.removeEventListener('pointermove', this.handleWipePointerMove);
      el.removeEventListener('pointerup', this.handleWipePointerUp);
      el.removeEventListener('pointercancel', this.handleWipePointerCancel);
      el.removeEventListener('lostpointercapture', this.handleWipePointerCancel);
    }
    this.wipeRange.removeEventListener('keydown', this.handleWipeKeyDown);
    this.wipeRange.removeEventListener('input', this.handleWipeInput);
  }

  /** Divider percentage (1–99, integer) for a client x on the stage */
  private wipePctAt(clientX: number, clientY: number, state: CompareState): number {
    const { point, viewport } = this.getLocalPoint(clientX, clientY, state);
    if (viewport.width <= 0) return 50;
    return Math.min(99, Math.max(1, Math.round((point.x / viewport.width) * 100)));
  }

  private releasedInsideStage(e: PointerEvent): boolean {
    const r = this.stageViewport.getBoundingClientRect();
    return r.width === 0 || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  }

  private readonly handleWipePointerDown = (e: PointerEvent): void => {
    const state = this.cb.getState();
    if (state.mode !== 'wipe' || !canCompare(state) || this.wipeRange.disabled) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // The grip owns this gesture: the stage must not start a pan or a tap from it
    e.stopPropagation();
    e.preventDefault();
    if (this.wipeDrag) return;
    if (this.dragStart || this.pinchStart) {
      // A second contact: the stage's pending tap is no longer a tap, and no grip drag starts
      if (this.dragStart) this.dragStart.startedInMode = null;
      return;
    }
    const targetEl = (e.currentTarget as HTMLDivElement | null) ?? this.wipeHandle;
    // Focus the divider control, so Escape reaches a pointer-started drag
    try {
      this.wipeRange.focus({ preventScroll: true });
    } catch {
      this.wipeRange.focus();
    }
    try {
      targetEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore in synthetic test environments
    }
    this.wipeDrag = {
      pointerId: e.pointerId,
      targetEl,
      startX: e.clientX,
      startY: e.clientY,
      startValue: this.cb.getWipeRequested(),
      moved: false,
    };
    this.cb.onWipeGestureStart();
  };

  private readonly handleWipePointerMove = (e: PointerEvent): void => {
    const drag = this.wipeDrag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const state = this.cb.getState();
    if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) >= CLICK_MOVE_THRESHOLD_PX) {
      drag.moved = true;
    }
    if (drag.moved) this.cb.onWipePreview(this.wipeDragPct(drag, e.clientX, state));
  };

  /** The grip may be clamped away from the divider near the edges: move by travel, not to the pointer */
  private wipeDragPct(drag: { startX: number; startValue: number }, clientX: number, state: CompareState): number {
    const rect = this.stageViewport.getBoundingClientRect();
    const width = this.renderer.getViewportDimensions(state).width;
    const cssScale = rect.width > 0 ? width / rect.width : 1;
    const dPct = width > 0 ? (((clientX - drag.startX) * cssScale) / width) * 100 : 0;
    return Math.min(99, Math.max(1, Math.round(drag.startValue + dPct)));
  }

  private readonly handleWipePointerUp = (e: PointerEvent): void => {
    const drag = this.wipeDrag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const state = this.cb.getState();
    this.endWipeGestureSilently();
    // WCAG 2.5.2: a release outside the stage cancels
    if (!this.releasedInsideStage(e)) {
      this.cb.onWipeGestureCancel();
      return;
    }
    // A press and release on the grip within the threshold is a tap, so the grip never hides a
    // value from the tap path (displacement checked here, even with no move event in between)
    const isTap = !drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < CLICK_MOVE_THRESHOLD_PX;
    if (isTap) {
      this.cb.onWipeTap(this.wipePctAt(e.clientX, e.clientY, state));
    } else if (drag.moved) {
      this.cb.onWipePreview(this.wipeDragPct(drag, e.clientX, state));
    }
    this.cb.onWipeGestureCommit();
  };

  private readonly handleWipePointerCancel = (e: PointerEvent): void => {
    const drag = this.wipeDrag;
    if (!drag || drag.pointerId !== e.pointerId) return;
    this.cancelWipeGesture();
  };

  private readonly handleWipeKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      if (this.wipeDrag) {
        e.preventDefault();
        e.stopPropagation();
        this.cancelWipeGesture();
      }
      return;
    }
    const state = this.cb.getState();
    if (state.mode !== 'wipe' || this.wipeRange.disabled) return;
    const current = this.cb.getWipeRequested();
    let next: number | null = null;
    const big = e.shiftKey ? 10 : 2;
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = current - big;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = current + big;
        break;
      case 'PageDown':
        next = current - 10;
        break;
      case 'PageUp':
        next = current + 10;
        break;
      case 'Home':
        next = 1;
        break;
      case 'End':
        next = 99;
        break;
    }
    if (next === null) return;
    e.preventDefault();
    this.cb.onWipeRequest(Math.min(99, Math.max(1, Math.round(next))), 'key');
  };

  /** Touch screen readers adjust a native range through `input`: the same guarded write */
  private readonly handleWipeInput = (): void => {
    const state = this.cb.getState();
    if (state.mode !== 'wipe' || this.wipeRange.disabled) return;
    const v = Number(this.wipeRange.value);
    if (!Number.isFinite(v)) return;
    this.cb.onWipeRequest(Math.min(99, Math.max(1, Math.round(v))), 'input');
  };

  private isInteractiveTarget(target: EventTarget | null): boolean {
    if (!isElementNode(target)) return false;
    return target.closest('button, input, select, textarea, a, label, summary, .sbs-pane-header, .error-banner, .error-card, .wipe-handle, .wipe-divider') !== null;
  }

  private findPaneIndex(target: EventTarget | null): number | undefined {
    const paneEl = closestInShadow<HTMLElement>(this.shadow, target, '[data-pane-index]');
    if (!paneEl) return undefined;
    const parsed = Number(paneEl.dataset['paneIndex']);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  /**
   * Converts viewport client coordinates into local unscaled CSS pixels so
   * CSS-transformed/scaled hosts map pointer coordinates accurately.
   */
  private getLocalPoint(
    clientX: number,
    clientY: number,
    state: CompareState,
    paneIndex?: number,
  ): { point: Point2D; viewport: { width: number; height: number } } {
    const vpEl =
      state.mode === 'side-by-side' && paneIndex !== undefined
        ? (this.renderer.getPaneViewport(paneIndex) ?? this.stageViewport)
        : this.stageViewport;
    const rect = vpEl.getBoundingClientRect();
    const layoutDims = this.renderer.getViewportDimensions(state, paneIndex);
    const scaleX = rect.width > 0 ? layoutDims.width / rect.width : 1;
    const scaleY = rect.height > 0 ? layoutDims.height / rect.height : 1;
    return {
      point: {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY,
      },
      viewport: layoutDims,
    };
  }

  private getContentBounds(state: CompareState) {
    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    const visible = getVisibleImageIndices(state);
    return {
      ref,
      bounds: computeContentBounds(
        state.images,
        ref,
        state.fit,
        state.anchor,
        state.offsets,
        state.warps,
        visible,
        state.mode === 'difference',
      ),
    };
  }

  private readonly handleStagePointerDown = (e: PointerEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.isInteractiveTarget(e.target)) return;
    // Nothing to drag, pinch or tap (e.g. barebones Fade): leave the pointer to the page.
    // Toggle and Wipe still take taps.
    if (!isFeatureOn(state, 'pan') && !isFeatureOn(state, 'zoom') && state.mode !== 'toggle' && state.mode !== 'wipe') {
      return;
    }
    // A Wipe grip drag owns the pointer: another finger neither pans nor taps meanwhile
    if (this.wipeDrag) return;

    const paneIndex = this.findPaneIndex(e.target);
    this.activePointers.set(e.pointerId, {
      id: e.pointerId,
      pointerType: e.pointerType,
      x: e.clientX,
      y: e.clientY,
    });

    const panOn = isFeatureOn(state, 'pan');
    // For touch at Fit (or with pan turned off), avoid capturing single-finger gestures so native
    // page scrolling works cleanly
    const isTouchAtFit =
      e.pointerType === 'touch' && (state.isFit || !panOn) && this.activePointers.size === 1;
    if (!isTouchAtFit) {
      try {
        this.stageViewport.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments
      }
    }

    // A second contact is never a tap (Toggle must not switch on a two-finger touch), even when
    // `no-zoom` means it starts no pinch
    if (this.activePointers.size >= 2 && !isFeatureOn(state, 'zoom')) {
      if (this.dragStart) {
        // End the one-finger drag cleanly (no tap, no lingering touch-action: none)
        this.dragStart = null;
        this.stageViewport.classList.remove('is-dragging');
        this.cb.onDraggingChange(false);
      }
      return;
    }

    if (this.activePointers.size === 2 && !this.pinchStart) {
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.dragStart = null;
      this.pinchStart = {
        pointerIdA: p1.id,
        pointerIdB: p2.id,
        distance: Math.max(1, dist),
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
        startZoom: this.renderer.getEffectiveScale(state, paneIndex),
        startPanX: state.panX,
        startPanY: state.panY,
        paneIndex,
      };
      this.stageViewport.classList.add('is-dragging');
      this.cb.onDraggingChange(true);
      return;
    }

    if (this.activePointers.size === 1) {
      this.dragStart = {
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: state.panX,
        startPanY: state.panY,
        paneIndex,
        moved: false,
        // Reserve one-finger vertical touch swipes at Fit for native page scrolling
        canPan: panOn && !(e.pointerType === 'touch' && state.isFit),
        startedInMode: state.mode,
        wipeContext: this.cb.getWipeContextToken(),
      };
    }
  };

  private readonly handleStagePointerMove = (e: PointerEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;

    if (
      state.mode === 'side-by-side' &&
      state.syncCrosshair &&
      isFeatureOn(state, 'crosshair') &&
      !state.keyboardCrosshairActive &&
      !this.dragStart &&
      !this.pinchStart
    ) {
      const paneIndex = this.findPaneIndex(e.target);
      if (paneIndex !== undefined && !this.isInteractiveTarget(e.target)) {
        const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
        const { point, viewport } = this.getLocalPoint(e.clientX, e.clientY, state, paneIndex);
        const scale = this.renderer.getEffectiveScale(state, paneIndex);
        const worldPt = screenToWorld(point, viewport, ref, state.panX, state.panY, scale);
        this.cb.onCrosshairMove(worldPt);
      } else {
        this.cb.onCrosshairMove(null);
      }
    }

    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, {
        id: e.pointerId,
        pointerType: e.pointerType,
        x: e.clientX,
        y: e.clientY,
      });
    }

    // Two-finger pinch zoom + midpoint translation pan (strictly tracks participating pair)
    if (this.pinchStart && this.activePointers.size >= 2) {
      const p1 = this.activePointers.get(this.pinchStart.pointerIdA);
      const p2 = this.activePointers.get(this.pinchStart.pointerIdB);
      if (!p1 || !p2) return;
      if (e.pointerId !== p1.id && e.pointerId !== p2.id) return;
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const ratio = dist / this.pinchStart.distance;
      const targetZoom = this.pinchStart.startZoom * ratio;
      const midClientX = (p1.x + p2.x) / 2;
      const midClientY = (p1.y + p2.y) / 2;
      const { ref, bounds } = this.getContentBounds(state);
      const startLocal = this.getLocalPoint(
        this.pinchStart.midX,
        this.pinchStart.midY,
        state,
        this.pinchStart.paneIndex,
      );
      const currentLocal = this.getLocalPoint(
        midClientX,
        midClientY,
        state,
        this.pinchStart.paneIndex,
      );
      const fitScale = this.renderer.getFitScale(state, ref);
      if (fitScale < MIN_ZOOM && targetZoom < MIN_ZOOM) {
        if (ratio <= 1) {
          this.cb.onZoomFit();
          return;
        }
      }
      const effectiveTargetZoom = Math.max(MIN_ZOOM, targetZoom);
      if (!isFeatureOn(state, 'pan')) {
        // `no-pan`: scale around where the pinch started; moving both fingers must not pan
        const result = zoomAroundScreenPoint(
          startLocal.point,
          startLocal.viewport,
          ref,
          this.pinchStart.startPanX,
          this.pinchStart.startPanY,
          this.pinchStart.startZoom,
          effectiveTargetZoom,
          bounds,
          MIN_ZOOM,
        );
        this.applyAnchoredZoom(result, this.pinchStart.midX, this.pinchStart.midY, this.pinchStart.paneIndex, startLocal, ref);
        return;
      }
      const result = zoomAndPanPinch(
        startLocal.point,
        currentLocal.point,
        currentLocal.viewport,
        ref,
        this.pinchStart.startPanX,
        this.pinchStart.startPanY,
        this.pinchStart.startZoom,
        effectiveTargetZoom,
        bounds,
        MIN_ZOOM,
      );
      this.applyAnchoredZoom(result, midClientX, midClientY, this.pinchStart.paneIndex, currentLocal, ref);
      return;
    }

    // Single-pointer drag pan
    if (this.dragStart && this.dragStart.pointerId === e.pointerId) {
      const dx = e.clientX - this.dragStart.startX;
      const dy = e.clientY - this.dragStart.startY;
      const travel = Math.hypot(dx, dy);

      if (!this.dragStart.moved && travel >= CLICK_MOVE_THRESHOLD_PX) {
        this.dragStart.moved = true;
        if (this.dragStart.canPan) {
          this.stageViewport.classList.add('is-dragging');
          this.cb.onDraggingChange(true);
        }
      }

      if (this.dragStart.moved && this.dragStart.canPan) {
        const { ref, bounds } = this.getContentBounds(state);
        const vpEl =
          state.mode === 'side-by-side' && this.dragStart.paneIndex !== undefined
            ? (this.renderer.getPaneViewport(this.dragStart.paneIndex) ?? this.stageViewport)
            : this.stageViewport;
        const rect = vpEl.getBoundingClientRect();
        const vp = this.renderer.getViewportDimensions(state, this.dragStart.paneIndex);
        const cssScaleX = rect.width > 0 ? vp.width / rect.width : 1;
        const cssScaleY = rect.height > 0 ? vp.height / rect.height : 1;
        const scale = this.renderer.getEffectiveScale(state, this.dragStart.paneIndex);
        const clamped = clampPan(
          this.dragStart.startPanX + (dx * cssScaleX) / scale,
          this.dragStart.startPanY + (dy * cssScaleY) / scale,
          vp,
          ref,
          scale,
          bounds,
        );
        this.cb.onPan(clamped.panX, clamped.panY);
      }
    }
  };

  private readonly handleStagePointerUp = (e: PointerEvent): void => {
    const state = this.cb.getState();
    this.activePointers.delete(e.pointerId);

    try {
      if (this.stageViewport.hasPointerCapture(e.pointerId)) {
        this.stageViewport.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    if (this.dragStart && this.dragStart.pointerId === e.pointerId) {
      // WCAG 2.5.2 Pointer Cancellation: verify release occurred INSIDE the viewport bounds
      // and do not impose an arbitrary hold-duration deadline.
      const vpRect = this.stageViewport.getBoundingClientRect();
      const releasedInside =
        vpRect.width === 0 ||
        (e.clientX >= vpRect.left &&
          e.clientX <= vpRect.right &&
          e.clientY >= vpRect.top &&
          e.clientY <= vpRect.bottom);

      // Displacement is checked at release too: a press and release with no move event between
      // them must still be within the threshold to count as a tap
      const withinThreshold =
        Math.hypot(e.clientX - this.dragStart.startX, e.clientY - this.dragStart.startY) < CLICK_MOVE_THRESHOLD_PX;
      const startedIn = this.dragStart.startedInMode;
      const startedWipeContext = this.dragStart.wipeContext;
      const wasClick =
        e.type === 'pointerup' && !this.dragStart.moved && withinThreshold && releasedInside && startedIn !== null;

      this.dragStart = null;
      this.stageViewport.classList.remove('is-dragging');
      this.cb.onDraggingChange(false);

      if (wasClick && canCompare(state) && state.mode === 'toggle' && startedIn === 'toggle') {
        this.cb.onToggleStep(e.shiftKey ? -1 : 1);
      } else if (
        wasClick &&
        canCompare(state) &&
        state.mode === 'wipe' &&
        startedIn === 'wipe' &&
        startedWipeContext === this.cb.getWipeContextToken() &&
        !this.wipeRange.disabled
      ) {
        this.cb.onWipeTap(this.wipePctAt(e.clientX, e.clientY, state));
      }
    }

    if (this.pinchStart) {
      if (this.activePointers.size === 1) {
        const remaining = [...this.activePointers.values()][0]!;
        const paneIdx = this.pinchStart.paneIndex;
        this.pinchStart = null;
        const canPan =
          isFeatureOn(state, 'pan') && !(remaining.pointerType === 'touch' && state.isFit);
        this.dragStart = {
          pointerId: remaining.id,
          pointerType: remaining.pointerType,
          startX: remaining.x,
          startY: remaining.y,
          startPanX: state.panX,
          startPanY: state.panY,
          paneIndex: paneIdx,
          moved: true,
          canPan,
          startedInMode: null,
          wipeContext: -1,
        };
        if (canPan) {
          try {
            this.stageViewport.setPointerCapture(remaining.id);
          } catch {
            // Ignore in synthetic test environments
          }
        } else {
          this.stageViewport.classList.remove('is-dragging');
          this.cb.onDraggingChange(false);
        }
      } else if (this.activePointers.size < 2) {
        this.pinchStart = null;
        this.stageViewport.classList.remove('is-dragging');
        this.cb.onDraggingChange(false);
      } else if (
        e.pointerId === this.pinchStart.pointerIdA ||
        e.pointerId === this.pinchStart.pointerIdB
      ) {
        // Rebase pinch from remaining pair and current camera so lifting a finger during 3-finger contact never jumps
        const remaining = [...this.activePointers.values()];
        const p1 = remaining[0]!;
        const p2 = remaining[1]!;
        const paneIdx = this.pinchStart.paneIndex;
        this.pinchStart = {
          pointerIdA: p1.id,
          pointerIdB: p2.id,
          distance: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
          midX: (p1.x + p2.x) / 2,
          midY: (p1.y + p2.y) / 2,
          startZoom: this.renderer.getEffectiveScale(state, paneIdx),
          startPanX: state.panX,
          startPanY: state.panY,
          paneIndex: paneIdx,
        };
      }
    }
  };

  private readonly handleStagePointerLeave = (): void => {
    const state = this.cb.getState();
    if (!state.keyboardCrosshairActive && state.crosshairWorld !== null) {
      this.cb.onCrosshairMove(null);
    }
  };

  private readonly handleStageDblClick = (e: MouseEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state) || !isFeatureOn(state, 'zoom')) return;
    if (state.mode === 'toggle' || state.mode === 'wipe') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (this.dragStart?.moved || this.pinchStart || this.warpDrag || this.wipeDrag) return;
    if (this.isInteractiveTarget(e.target)) return;
    e.preventDefault();
    this.cb.onDoubleClickZoomToggle();
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;

    if (!isFeatureOn(state, 'zoom')) return;
    const shouldZoom = e.ctrlKey || e.metaKey || plainWheelZoomActive(state);
    if (!shouldZoom) return;

    e.preventDefault();
    const paneIndex = this.findPaneIndex(e.target);
    const { ref, bounds } = this.getContentBounds(state);
    const { point, viewport } = this.getLocalPoint(e.clientX, e.clientY, state, paneIndex);
    const currentScale = this.renderer.getEffectiveScale(state, paneIndex);
    const fitScale = this.renderer.getFitScale(state, ref);
    const deltaPx =
      e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const zoomMultiplier = Math.exp(-deltaPx * 0.0025);
    const rawTarget = currentScale * zoomMultiplier;
    if (fitScale < MIN_ZOOM && rawTarget < MIN_ZOOM && zoomMultiplier <= 1) {
      this.cb.onZoomFit();
      return;
    }
    const result = zoomAroundScreenPoint(
      point,
      viewport,
      ref,
      state.panX,
      state.panY,
      currentScale,
      Math.max(MIN_ZOOM, rawTarget),
      bounds,
      MIN_ZOOM,
    );
    this.applyAnchoredZoom(result, e.clientX, e.clientY, paneIndex, { point, viewport }, ref);
  };

  /**
   * Applies a cursor/pinch-anchored zoom, then re-measures the viewport after layout. If the
   * zoom changed the viewport's geometry (e.g. revealing the sticky unlock bar on the first
   * zoom from Fit), corrects pan so the same world point stays under the pointer.
   */
  private applyAnchoredZoom(
    result: { zoom: number; panX: number; panY: number },
    clientX: number,
    clientY: number,
    paneIndex: number | undefined,
    before: { point: Point2D; viewport: { width: number; height: number } },
    ref: { width: number; height: number },
  ): void {
    const worldAnchor = screenToWorld(before.point, before.viewport, ref, result.panX, result.panY, result.zoom);
    this.cb.onZoom(result.zoom, result.panX, result.panY);
    const st = this.cb.getState();
    if (st.isFit) return;
    const after = this.getLocalPoint(clientX, clientY, st, paneIndex);
    if (
      Math.abs(after.point.x - before.point.x) < 0.5 &&
      Math.abs(after.point.y - before.point.y) < 0.5 &&
      after.viewport.width === before.viewport.width &&
      after.viewport.height === before.viewport.height
    ) {
      return;
    }
    const scale = this.renderer.getEffectiveScale(st, paneIndex);
    const worldNow = screenToWorld(after.point, after.viewport, ref, st.panX, st.panY, scale);
    const dx = worldNow.x - worldAnchor.x;
    const dy = worldNow.y - worldAnchor.y;
    if (Math.abs(dx * scale) < 0.5 && Math.abs(dy * scale) < 0.5) return;
    this.cb.onZoom(st.zoom, st.panX + dx, st.panY + dy);
  }

  /**
   * WCAG 2.1.4 Character Key Shortcuts & WCAG 2.3.1 Three Flashes:
   * - Single-character shortcuts ONLY activate when stageViewport itself has focus.
   * - Discrete image-switching keys ignore `e.repeat` to prevent rapid flashing.
   */
  private readonly handleStageKeyDown = (e: KeyboardEvent): void => {
    const state = this.cb.getState();
    if (this.cb.getActiveElement() !== this.stageViewport) return;
    if (!canCompare(state)) return;

    if (state.mode === 'side-by-side' && state.keyboardCrosshairActive) {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.cb.onExitKeyboardCrosshair();
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        this.cb.onCenterKeyboardCrosshair();
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1 : 10;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        this.cb.onMoveKeyboardCrosshair(dx, dy);
        return;
      }
    }

    if (
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
      isFeatureOn(state, 'pan')
    ) {
      e.preventDefault();
      const stepPx = e.shiftKey ? KEYBOARD_PAN_FAST_STEP : KEYBOARD_PAN_STEP;
      const scale = this.renderer.getEffectiveScale(state);
      const deltaWorld = stepPx / scale;
      const dx = e.key === 'ArrowLeft' ? deltaWorld : e.key === 'ArrowRight' ? -deltaWorld : 0;
      const dy = e.key === 'ArrowUp' ? deltaWorld : e.key === 'ArrowDown' ? -deltaWorld : 0;
      if (this.cb.onKeyboardPan) {
        this.cb.onKeyboardPan(dx, dy);
      } else {
        const { ref, bounds } = this.getContentBounds(state);
        const vp = this.renderer.getViewportDimensions(state);
        const clamped = clampPan(state.panX + dx, state.panY + dy, vp, ref, scale, bounds);
        this.cb.onPan(clamped.panX, clamped.panY);
      }
      return;
    }

    if ((e.key === ' ' || e.key === 'Enter') && state.mode === 'toggle') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onToggleStep(e.shiftKey ? -1 : 1);
      return;
    }

    if (!shortcutsActive(state)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const zoomOn = isFeatureOn(state, 'zoom');

    if ((e.key === 'c' || e.key === 'C') && state.mode === 'side-by-side' && isFeatureOn(state, 'crosshair')) {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onToggleKeyboardCrosshair();
      return;
    }

    if (zoomOn && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      this.cb.onZoomStep(1);
    } else if (zoomOn && (e.key === '-' || e.key === '_')) {
      e.preventDefault();
      this.cb.onZoomStep(-1);
    } else if (zoomOn && e.key === '0') {
      e.preventDefault();
      this.cb.onResetView();
    } else if (zoomOn && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      this.cb.onZoomFit();
    } else if (zoomOn && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      this.cb.onZoomActual();
    } else if (e.key === '[') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onToggleStep(-1);
    } else if (e.key === ']') {
      e.preventDefault();
      if (e.repeat) return;
      this.cb.onToggleStep(1);
    } else if (e.key === '?' && isFeatureOn(state, 'help')) {
      e.preventDefault();
      this.cb.onOpenHelp();
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      if (idx < state.images.length) {
        e.preventDefault();
        if (e.repeat) return;
        this.cb.onSelectIndex(idx);
      }
    }
  };

  // ---------- Sibling Warp Handle Click, Drag (Grab-Offset & Cancel), & Keyboard ----------

  private readonly handleWarpClick = (e: MouseEvent): void => {
    const target = closestInShadow<HTMLButtonElement>(this.shadow, e.target, '.warp-handle');
    if (!target) return;
    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;
    e.stopPropagation();
    if (this.suppressNextWarpClick) {
      this.suppressNextWarpClick = false;
      return;
    }
    this.cb.onWarpCornerSelect(corner);
  };

  private readonly handleWarpPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Enforce strictly one active pointer and one immutable snapshot per warp gesture
    if (this.warpDrag) {
      e.stopPropagation();
      return;
    }
    const target = closestInShadow<HTMLButtonElement>(this.shadow, e.target, '.warp-handle');
    if (!target) return;

    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;

    e.stopPropagation();
    this.suppressNextWarpClick = false;
    const state = this.cb.getState();
    const paneIndex = state.mode === 'side-by-side' ? state.warpTargetIndex : undefined;
    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    const { point, viewport } = this.getLocalPoint(e.clientX, e.clientY, state, paneIndex);
    const scale = this.renderer.getEffectiveScale(state, paneIndex);
    const startPointerWorld = screenToWorld(point, viewport, ref, state.panX, state.panY, scale);

    const quad = getImageWarp(state, state.warpTargetIndex) ?? createDefaultQuad(ref.width, ref.height);
    const offset = getImageOffset(state, state.warpTargetIndex);
    const currentCorner = quad[CORNER_INDEX[corner]];
    const startCornerWorld = { x: currentCorner.x + offset.x, y: currentCorner.y + offset.y };

    // Snapshot before drag so out-of-stage release / pointercancel / lostpointercapture / Escape restores cleanly
    this.cb.onWarpDragStart(corner);
    this.warpDrag = {
      pointerId: e.pointerId,
      corner,
      paneIndex,
      startPointerWorld,
      startCornerWorld,
      handleEl: target,
      moved: false,
    };
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    this.cb.onDraggingChange(true);
  };

  private readonly handleWarpPointerMove = (e: PointerEvent): void => {
    if (!this.warpDrag || this.warpDrag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const state = this.cb.getState();
    const ref = computeReferenceDimensions(state.images, state.fitReference, geometryReferenceIndex(state));
    const { point, viewport } = this.getLocalPoint(
      e.clientX,
      e.clientY,
      state,
      this.warpDrag.paneIndex,
    );
    const scale = this.renderer.getEffectiveScale(state, this.warpDrag.paneIndex);
    const currentPointerWorld = screenToWorld(point, viewport, ref, state.panX, state.panY, scale);
    const offset = getImageOffset(state, state.warpTargetIndex);

    // Preserve the exact grab point relative to handle center
    const deltaX = currentPointerWorld.x - this.warpDrag.startPointerWorld.x;
    const deltaY = currentPointerWorld.y - this.warpDrag.startPointerWorld.y;
    if (Math.hypot(deltaX, deltaY) > 0.5) {
      this.warpDrag.moved = true;
    }
    this.cb.onWarpCornerPreview(this.warpDrag.corner, {
      x: Math.round(this.warpDrag.startCornerWorld.x + deltaX - offset.x),
      y: Math.round(this.warpDrag.startCornerWorld.y + deltaY - offset.y),
    });
  };

  private readonly handleWarpPointerUp = (e: PointerEvent): void => {
    if (!this.warpDrag || this.warpDrag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const { corner, handleEl, paneIndex, moved } = this.warpDrag;
    this.warpDrag = null;
    try {
      if (handleEl.hasPointerCapture(e.pointerId)) {
        handleEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }

    // WCAG 2.5.2 Pointer Cancellation: releasing outside the stage viewport aborts selection & geometry
    const state = this.cb.getState();
    const vpEl =
      state.mode === 'side-by-side' && paneIndex !== undefined
        ? (this.renderer.getPaneViewport(paneIndex) ?? this.stageViewport)
        : this.stageViewport;
    const vpRect = vpEl.getBoundingClientRect();
    const releasedInside =
      vpRect.width === 0 ||
      (e.clientX >= vpRect.left &&
        e.clientX <= vpRect.right &&
        e.clientY >= vpRect.top &&
        e.clientY <= vpRect.bottom);

    if (!releasedInside) {
      this.suppressNextWarpClick = true;
      this.cb.onWarpDragCancel();
      this.cb.onDraggingChange(false);
      return;
    }

    if (moved) {
      this.cb.onWarpDragCommit(corner);
    } else {
      this.cb.onWarpCornerSelect(corner);
      this.cb.onWarpDragCommit(corner);
    }
    this.cb.onDraggingChange(false);
  };

  private readonly handleWarpPointerCancel = (e: PointerEvent): void => {
    if (!this.warpDrag || this.warpDrag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const { handleEl } = this.warpDrag;
    this.warpDrag = null;
    this.suppressNextWarpClick = true;
    try {
      if (handleEl.hasPointerCapture(e.pointerId)) {
        handleEl.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    this.cb.onWarpDragCancel();
    this.cb.onDraggingChange(false);
  };

  private readonly handleWarpLostCapture = (e: PointerEvent): void => {
    if (!this.warpDrag || this.warpDrag.pointerId !== e.pointerId) return;
    this.warpDrag = null;
    this.suppressNextWarpClick = true;
    this.cb.onWarpDragCancel();
    this.cb.onDraggingChange(false);
  };

  private readonly handleWarpFocusIn = (e: FocusEvent): void => {
    if (this.warpDrag) return;
    const target = closestInShadow<HTMLButtonElement>(this.shadow, e.target, '.warp-handle');
    if (!target) return;
    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;
    this.cb.onWarpCornerFocus(corner);
  };

  private readonly handleWarpKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.warpDrag) {
      e.preventDefault();
      e.stopPropagation();
      const { handleEl, pointerId } = this.warpDrag;
      this.warpDrag = null;
      try {
        if (handleEl.hasPointerCapture(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
      this.cb.onWarpDragCancel();
      this.cb.onDraggingChange(false);
      return;
    }

    const target = closestInShadow<HTMLButtonElement>(this.shadow, e.target, '.warp-handle');
    if (!target) return;
    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;

    this.cb.onWarpCornerSelect(corner);
    const step = e.shiftKey ? 10 : 1;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.cb.onWarpCornerNudge(corner, -step, 0);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.cb.onWarpCornerNudge(corner, step, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.cb.onWarpCornerNudge(corner, 0, -step);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.cb.onWarpCornerNudge(corner, 0, step);
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      this.cb.onWarpCornerReset(corner);
    }
  };
}

export { ZOOM_FACTOR };
