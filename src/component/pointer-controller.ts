import {
  clampPan,
  computeReferenceDimensions,
  screenToWorld,
  zoomAndPanPinch,
  zoomAroundScreenPoint,
} from '../core/math';
import { canCompare } from '../core/state';
import type { CompareState, Point2D, WarpCornerKey } from '../types';
import type { StageRenderer } from './stage-renderer';

const CLICK_MOVE_THRESHOLD_PX = 6;
const CLICK_MAX_DURATION_MS = 400;
const KEYBOARD_PAN_STEP = 20;
const KEYBOARD_PAN_FAST_STEP = 80;
const ZOOM_FACTOR = 1.25;

export interface PointerControllerCallbacks {
  getState: () => CompareState;
  onPan: (panX: number, panY: number) => void;
  onZoom: (zoom: number, panX: number, panY: number) => void;
  onZoomStep: (direction: 1 | -1) => void;
  onZoomFit: () => void;
  onZoomActual: () => void;
  onResetView: () => void;
  onToggleStep: (direction: 1 | -1) => void;
  onSelectIndex: (index: number) => void;
  onCrosshairMove: (worldPt: Point2D | null) => void;
  onWarpCornerSelect: (corner: WarpCornerKey) => void;
  onWarpCornerMove: (corner: WarpCornerKey, worldPt: Point2D) => void;
  onWarpCornerNudge: (corner: WarpCornerKey, dx: number, dy: number) => void;
  onWarpCornerReset: (corner: WarpCornerKey) => void;
  onWarpCornerFocus: (corner: WarpCornerKey) => void;
  onDraggingChange: (dragging: boolean) => void;
  onOpenHelp: () => void;
}

