import { describe, expect, it } from 'vitest';
import { COMPONENT_CSS } from '../../src/component/styles';
import base from './fixtures/base-css-rules.json';
import { parseCssRules, type CssRule } from './helpers/css-rules';

// Pages without the new attributes must see exactly the base stylesheet: every base rule is kept
// unchanged and in order, and every added rule is gated by one of the new host attributes.
const GATES = ['[layout', '[inspector-placement', '[y11n-panel'];
const key = (r: CssRule) => JSON.stringify([r.chain, r.selector, r.body]);

/** Splits a selector list at its top-level commas (not inside `:is(…)` and the like) */
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

describe('COMPONENT_CSS gating', () => {
  const baseRules = (base as { rules: CssRule[] }).rules;
  const rules = parseCssRules(COMPONENT_CSS);

  it('parses the base fixture', () => {
    expect(baseRules.length).toBeGreaterThan(200);
  });

  it('keeps every base rule unchanged and in the same relative order', () => {
    let at = 0;
    const missing: string[] = [];
    for (const rule of baseRules) {
      const k = key(rule);
      let j = at;
      while (j < rules.length && key(rules[j]!) !== k) j++;
      if (j === rules.length) missing.push(k);
      else at = j + 1;
    }
    expect(missing).toEqual([]);
  });

  it('gates every new rule by [layout, [inspector-placement or [y11n-panel', () => {
    const remaining = new Map<string, number>();
    for (const r of baseRules) remaining.set(key(r), (remaining.get(key(r)) ?? 0) + 1);
    const ungated: string[] = [];
    for (const r of rules) {
      const k = key(r);
      const n = remaining.get(k) ?? 0;
      if (n > 0) {
        remaining.set(k, n - 1);
        continue;
      }
      const chain = [...r.chain, r.selector].join(' ');
      // Every selector of a selector list must be gated, not just one of them
      const selectorsGated = splitSelectors(r.selector).every((sel) => GATES.some((g) => sel.includes(g)));
      if (!selectorsGated || !GATES.some((g) => chain.includes(g))) ungated.push(chain);
    }
    expect(ungated).toEqual([]);
  });

  it('adds new rules (the check is not vacuous)', () => {
    expect(rules.length).toBeGreaterThan(baseRules.length);
  });

  it('contains no :state( selector', () => {
    expect(COMPONENT_CSS).not.toContain(':state(');
  });
});
