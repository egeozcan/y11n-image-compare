import { describe, expect, it } from 'vitest';
import {
  diffPublicationTransition,
  INITIAL_DIFF_PUBLICATION,
  type DiffOutcome,
  type DiffPublicationEvent,
  type DiffPublicationState,
} from '../../src/core/diff-publication';

const ready = (signature: string, percent = 50): DiffOutcome => ({
  signature,
  status: 'ready',
  percentChanged: percent,
  label: `${percent}%`,
  sampled: false,
  inconclusive: false,
  reason: null,
  baseIndex: 0,
  compareIndex: 1,
});

const unavailable = (signature: string, reason: DiffOutcome['reason']): DiffOutcome => ({
  ...ready(signature),
  status: 'unavailable',
  percentChanged: null,
  label: null,
  reason,
});

function run(events: DiffPublicationEvent[], start: DiffPublicationState = INITIAL_DIFF_PUBLICATION) {
  let state = start;
  const published = [];
  for (const e of events) {
    const r = diffPublicationTransition(state, e);
    state = r.state;
    if (r.publish) published.push(r.publish);
  }
  return { state, published };
}

describe('measure-diff transition table', () => {
  it('row 1: disable publishes unavailable/disabled at once and clears the summary', () => {
    const { state, published } = run([{ type: 'outcome', outcome: ready('s1') }, { type: 'disable' }]);
    expect(published.map((p) => [p.status, p.reason])).toEqual([
      ['ready', null],
      ['unavailable', 'disabled'],
    ]);
    expect(published[1]).toMatchObject({ percentChanged: null, label: null, revision: 1 });
    expect(state.summary).toBeNull();
  });

  it('row 2: a pair below two images is unavailable/too-few-images, never stale', () => {
    const { state, published } = run([
      { type: 'outcome', outcome: ready('s1') },
      { type: 'too-few', signature: 'n:1' },
      { type: 'too-few', signature: 'n:1' },
    ]);
    expect(published.map((p) => [p.status, p.reason])).toEqual([
      ['ready', null],
      ['unavailable', 'too-few-images'],
    ]);
    expect(state.summary?.status).toBe('unavailable');
    expect(published[1]).toMatchObject({ baseIndex: null, compareIndex: null, revision: 1 });
  });

  it('row 3: a committed input change publishes stale once, carrying the same revision', () => {
    const { state, published } = run([
      { type: 'outcome', outcome: ready('s1') },
      { type: 'inputs', signature: 's2' },
      { type: 'inputs', signature: 's3' },
    ]);
    expect(published.map((p) => p.status)).toEqual(['ready', 'stale']);
    expect(published[1]).toMatchObject({ revision: 1, percentChanged: null, label: null });
    expect(state.summary?.status).toBe('stale');
  });

  it('row 4: the same inputs (metadata-only change) publish nothing', () => {
    const { published } = run([
      { type: 'outcome', outcome: ready('s1') },
      { type: 'inputs', signature: 's1' },
    ]);
    expect(published).toHaveLength(1);
  });

  it('row 5: enabling with nothing settled publishes nothing', () => {
    const { state, published } = run([{ type: 'enable', cached: null }]);
    expect(published).toEqual([]);
    expect(state.summary).toBeNull();
  });

  it('row 6: enabling with a cached result publishes it once, including a terminal unavailable', () => {
    const { published } = run([{ type: 'enable', cached: unavailable('s1', 'cors-blocked') }]);
    expect(published.map((p) => [p.status, p.reason, p.revision])).toEqual([['unavailable', 'cors-blocked', 0]]);
    const again = run([{ type: 'outcome', outcome: ready('s1') }, { type: 'disable' }, { type: 'enable', cached: ready('s1') }]);
    expect(again.published.map((p) => p.status)).toEqual(['ready', 'unavailable', 'ready']);
    expect(again.published[2]!.revision).toBe(2);
  });

  it('row 7: nothing more while stale', () => {
    const { published } = run([
      { type: 'outcome', outcome: ready('s1') },
      { type: 'inputs', signature: 's2' },
      { type: 'inputs', signature: 's2' },
    ]);
    expect(published.map((p) => p.status)).toEqual(['ready', 'stale']);
  });

  it('row 8: every new outcome advances revision; an equal one is deduplicated; equal values for new inputs are new', () => {
    const { published } = run([
      { type: 'outcome', outcome: ready('s1', 50) },
      { type: 'outcome', outcome: ready('s1', 50) },
      { type: 'inputs', signature: 's2' },
      { type: 'outcome', outcome: ready('s2', 50) },
    ]);
    expect(published.map((p) => [p.status, p.revision])).toEqual([
      ['ready', 1],
      ['stale', 1],
      ['ready', 2],
    ]);
  });

  it('unavailable is deduplicated by inputs and reason, and a second broken pair still publishes', () => {
    const { published } = run([
      { type: 'outcome', outcome: unavailable('s1', 'load-failed') },
      { type: 'outcome', outcome: unavailable('s1', 'load-failed') },
      { type: 'outcome', outcome: unavailable('s2', 'load-failed') },
    ]);
    expect(published).toHaveLength(2);
    expect(published.every((p) => p.revision === 0)).toBe(true);
  });

  it('returning to measured inputs while stale publishes a new revision', () => {
    const { published } = run([
      { type: 'outcome', outcome: ready('s1') },
      { type: 'inputs', signature: 's2' },
      { type: 'outcome', outcome: ready('s1') },
    ]);
    expect(published.map((p) => [p.status, p.revision])).toEqual([
      ['ready', 1],
      ['stale', 1],
      ['ready', 2],
    ]);
  });

  it('details are frozen', () => {
    const { published } = run([{ type: 'outcome', outcome: ready('s1') }]);
    expect(Object.isFrozen(published[0])).toBe(true);
  });

  it('row 9: an unavailable summary stays put while the same sources reload (Retry)', () => {
    const { published } = run([
      { type: 'outcome', outcome: unavailable('p1#loading', 'load-failed') },
      { type: 'inputs', signature: 'p1#retrying' },
      { type: 'inputs', signature: 'p1#loaded' },
      { type: 'outcome', outcome: ready('p1#loaded') },
    ]);
    expect(published.map((p) => p.status)).toEqual(['unavailable', 'ready']);
  });

  it('an unavailable summary goes stale when the pair or sources change', () => {
    const { published } = run([
      { type: 'outcome', outcome: unavailable('p1#x', 'load-failed') },
      { type: 'inputs', signature: 'p2#x' },
    ]);
    expect(published.map((p) => p.status)).toEqual(['unavailable', 'stale']);
  });
});