interface ActivePointer {
  id: number;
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
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startTime: number;
    paneIndex?: number;
    moved: boolean;
  } | null = null;

  private pinchStart: {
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
  } | null = null;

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
    this.bind();
  }

  private bind(): void {
    this.stageViewport.addEventListener('pointerdown', this.handleStagePointerDown);
    this.stageViewport.addEventListener('pointermove', this.handleStagePointerMove);
    this.stageViewport.addEventListener('pointerup', this.handleStagePointerUp);
    this.stageViewport.addEventListener('pointercancel', this.handleStagePointerUp);
    this.stageViewport.addEventListener('pointerleave', this.handleStagePointerLeave);
    this.stageViewport.addEventListener('wheel', this.handleWheel, { passive: false });
    this.stageViewport.addEventListener('keydown', this.handleStageKeyDown);

    this.warpOverlay.addEventListener('pointerdown', this.handleWarpPointerDown);
    this.warpOverlay.addEventListener('pointermove', this.handleWarpPointerMove);
    this.warpOverlay.addEventListener('pointerup', this.handleWarpPointerUp);
    this.warpOverlay.addEventListener('pointercancel', this.handleWarpPointerUp);
    this.warpOverlay.addEventListener('keydown', this.handleWarpKeyDown);
    this.warpOverlay.addEventListener('focusin', this.handleWarpFocusIn);
  }

  public resetInteractionState(): void {
    this.activePointers.clear();
    this.dragStart = null;
    this.pinchStart = null;
    this.warpDrag = null;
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
    this.stageViewport.removeEventListener('wheel', this.handleWheel);
    this.stageViewport.removeEventListener('keydown', this.handleStageKeyDown);

    this.warpOverlay.removeEventListener('pointerdown', this.handleWarpPointerDown);
    this.warpOverlay.removeEventListener('pointermove', this.handleWarpPointerMove);
    this.warpOverlay.removeEventListener('pointerup', this.handleWarpPointerUp);
    this.warpOverlay.removeEventListener('pointercancel', this.handleWarpPointerUp);
    this.warpOverlay.removeEventListener('keydown', this.handleWarpKeyDown);
    this.warpOverlay.removeEventListener('focusin', this.handleWarpFocusIn);
  }

  private isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false;
    return target.closest('button, input, select, textarea, a, label, .sbs-pane-header') !== null;
  }

  private findPaneIndex(target: EventTarget | null): number | undefined {
    if (!(target instanceof Element)) return undefined;
    const paneEl = target.closest<HTMLElement>('[data-pane-index]');
    if (!paneEl) return undefined;
    const parsed = Number(paneEl.dataset['paneIndex']);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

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
    const width = rect.width > 10 ? rect.width : 640;
    const height = rect.height > 10 ? rect.height : 420;
    return {
      point: { x: clientX - rect.left, y: clientY - rect.top },
      viewport: { width, height },
    };
  }

  private readonly handleStagePointerDown = (e: PointerEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // Never initiate pan/toggle when clicking pane header buttons or error Retry buttons
    if (this.isInteractiveTarget(e.target)) return;

    const paneIndex = this.findPaneIndex(e.target);
    this.activePointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });

    try {
      this.stageViewport.setPointerCapture(e.pointerId);
    } catch {
      // Ignore in synthetic test environments
    }

    if (this.activePointers.size === 2) {
      // Start 2-finger pinch zoom
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.dragStart = null;
      this.pinchStart = {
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
        startX: e.clientX,
        startY: e.clientY,
        startPanX: state.panX,
        startPanY: state.panY,
        startTime: Date.now(),
        paneIndex,
        moved: false,
      };
    }
  };

  private readonly handleStagePointerMove = (e: PointerEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;

    // Update synced crosshair in Side-by-Side mode on hover
    if (state.mode === 'side-by-side' && state.syncCrosshair && !this.dragStart && !this.pinchStart) {
      const paneIndex = this.findPaneIndex(e.target);
      if (paneIndex !== undefined && !this.isInteractiveTarget(e.target)) {
        const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
        const { point, viewport } = this.getLocalPoint(e.clientX, e.clientY, state, paneIndex);
        const scale = this.renderer.getEffectiveScale(state, paneIndex);
        const worldPt = screenToWorld(point, viewport, ref, state.panX, state.panY, scale);
        this.cb.onCrosshairMove(worldPt);
      } else {
        this.cb.onCrosshairMove(null);
      }
    }

    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
    }

    // Pinch zoom + simultaneous two-finger midpoint pan
    if (this.pinchStart && this.activePointers.size >= 2) {
      const pts = [...this.activePointers.values()];
      const p1 = pts[0]!;
      const p2 = pts[1]!;
      const dist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y));
      const ratio = dist / this.pinchStart.distance;
      const targetZoom = this.pinchStart.startZoom * ratio;
      const midClientX = (p1.x + p2.x) / 2;
      const midClientY = (p1.y + p2.y) / 2;
      const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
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
      const result = zoomAndPanPinch(
        startLocal.point,
        currentLocal.point,
        currentLocal.viewport,
        ref,
        this.pinchStart.startPanX,
        this.pinchStart.startPanY,
        this.pinchStart.startZoom,
        targetZoom,
      );
      this.cb.onZoom(result.zoom, result.panX, result.panY);
      return;
    }

    // Single-pointer drag pan
    if (this.dragStart && this.dragStart.pointerId === e.pointerId) {
      const dx = e.clientX - this.dragStart.startX;
      const dy = e.clientY - this.dragStart.startY;
      const travel = Math.hypot(dx, dy);

      if (!this.dragStart.moved && travel >= CLICK_MOVE_THRESHOLD_PX) {
        this.dragStart.moved = true;
        this.stageViewport.classList.add('is-dragging');
        this.cb.onDraggingChange(true);
      }

      if (this.dragStart.moved) {
        const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
        const vp = this.renderer.getViewportDimensions(state, this.dragStart.paneIndex);
        const scale = this.renderer.getEffectiveScale(state, this.dragStart.paneIndex);
        const clamped = clampPan(
          this.dragStart.startPanX + dx / scale,
          this.dragStart.startPanY + dy / scale,
          vp,
          ref,
          scale,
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
      const duration = Date.now() - this.dragStart.startTime;
      const wasClick =
        e.type === 'pointerup' &&
        !this.dragStart.moved &&
        duration <= CLICK_MAX_DURATION_MS;

      this.dragStart = null;
      this.stageViewport.classList.remove('is-dragging');
      this.cb.onDraggingChange(false);

      // Click-to-toggle with clean click-vs-drag disambiguation
      if (wasClick && canCompare(state) && state.mode === 'toggle') {
        this.cb.onToggleStep(e.shiftKey ? -1 : 1);
      }
    }

    if (this.activePointers.size < 2 && this.pinchStart) {
      this.pinchStart = null;
      this.stageViewport.classList.remove('is-dragging');
      this.cb.onDraggingChange(false);
    }
  };

  private readonly handleStagePointerLeave = (): void => {
    const state = this.cb.getState();
    if (state.crosshairWorld !== null) {
      this.cb.onCrosshairMove(null);
    }
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    const state = this.cb.getState();
    if (!canCompare(state)) return;

    // Ctrl/Cmd + wheel (including trackpad pinch-to-zoom) ALWAYS zooms.
    // Plain wheel scrolls the page normally unless opt-in wheelToZoom is enabled.
    const shouldZoom = e.ctrlKey || e.metaKey || state.wheelToZoom;
    if (!shouldZoom) return;

    e.preventDefault();
    const paneIndex = this.findPaneIndex(e.target);
    const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
    const { point, viewport } = this.getLocalPoint(e.clientX, e.clientY, state, paneIndex);
    const currentScale = this.renderer.getEffectiveScale(state, paneIndex);
    const deltaPx =
      e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const zoomMultiplier = Math.exp(-deltaPx * 0.0025);
    const result = zoomAroundScreenPoint(
      point,
      viewport,
      ref,
      state.panX,
      state.panY,
      currentScale,
      currentScale * zoomMultiplier,
    );
    this.cb.onZoom(result.zoom, result.panX, result.panY);
  };

  /**
   * WCAG 2.1.4 Character Key Shortcuts compliance:
   * Single-character shortcuts ONLY activate when the stage viewport element itself
   * is the active element inside the shadow root AND shortcuts are enabled.
   */
  private readonly handleStageKeyDown = (e: KeyboardEvent): void => {
    const state = this.cb.getState();
    if (this.shadow.activeElement !== this.stageViewport) return;
    if (!canCompare(state)) return;

    // Non-character spatial keys (Arrows, Space/Enter in toggle mode) always work on focused stage
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const stepPx = e.shiftKey ? KEYBOARD_PAN_FAST_STEP : KEYBOARD_PAN_STEP;
      const scale = this.renderer.getEffectiveScale(state);
      const deltaWorld = stepPx / scale;
      const dx = e.key === 'ArrowLeft' ? deltaWorld : e.key === 'ArrowRight' ? -deltaWorld : 0;
      const dy = e.key === 'ArrowUp' ? deltaWorld : e.key === 'ArrowDown' ? -deltaWorld : 0;
      const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
      const vp = this.renderer.getViewportDimensions(state);
      const clamped = clampPan(state.panX + dx, state.panY + dy, vp, ref, scale);
      this.cb.onPan(clamped.panX, clamped.panY);
      return;
    }

    if ((e.key === ' ' || e.key === 'Enter') && state.mode === 'toggle') {
      e.preventDefault();
      this.cb.onToggleStep(e.shiftKey ? -1 : 1);
      return;
    }

    // Single-character shortcuts respect the user-configurable disable toggle
    if (!state.shortcutsEnabled) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      this.cb.onZoomStep(1);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      this.cb.onZoomStep(-1);
    } else if (e.key === '0') {
      e.preventDefault();
      this.cb.onResetView();
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      this.cb.onZoomFit();
    } else if (e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      this.cb.onZoomActual();
    } else if (e.key === '[') {
      e.preventDefault();
      this.cb.onToggleStep(-1);
    } else if (e.key === ']') {
      e.preventDefault();
      this.cb.onToggleStep(1);
    } else if (e.key === '?') {
      e.preventDefault();
      this.cb.onOpenHelp();
    } else if (e.key >= '1' && e.key <= '6') {
      const idx = Number(e.key) - 1;
      if (idx < state.images.length) {
        e.preventDefault();
        this.cb.onSelectIndex(idx);
      }
    }
  };

  // ---------- Sibling Warp Handle Drag & Keyboard ----------

  private readonly handleWarpPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.warp-handle') : null;
    if (!target) return;

    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;

    e.stopPropagation();
    const state = this.cb.getState();
    this.cb.onWarpCornerSelect(corner);

    const paneIndex = state.mode === 'side-by-side' ? state.warpTargetIndex : undefined;
    this.warpDrag = { pointerId: e.pointerId, corner, paneIndex };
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
    const ref = computeReferenceDimensions(state.images, state.fitReference, state.referenceIndex);
    const { point, viewport } = this.getLocalPoint(
      e.clientX,
      e.clientY,
      state,
      this.warpDrag.paneIndex,
    );
    const scale = this.renderer.getEffectiveScale(state, this.warpDrag.paneIndex);
    const worldPt = screenToWorld(point, viewport, ref, state.panX, state.panY, scale);
    const offset = state.offsets[state.warpTargetIndex] ?? { x: 0, y: 0 };
    this.cb.onWarpCornerMove(this.warpDrag.corner, {
      x: Math.round(worldPt.x - offset.x),
      y: Math.round(worldPt.y - offset.y),
    });
  };

  private readonly handleWarpPointerUp = (e: PointerEvent): void => {
    if (!this.warpDrag || this.warpDrag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.warp-handle') : null;
    try {
      if (target && target.hasPointerCapture(e.pointerId)) {
        target.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    this.warpDrag = null;
    this.cb.onDraggingChange(false);
  };

  private readonly handleWarpFocusIn = (e: FocusEvent): void => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.warp-handle') : null;
    if (!target) return;
    const corner = target.dataset['corner'] as WarpCornerKey | undefined;
    if (!corner) return;
    this.cb.onWarpCornerFocus(corner);
  };

  private readonly handleWarpKeyDown = (e: KeyboardEvent): void => {
    const target = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.warp-handle') : null;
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
