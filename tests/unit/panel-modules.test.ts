import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Y11N_CUSTOM_PROPERTIES } from '../../src/component/custom-properties';
import { COMPONENT_CSS } from '../../src/component/styles';
import { toolbarGroupHidden } from '../../src/core/state';

const source = (path: string) => readFileSync(resolve(process.cwd(), 'src', path), 'utf8');

/** Module specifiers a file imports at runtime (`import type …` and type-only re-exports excluded) */
function runtimeImports(text: string): string[] {
  const out: string[] = [];
  const re = /^\s*(import|export)\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm;
  for (const m of text.matchAll(re)) {
    if (m[2]) continue;
    const clause = m[3]!.trim();
    // `import { type A, type B }`: still type-only
    const names = clause.replace(/^\{|\}$/g, '').split(',').map((n) => n.trim()).filter(Boolean);
    if (clause.startsWith('{') && names.every((n) => n.startsWith('type '))) continue;
    out.push(m[4]!);
  }
  for (const m of text.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) out.push(m[1]!);
  for (const m of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]!);
  return [...new Set(out)].sort();
}

describe('module boundaries (the panel is a separate bundle)', () => {
  it('y11n-compare-panel.ts imports only the protocol and the boot CSS at runtime', () => {
    expect(runtimeImports(source('component/y11n-compare-panel.ts'))).toEqual(['./panel-boot-css', './panel-protocol']);
  });

  it('panel.ts imports only the panel element at runtime', () => {
    expect(runtimeImports(source('panel.ts'))).toEqual(['./component/y11n-compare-panel']);
  });

  it('region-host.ts imports only the protocol, custom properties and dom-utils at runtime', () => {
    const allowed = ['../core/dom-utils', './custom-properties', './panel-protocol'];
    for (const spec of runtimeImports(source('component/region-host.ts'))) expect(allowed).toContain(spec);
  });

  it('panel-protocol.ts and panel-boot-css.ts import nothing', () => {
    expect(runtimeImports(source('component/panel-protocol.ts'))).toEqual([]);
    expect(runtimeImports(source('component/panel-boot-css.ts'))).toEqual([]);
  });

  it('the protocol module holds only Symbol.for keys (no plain Symbol())', () => {
    const text = source('component/panel-protocol.ts').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    expect(text).not.toMatch(/(^|[^.\w])Symbol\(/);
    expect(text.match(/Symbol\.for\(/g)?.length).toBeGreaterThan(0);
  });

  it('the import parser sees runtime and type-only imports apart', () => {
    expect(runtimeImports("import { a, type B } from './x';\nimport type { C } from './y';\nimport { type D } from './z';")).toEqual(['./x']);
  });
});

describe('Y11N_CUSTOM_PROPERTIES', () => {
  it('lists every public custom property the stylesheet and renderer read', () => {
    const fromCss = new Set([...COMPONENT_CSS.matchAll(/var\((--y11n-[a-z0-9-]+)/g)].map((m) => m[1]!));
    // Set on a panel, never carried over from the comparison
    fromCss.delete('--y11n-panel-fallback-inline-size');
    const fromRenderer = [...source('component/stage-renderer.ts').matchAll(/'(--y11n-[a-z0-9-]+)'/g)].map((m) => m[1]!);
    const expected = new Set([...fromCss, ...fromRenderer]);
    expect([...Y11N_CUSTOM_PROPERTIES].sort()).toEqual([...expected].sort());
  });
});

describe('toolbarGroupHidden (one writer per toolbar group, in place or detached)', () => {
  const cases: Array<[groupOff: boolean, toolbarOn: boolean, detached: boolean, hidden: boolean]> = [
    [false, true, false, false],
    [false, true, true, false],
    // In place, no-toolbar hides the group through its .toolbar parent, not by itself
    [false, false, false, false],
    // Detached, no-toolbar must hide it directly
    [false, false, true, true],
    [true, true, false, true],
    [true, true, true, true],
    [true, false, false, true],
    [true, false, true, true],
  ];
  for (const [groupOff, toolbarOn, detached, hidden] of cases) {
    it(`groupOff=${groupOff} toolbarOn=${toolbarOn} detached=${detached} → ${hidden}`, () => {
      expect(toolbarGroupHidden({ groupOff, toolbarOn, detached })).toBe(hidden);
    });
  }
});
