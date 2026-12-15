/**
 * Criterion 3, accessibility checks on `layout.html` (plan §7.3, §3.4, §3.8): page-wide axe (so
 * detached panels are scanned) in every mode and the listed states, ARIA snapshots, the Chromium
 * accessibility tree over CDP, a focus-ring contrast probe, Focus Not Obscured, reflow, text
 * spacing, 200% text, forced colours, the cross-root IDREF audit, keyboard scrolling of the demo's
 * scrollers and the Sidebar width radio group. The cross-engine projects run this file too: the
 * default-state axe scan, the ARIA snapshots and the light/dark checks run in all three engines.
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { announced, spyAnnouncer } from './panels-helpers';
import { checkStep, focusStop, frames, openDemo, resizeTo, setDemoMode, setImages, tabUntil } from './layout-demo-helpers';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MODES = ['side-by-side', 'toggle', 'fade', 'wipe', 'onion-skin', 'difference'];

async function axe(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' > ')).join(', ')}`);
}

const chromiumOnly = (browserName: string) => test.skip(browserName !== 'chromium', 'Chromium run (the default state runs in every engine)');

test.describe('axe, page-wide', () => {
  test('default state, Wide and Narrow (every engine)', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900, query: 'images=mismatch' });
    expect(await axe(page)).toEqual([]);
    await resizeTo(page, 390, 844);
    expect(await axe(page)).toEqual([]);
  });

  test('every mode, all panels detached', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 1440, height: 900 });
    for (const mode of MODES) {
      await setDemoMode(page, mode);
      expect(await axe(page), mode).toEqual([]);
    }
  });

  test('inspector detached + no-toolbar; a waiting and an empty panel; Help from the detached toolbar', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 1440, height: 900 });
    await page.locator('#p-hdr-toolbar').getByRole('button', { name: 'Keyboard shortcuts and help' }).click();
    await expect(page.locator('#cmp-a dialog.shortcuts-dialog')).toBeVisible();
    expect(await axe(page), 'Help open').toEqual([]);
    await page.keyboard.press('Escape');
    // A second toolbar panel waits; no-status-bar empties the status panel
    await page.evaluate(() => {
      const p = document.createElement('y11n-compare-panel');
      p.id = 'p-extra';
      p.setAttribute('for', 'cmp-a');
      p.setAttribute('region', 'toolbar');
      document.querySelector('#sidebar .stack')!.append(p);
      document.getElementById('cmp-a')!.setAttribute('no-status-bar', '');
    });
    await frames(page, 3);
    await expect(page.locator('#p-extra')).toHaveAttribute('y11n-state', /waiting/);
    await expect(page.locator('#p-ftr-status')).toHaveAttribute('y11n-state', /empty/);
    expect(await axe(page), 'waiting + empty').toEqual([]);
    await page.evaluate(() => {
      document.getElementById('p-extra')!.remove();
      document.getElementById('cmp-a')!.removeAttribute('no-status-bar');
      document.getElementById('cmp-a')!.setAttribute('no-toolbar', '');
    });
    await frames(page, 3);
    await expect(page.locator('#p-side-inspector')).toHaveAttribute('y11n-state', /attached/);
    expect(await axe(page), 'no-toolbar, inspector detached').toEqual([]);
  });

  test('theme="dark" and OS dark (no theme) with all panels detached (every engine)', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900, query: 'theme=dark' });
    await expect(page.locator('#p-hdr-toolbar')).toHaveAttribute('y11n-state', /theme-dark/);
    expect(await page.locator('#p-hdr-toolbar').evaluate((p) => getComputedStyle(p).colorScheme)).toContain('dark');
    expect(await axe(page), 'theme=dark').toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openDemo(page, { width: 1440, height: 900 });
    expect(await axe(page), 'OS dark').toEqual([]);
  });

  test('1-image empty state and an error card in the 800×320 stage: axe, text and Retry reachable', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 800, height: 320, query: 'images=one', wait: 'ready' });
    await page.waitForFunction(() => document.getElementById('cmp-a')!.shadowRoot!.querySelector('.empty-state:not([hidden])') !== null);
    expect(await axe(page), 'empty').toEqual([]);
    expect(await checkStep(page, { reach: true })).toEqual([]);
    await page.evaluate(() => {
      (document.getElementById('cmp-a') as HTMLElement & { images: unknown }).images = [
        { src: '/missing-a.png', alt: 'Missing A', label: 'Missing A' },
        { src: '/missing-b.png', alt: 'Missing B', label: 'Missing B' },
      ];
    });
    const retry = page.locator('#cmp-a').getByRole('button', { name: /Retry/ }).first();
    await expect(retry).toBeVisible();
    expect(await axe(page), 'error').toEqual([]);
    await retry.focus();
    expect(await retry.evaluate((b) => {
      const r = b.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight;
    })).toBe(true);
  });
});

test.describe('ARIA snapshots', () => {
  test('header, sidebar and footer while attached (prefixed names), then after release (original names)', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900, query: 'images=mismatch' });
    await expect(page.locator('#hdr')).toMatchAriaSnapshot(`
      - banner "Toolbar and demo settings":
        - group /Homepage redesign. Comparison controls/:
          - group "Comparison mode":
            - button "Side-by-Side" [pressed]
            - button "Toggle"
        - button "Demo settings" [expanded=false]
    `);
    await expect(page.locator('#sidebar')).toMatchAriaSnapshot(`
      - complementary "Mode options and Transform & Align":
        - group /Homepage redesign. Mode options/
        - region /Homepage redesign. Transform and alignment settings/
    `);
    await expect(page.locator('#ftr')).toMatchAriaSnapshot(`
      - contentinfo "Status":
        - group /Homepage redesign. Status/:
          - button "Stretch to match"
    `);
    // Release: all regions in place
    await page.locator('#settings-btn').click();
    await page.getByRole('radio', { name: 'All regions in place' }).check();
    await page.keyboard.press('Escape');
    await frames(page, 3);
    await expect(page.locator('#stage-cell')).toMatchAriaSnapshot(`
      - region "Homepage redesign":
        - group "Comparison controls":
          - group "Comparison mode"
        - group "Mode options"
    `);
    expect(await page.locator('#cmp-a .status-bar').getAttribute('role')).toBeNull();
  });
});

test.describe('Chromium accessibility tree (CDP)', () => {
  type AXNode = { role?: { value: string }; name?: { value: string }; properties?: Array<{ name: string; value: { value: unknown } }>; ignored?: boolean };

  async function tree(page: Page): Promise<AXNode[]> {
    const cdp = await page.context().newCDPSession(page);
    const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: AXNode[] };
    await cdp.detach();
    return nodes.filter((n) => !n.ignored);
  }
  const prop = (n: AXNode, name: string) => n.properties?.find((p) => p.name === name)?.value.value;
  const find = (nodes: AXNode[], role: string, name: string | RegExp) =>
    nodes.find((n) => n.role?.value === role && (typeof name === 'string' ? n.name?.value === name : name.test(n.name?.value ?? '')));

  test('prefixed names, group roles, pressed states and the focused node; retarget with focus in the inspector', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 1440, height: 900 });
    let nodes = await tree(page);
    expect(find(nodes, 'group', 'Homepage redesign: Comparison controls')).toBeTruthy();
    expect(find(nodes, 'group', 'Homepage redesign: Mode options')).toBeTruthy();
    expect(find(nodes, 'region', 'Homepage redesign: Transform and alignment settings')).toBeTruthy();
    expect(find(nodes, 'group', 'Comparison mode')).toBeTruthy();
    expect(prop(find(nodes, 'button', 'Side-by-Side')!, 'pressed')).toBe('true');
    expect(prop(find(nodes, 'button', 'Fade')!, 'pressed')).toBe('false');

    await page.locator('#p-hdr-toolbar').getByRole('button', { name: 'Fade' }).focus();
    await page.keyboard.press('Enter');
    nodes = await tree(page);
    const fade = find(nodes, 'button', 'Fade')!;
    expect(prop(fade, 'pressed')).toBe('true');
    expect(prop(fade, 'focused')).toBe(true);

    // Retarget to the other comparison with focus inside the inspector (after the mode announcement settled)
    await page.waitForTimeout(500);
    await spyAnnouncer(page, 'cmp-a');
    await page.locator('#p-side-inspector').getByRole('button', { name: 'Align center', exact: true }).focus();
    await page.evaluate(() => (window as unknown as { layoutDemo: { showComparison(id: string): void } }).layoutDemo.showComparison('cmp-b'));
    await frames(page, 4);
    nodes = await tree(page);
    expect(find(nodes, 'group', 'Logo variants: Comparison controls')).toBeTruthy();
    expect(find(nodes, 'region', 'Logo variants: Transform and alignment settings')).toBeTruthy();
    expect(find(nodes, 'group', /^Homepage redesign: /)).toBeFalsy();
    expect(await announced(page)).toEqual([]);
  });

  test('toolbar detached, inspector in place: no aria-controls, opening is announced', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 1440, height: 900, query: 'inspector=inplace' });
    await spyAnnouncer(page, 'cmp-a');
    const btn = page.locator('#p-hdr-toolbar [data-action="toggle-inspector"]');
    expect(await btn.getAttribute('aria-controls')).toBeNull();
    await btn.focus();
    await page.keyboard.press('Enter');
    const nodes = await tree(page);
    const t = find(nodes, 'button', 'Transform & Align')!;
    expect(prop(t, 'expanded')).toBe(true);
    expect(prop(t, 'focused')).toBe(true);
    expect(t.properties?.some((p) => p.name === 'controls')).toBe(false);
    expect((await announced(page)).join(' | ')).toMatch(/Transform and Align opened beside the image/);
  });
});

test.describe('focus indicators', () => {
  /** WCAG relative-luminance contrast of two CSS colours (computed rgb()/rgba() strings) */
  const contrastFn = `(a, b) => {
    const p = (c) => (c.match(/[\\d.]+/g) || []).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const L = (c) => { const [r, g, b] = p(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [x, y] = [L(a), L(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  }`;

  for (const scheme of ['light', 'dark', 'os-dark'] as const) {
    test(`ring contrast ≥ 3:1 for every control in a detached region (${scheme})`, async ({ page }) => {
      if (scheme === 'os-dark') await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
      await openDemo(page, { width: 1440, height: 900, query: `images=mismatch${scheme === 'dark' ? '&theme=dark' : scheme === 'light' ? '&theme=light' : ''}` });
      await page.keyboard.press('Shift'); // keyboard modality: script focus matches :focus-visible
      const bad = await page.evaluate((src) => {
        const contrast = new Function(`return (${src})`)() as (a: string, b: string) => number;
        const out: string[] = [];
        const bgBehind = (el: Element): string => {
          for (let n: Element | null = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null); n; n = n.parentElement ?? ((n.getRootNode() as ShadowRoot).host ?? null)) {
            const c = getComputedStyle(n).backgroundColor;
            const a = c.startsWith('rgba') ? Number(c.match(/[\d.]+/g)![3]) : 1;
            if (a > 0.5) return c;
          }
          return getComputedStyle(document.body).backgroundColor;
        };
        for (const panel of document.querySelectorAll('y11n-compare-panel[y11n-state~="attached"]')) {
          for (const el of panel.shadowRoot!.querySelectorAll<HTMLElement>('button, select, input')) {
            if (!el.checkVisibility() || el.matches(':disabled') || el.tabIndex < 0) continue;
            el.focus();
            const cs = getComputedStyle(el);
            if (cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) < 1) {
              out.push(`${panel.id} ${el.getAttribute('aria-label') ?? el.textContent?.trim()}: no outline`);
              continue;
            }
            const ratio = contrast(cs.outlineColor, bgBehind(el));
            if (ratio < 3) out.push(`${panel.id} ${el.getAttribute('aria-label') ?? el.textContent?.trim()}: ${ratio.toFixed(2)} (${cs.outlineColor} on ${bgBehind(el)})`);
          }
        }
        return out;
      }, contrastFn);
      expect(bad).toEqual([]);
    });
  }

  test('the ring of the first and last control of every region is not clipped (frames reset with ::part(base))', async ({ page }) => {
    for (const [w, h] of [
      [1440, 900],
      [390, 640],
    ] as const) {
      await openDemo(page, { width: w, height: h, query: 'images=mismatch' });
      await page.keyboard.press('Shift');
      // Focus each first/last control, let the engine scroll (WebKit scrolls after focus()), then measure
      const targets = await page.evaluate(() => {
        const w = window as unknown as { __ringTargets: HTMLElement[] };
        w.__ringTargets = [];
        for (const panel of document.querySelectorAll<HTMLElement>('y11n-compare-panel[y11n-state~="attached"]:not([y11n-state~="empty"])')) {
          const list = [...panel.shadowRoot!.querySelectorAll<HTMLElement>('button, select, input')].filter((e) => e.checkVisibility() && !e.matches(':disabled') && e.tabIndex >= 0);
          for (const el of new Set([list[0], list[list.length - 1]])) if (el) w.__ringTargets.push(el);
        }
        return w.__ringTargets.length;
      });
      const bad: string[] = [];
      for (let i = 0; i < targets; i++) {
        await page.evaluate((i) => (window as unknown as { __ringTargets: HTMLElement[] }).__ringTargets[i]!.focus(), i);
        await frames(page, 3);
        await page.waitForTimeout(50);
        bad.push(
          ...(await page.evaluate((i) => {
            const out: string[] = [];
            const el = (window as unknown as { __ringTargets: HTMLElement[] }).__ringTargets[i]!;
            const panel = (el.getRootNode() as ShadowRoot).host as HTMLElement;
            const flatParent = (n: Element): Element | null => (n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentElement);
            const cs = getComputedStyle(el);
            const grow = Math.max(0, parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset));
            const b = el.getBoundingClientRect();
            const ring = { l: b.left - grow, t: b.top - grow, r: b.right + grow, btm: b.bottom + grow };
            for (let n = flatParent(panel); n; n = flatParent(n)) {
              const ns = getComputedStyle(n);
              if (ns.overflowX === 'visible' && ns.overflowY === 'visible') continue;
              const nb = n.getBoundingClientRect();
              const box = { l: nb.left + n.clientLeft, t: nb.top + n.clientTop, r: nb.left + n.clientLeft + n.clientWidth, btm: nb.top + n.clientTop + n.clientHeight };
              if (ring.l < box.l - 0.5 || ring.t < box.t - 0.5 || ring.r > box.r + 0.5 || ring.btm > box.btm + 0.5) {
                out.push(`${panel.id} ${el.getAttribute('aria-label') ?? el.textContent?.trim()} ring clipped by #${n.id || n.localName}: ring ${JSON.stringify(ring)} box ${JSON.stringify(box)}`);
              }
            }
            return out;
          }, i)),
        );
      }
      expect(bad, `${w}×${h}`).toEqual([]);
    }
  });

  test('Focus Not Obscured (2.4.11): capped Narrow bars, the scrolling sidebar inspector, and a scrolling .root at 200% text', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 390, height: 480, query: 'images=mismatch' });
    expect(await checkStep(page, { reach: true })).toEqual([]);
    await resizeTo(page, 800, 320);
    expect(await checkStep(page, { reach: true })).toEqual([]);
    await openDemo(page, { width: 390, height: 640, textScale: 200, query: 'images=six' });
    expect(await checkStep(page, { reach: true, allowRootScroll: true })).toEqual([]);
  });
});

