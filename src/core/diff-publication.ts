import type { DiffChangeDetail, DiffUnavailableReason } from '../types';

/**
 * `measure-diff` publication rules (the release plan's transition table), as one pure function of
 * (state, event). The element feeds it events at notification boundaries and dispatches whatever
 * it returns as `y11n-diff-change`; `diffSummary` is `state.summary`.
 */

export interface DiffPublicationState {
  readonly summary: DiffChangeDetail | null;
  /** Counter of published measurements (`ready`); 0 until the first */
  readonly revision: number;
  /** Staleness signature of the inputs the summary describes (null when there is no summary) */
  readonly signature: string | null;
  /** Identity of the last delivered result, for deduplication */
  readonly lastDelivered: string | null;
}

/** A settled Difference outcome for a set of inputs */
export interface DiffOutcome {
  readonly signature: string;
  readonly status: 'ready' | 'unavailable';
  readonly percentChanged: number | null;
  readonly label: string | null;
  readonly sampled: boolean;
  readonly inconclusive: boolean;
  readonly reason: DiffUnavailableReason | null;
  readonly baseIndex: number | null;
  readonly compareIndex: number | null;
}

export type DiffPublicationEvent =
  /** Row 1: the attribute was removed or set to "false" */
  | { readonly type: 'disable' }
  /** Row 2: the pair dropped below two images */
  | { readonly type: 'too-few'; readonly signature: string }
  /** Rows 3, 4 and 7: committed inputs observed at a notification boundary */
  | { readonly type: 'inputs'; readonly signature: string }
  /** Rows 5 and 6: the attribute was turned on, with the outcome already settled for the current inputs, if any */
  | { readonly type: 'enable'; readonly cached: DiffOutcome | null }
  /** Row 8 (and row 10's delivery): a Difference computation settled for the current inputs */
  | { readonly type: 'outcome'; readonly outcome: DiffOutcome };

export const INITIAL_DIFF_PUBLICATION: DiffPublicationState = Object.freeze({
  summary: null,
  revision: 0,
  signature: null,
  lastDelivered: null,
});

/**
 * Signatures are `<identity>#<detail>`: the identity names the pair and its sources, the detail the
 * load state and geometry.
 */
function identityPart(signature: string | null): string {
  if (signature === null) return '';
  const i = signature.indexOf('#');
  return i < 0 ? signature : signature.slice(0, i);
}

function freezeDetail(detail: DiffChangeDetail): DiffChangeDetail {
  return Object.freeze({ ...detail });
}

function outcomeKey(o: DiffOutcome): string {
  return JSON.stringify([o.signature, o.status, o.reason, o.percentChanged, o.label, o.sampled, o.inconclusive]);
}

function deliver(
  state: DiffPublicationState,
  outcome: DiffOutcome,
): { state: DiffPublicationState; publish: DiffChangeDetail | null } {
  const key = outcomeKey(outcome);
  // Equal to the last delivered result while the summary still describes it: nothing new
  if (key === state.lastDelivered && state.summary !== null && state.summary.status !== 'stale') {
    return { state, publish: null };
  }
  const revision = outcome.status === 'ready' ? state.revision + 1 : state.revision;
  const detail = freezeDetail({
    status: outcome.status,
    revision,
    percentChanged: outcome.status === 'ready' ? outcome.percentChanged : null,
    label: outcome.status === 'ready' ? outcome.label : null,
    sampled: outcome.status === 'ready' && outcome.sampled,
    inconclusive: outcome.status === 'ready' && outcome.inconclusive,
    reason: outcome.status === 'ready' ? null : outcome.reason,
    baseIndex: outcome.baseIndex,
    compareIndex: outcome.compareIndex,
  });
  return {
    state: { summary: detail, revision, signature: outcome.signature, lastDelivered: key },
    publish: detail,
  };
}

export function diffPublicationTransition(
  state: DiffPublicationState,
  event: DiffPublicationEvent,
): { state: DiffPublicationState; publish: DiffChangeDetail | null } {
  switch (event.type) {
    case 'disable': {
      // A lifecycle event, not a result: published at once, even mid-drag; the summary clears first
      const detail = freezeDetail({
        status: 'unavailable',
        revision: state.revision,
        percentChanged: null,
        label: null,
        sampled: false,
        inconclusive: false,
        reason: 'disabled',
        baseIndex: null,
        compareIndex: null,
      });
      return {
        state: { summary: null, revision: state.revision, signature: null, lastDelivered: null },
        publish: detail,
      };
    }
    case 'too-few':
      // Never `stale`: unavailable for these inputs
      return deliver(state, {
        signature: event.signature,
        status: 'unavailable',
        percentChanged: null,
        label: null,
        sampled: false,
        inconclusive: false,
        reason: 'too-few-images',
        baseIndex: null,
        compareIndex: null,
      });
    case 'inputs': {
      const s = state.summary;
      // Row 4 (same inputs) and row 7 (already stale): nothing
      if (s === null || s.status === 'stale' || state.signature === event.signature) {
        return { state, publish: null };
      }
      // An unavailable summary describes the pair and its sources, not their load state: Retry or
      // a decode does not make it stale (row 9), only another pair or other sources do
      if (s.status === 'unavailable' && identityPart(state.signature) === identityPart(event.signature)) {
        return { state, publish: null };
      }
      const detail = freezeDetail({
        status: 'stale',
        revision: state.revision,
        percentChanged: null,
        label: null,
        sampled: false,
        inconclusive: false,
        reason: null,
        baseIndex: s.baseIndex,
        compareIndex: s.compareIndex,
      });
      return { state: { ...state, summary: detail }, publish: detail };
    }
    case 'enable':
      // Row 5: nothing pending is published; row 6: the settled outcome, once
      return event.cached ? deliver({ ...state, lastDelivered: null }, event.cached) : { state, publish: null };
    case 'outcome':
      return deliver(state, event.outcome);
  }
}