test.describe('reflow, text spacing, text size, forced colours', () => {
  test('320×256 (400% zoom): no horizontal scroll; a real Tab walk reaches and reveals every control', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 320, height: 256 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const problems: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < 160; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        let el: Element | null = document.activeElement;
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
        if (!el || el === document.body) return null;
        const b = el.getBoundingClientRect();
        return { key: `${(el.getRootNode() as ShadowRoot).host?.id}|${el.id}|${el.getAttribute('aria-label') ?? el.textContent?.trim()}`, ok: b.bottom > 0 && b.top < innerHeight && b.left >= -1 && b.right <= innerWidth + 1 };
      });
      if (!r) continue;
      if (seen.has(r.key)) break;
      seen.add(r.key);
      if (!r.ok) problems.push(r.key);
    }
    expect(problems).toEqual([]);
    expect(seen.size).toBeGreaterThan(20);
  });

  test('WCAG 1.4.12 text spacing: no control clipped at 1440×900, 800×320 and 390×640 (mismatched images too)', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    for (const query of ['', 'images=mismatch']) {
      for (const [w, h] of [
        [1440, 900],
        [800, 320],
        [390, 640],
      ] as const) {
        await openDemo(page, { width: w, height: h, query });
        const clipped = await page.evaluate(() => {
          const css = '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-block-end: 2em !important; }';
          const roots: Array<Document | ShadowRoot> = [document];
          const walk = (r: ParentNode) => {
            for (const el of r.querySelectorAll('*')) if (el.shadowRoot) {
              roots.push(el.shadowRoot);
              walk(el.shadowRoot);
            }
          };
          walk(document);
          for (const r of roots) {
            const s = document.createElement('style');
            s.textContent = css;
            (r === document ? document.head : r).append(s);
          }
          return new Promise<string[]>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const out: string[] = [];
                for (const r of roots) {
                  for (const el of r.querySelectorAll<HTMLElement>('button, select, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), label')) {
                    if (!el.checkVisibility() || el.closest('#settings')) continue;
                    if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
                      out.push(`${(el.getRootNode() as ShadowRoot).host?.id ?? 'page'} ${el.localName} "${el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)}" ${el.scrollWidth}×${el.scrollHeight} in ${el.clientWidth}×${el.clientHeight}`);
                    }
                  }
                }
                resolve(out);
              }),
            ),
          );
        });
        expect(clipped, `${w}×${h} ${query}`).toEqual([]);
      }
    }
  });

  test('200% text: no button clips its label; every control stays reachable (.root may scroll)', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    for (const [w, h] of [
      [1440, 900],
      [800, 320],
      [390, 844],
    ] as const) {
      await openDemo(page, { width: w, height: h, textScale: 200 });
      const clipped = await page.evaluate(() => {
        const out: string[] = [];
        const walk = (r: ParentNode) => {
          for (const el of r.querySelectorAll<HTMLElement>('*')) {
            if (el.shadowRoot) walk(el.shadowRoot);
            if (el.localName === 'button' && el.checkVisibility() && el.scrollWidth > el.clientWidth + 1) out.push(`${el.getAttribute('aria-label') ?? el.textContent?.trim()}`);
          }
        };
        walk(document.getElementById('app')!);
        return out;
      });
      expect(clipped, `${w}×${h}`).toEqual([]);
      expect(await checkStep(page, { reach: true, allowRootScroll: true, sbs: false }), `${w}×${h}`).toEqual([]);
    }
  });

  test('forced colours: a dark-themed panel uses system colours', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await openDemo(page, { width: 1440, height: 900, query: 'theme=dark' });
    const v = await page.evaluate(() => {
      const p = document.getElementById('p-hdr-toolbar')!;
      const cs = getComputedStyle(p);
      return { accent: cs.getPropertyValue('--_accent').trim(), surface: cs.getPropertyValue('--_surface').trim(), focus: cs.getPropertyValue('--_focus-ring').trim() };
    });
    expect(v).toEqual({ accent: 'Highlight', surface: 'Canvas', focus: 'Highlight' });
  });
});

test.describe('IDREFs and the demo scrollers', () => {
  for (const query of ['', 'inspector=inplace', 'view=inplace', 'toolbar=responsive']) {
    test(`every IDREF resolves in its own root (${query || 'default'})`, async ({ page }) => {
      await openDemo(page, { width: query === 'toolbar=responsive' ? 390 : 1440, height: 844, query });
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        const check = (r: Document | ShadowRoot) => {
          for (const el of r.querySelectorAll('*')) {
            if (el.shadowRoot) check(el.shadowRoot);
            for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-owns', 'aria-activedescendant', 'aria-errormessage', 'for']) {
              const v = el.getAttribute(attr);
              if (!v || (attr === 'for' && el.localName !== 'label' && el.localName !== 'output')) continue;
              for (const id of v.split(/\s+/)) if (!r.getElementById(id)) out.push(`${el.localName}[${attr}=${id}] in ${r === document ? 'document' : (r as ShadowRoot).host.id}`);
            }
          }
        };
        check(document);
        return out;
      });
      expect(bad).toEqual([]);
    });
  }

  for (const [scroller, w, h] of [
    ['hdr', 320, 320],
    ['sidebar', 800, 320],
    ['sheet', 390, 844],
  ] as const) {
    test(`#${scroller} at ${w}×${h}: a named tab stop; End reveals its last static text`, async ({ page }) => {
      await openDemo(page, { width: w, height: h, query: 'images=mismatch' });
      await expect(page.locator(`#${scroller}`)).toHaveAttribute('tabindex', '0');
      await page.evaluate(() => {
        const s = document.createElement('div');
        s.id = 'tab-start';
        s.tabIndex = -1;
        document.body.prepend(s);
        s.focus();
      });
      await tabUntil(page, (s) => s.zone === scroller);
      expect((await focusStop(page)).tag).toMatch(/header|aside|section/);
      await page.keyboard.press('End');
      const lastText = () => page.evaluate((id) => {
        const sc = document.getElementById(id)!;
        let last: Text | null = null;
        const walk = (r: Node) => {
          const it = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
          for (let n = it.nextNode(); n; n = it.nextNode()) {
            if (n.nodeType === 3 && n.textContent!.trim() && (n.parentElement?.checkVisibility() ?? false) && !n.parentElement!.closest('.visually-hidden')) last = n as Text;
            if ((n as Element).shadowRoot) walk((n as Element).shadowRoot!);
          }
        };
        walk(sc);
        if (!last) return 'no text';
        const range = document.createRange();
        range.selectNodeContents(last);
        const b = range.getBoundingClientRect();
        const box = sc.getBoundingClientRect();
        return b.bottom <= box.bottom + 1 && b.top >= box.top - 1 ? 'ok' : `"${(last as Text).textContent!.trim()}" at ${b.top}–${b.bottom} outside ${box.top}–${box.bottom}`;
      }, scroller);
      // Keyboard scrolling may animate
      await expect.poll(lastText, { timeout: 3000 }).toBe('ok');
    });
  }

  test('scroll shadows show only toward hidden content', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900 });
    const shadows = () =>
      page.locator('#sidebar').evaluate((s) => ({
        top: getComputedStyle(s, '::before').opacity,
        bottom: getComputedStyle(s, '::after').opacity,
        overflow: s.scrollHeight > s.clientHeight,
      }));
    expect(await shadows()).toEqual({ top: '0', bottom: '1', overflow: true });
    await page.locator('#sidebar').evaluate((s) => (s.scrollTop = s.scrollHeight));
    await frames(page, 2);
    expect(await shadows()).toEqual({ top: '1', bottom: '0', overflow: true });
    await resizeTo(page, 2560, 1440);
    expect(await shadows()).toEqual({ top: '0', bottom: '0', overflow: false });
    expect(await page.locator('#sidebar').getAttribute('tabindex')).toBeNull();
  });

  test('Sidebar width radio group sets the width by click alone (2.5.7)', async ({ page }) => {
    await openDemo(page, { width: 1440, height: 900 });
    await page.locator('#settings-btn').click();
    for (const [name, px] of [
      ['Narrow (240px)', 240],
      ['Wide (400px)', 400],
      ['Medium (320px)', 320],
    ] as const) {
      await page.getByText(name).click();
      await frames(page, 2);
      expect(await page.locator('#sidebar').evaluate((s) => s.getBoundingClientRect().width)).toBe(px);
      await expect(page.locator('#splitter')).toHaveAttribute('aria-valuenow', String(px));
    }
    // Escape closes the settings and returns focus to the button
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings')).toBeHidden();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('settings-btn');
    await expect(page.locator('#settings-btn')).toHaveAttribute('aria-expanded', 'false');
  });

  test('the header toolbar panel takes exactly the room beside the settings button (flex: 1 1 0)', async ({ page }) => {
    await openDemo(page, { width: 720, height: 600 });
    const m = await page.evaluate(() => {
      const row = document.getElementById('hdr-row')!.getBoundingClientRect();
      const p = document.getElementById('p-hdr-toolbar')!.getBoundingClientRect();
      const b = document.getElementById('settings-wrap')!.getBoundingClientRect();
      return { p: p.width, b: b.width, row: row.width };
    });
    expect(m.b).toBe(44);
    expect(m.p).toBeCloseTo(m.row - 44 - 8 - 8, 0);
    expect(m.p).toBeGreaterThanOrEqual(656);
  });

  test('6 panes too tight for the preferred size show the hint', async ({ page, browserName }) => {
    chromiumOnly(browserName);
    await openDemo(page, { width: 320, height: 320, query: 'images=six' });
    await setImages(page, 6);
    await expect(page.locator('#sheet .fit-hint')).toHaveText(/Too small for 6 side-by-side images/);
    await setDemoMode(page, 'toggle');
    await frames(page, 3);
    await expect(page.locator('#sheet .fit-hint')).toBeHidden();
  });
});
