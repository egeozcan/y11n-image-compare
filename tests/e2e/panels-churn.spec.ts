/**
 * Churn stress test (flexible-layout plan §7.4 (b)), Chromium: 200 seeded random operations on two
 * comparisons and their panels — retarget, `inactive`, remove / re-add panels and targets, remove a
 * focused panel, `hidden` / `inert` on the target, `region`, `theme`, `layout`,
 * `inspector-placement` (including `start` while the inspector is detached) and a framework move
 * of the target during a pointer drag on a detached Fade slider — asserting after every step that
 * each region is home or in exactly one panel, no placeholder is orphaned, `detachedRegions`
 * matches the DOM, and released panels hold no listeners on their shadow roots.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openPanels } from './panels-helpers';

// Y11N_CHURN_SEED reruns with another seed (e.g. to reproduce a failure found elsewhere)
const SEED = Number(process.env['Y11N_CHURN_SEED'] ?? 0x5eed3b);
const STEPS = 200;

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPS = [
  'add-panel',
  'add-panel',
  'retarget',
  'toggle-inactive',
  'remove-panel',
  'remove-focused-panel',
  'remove-target',
  're-add-target',
  'toggle-hidden',
  'toggle-inert',
  'change-region',
  'change-theme',
  'change-layout',
  'change-placement',
  'drag-move-target',
] as const;
type Op = (typeof OPS)[number];

/** Counts listeners per ShadowRoot (signals included), installed before any page script */
async function instrumentListeners(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Entry = { type: string; listener: unknown; capture: boolean };
    const map = new WeakMap<EventTarget, Entry[]>();
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    const capture = (o: unknown) => (typeof o === 'boolean' ? o : Boolean((o as { capture?: boolean } | undefined)?.capture));
    EventTarget.prototype.addEventListener = function (type: string, listener: unknown, options?: unknown) {
      if (this instanceof ShadowRoot && listener) {
        const list = map.get(this) ?? [];
        map.set(this, list);
        const entry = { type, listener, capture: capture(options) };
        if (!list.some((e) => e.type === type && e.listener === listener && e.capture === entry.capture)) {
          const signal = (options as { signal?: AbortSignal } | undefined)?.signal;
          if (!signal?.aborted) {
            list.push(entry);
            signal?.addEventListener('abort', () => {
              const i = list.indexOf(entry);
              if (i >= 0) list.splice(i, 1);
            });
          }
        }
      }
      return add.call(this, type, listener as EventListener, options as AddEventListenerOptions);
    };
    EventTarget.prototype.removeEventListener = function (type: string, listener: unknown, options?: unknown) {
      if (this instanceof ShadowRoot) {
        const list = map.get(this);
        const c = capture(options);
        const i = list ? list.findIndex((e) => e.type === type && e.listener === listener && e.capture === c) : -1;
        if (i >= 0) list!.splice(i, 1);
      }
      return remove.call(this, type, listener as EventListener, options as EventListenerOptions);
    };
    (window as unknown as { listenerCount(root: ShadowRoot): number }).listenerCount = (root) => map.get(root)?.length ?? 0;
  });
}

/** Runs one operation in the page; `r` are random numbers for its choices */
async function runOp(page: Page, op: Op, r: number[]): Promise<string> {
  if (op === 'drag-move-target') return dragAndMove(page);
  return page.evaluate(
    ({ op, r }) => {
      type Cmp = HTMLElement & { theme: string; mode: string };
      type Panel = HTMLElement & { target: HTMLElement | null; inactive: boolean; region: string | null; attached: boolean };
      const w = window as unknown as { removedTargets: Cmp[]; nextPanel: number };
      w.removedTargets ??= [];
      w.nextPanel ??= 0;
      const pick = <T,>(list: readonly T[], x: number): T | undefined => list[Math.floor(x * list.length)];
      const targets = () => [...document.querySelectorAll<Cmp>('y11n-image-compare')];
      const panels = () => [...document.querySelectorAll<Panel>('y11n-compare-panel')];
      const containers = ['header', 'sidebar', 'footer'];
      const regions = ['toolbar', 'mode-switcher', 'view-controls', 'controls', 'inspector', 'status-bar', 'status'];
      switch (op) {
        case 'add-panel': {
          if (panels().length >= 9) return 'skip (9 panels)';
          const p = document.createElement('y11n-compare-panel') as Panel;
          p.setAttribute('region', pick(regions, r[0]!)!);
          const t = pick(targets(), r[1]!);
          if (t && r[2]! < 0.5) p.target = t;
          else p.setAttribute('for', r[2]! < 0.75 ? 'cmp' : 'cmp2');
          p.dataset['test'] = `p${w.nextPanel++}`;
          document.getElementById(pick(containers, r[3]!)!)!.append(p);
          return `add ${p.dataset['test']} ${p.getAttribute('region')}`;
        }
        case 'retarget': {
          const p = pick(panels(), r[0]!);
          if (!p) return 'skip';
          const all = [...targets(), ...w.removedTargets];
          const t = r[1]! < 0.25 ? null : (pick(all, r[2]!) ?? null);
          p.target = t;
          return `retarget ${p.dataset['test']} → ${t?.id ?? 'for'}`;
        }
        case 'toggle-inactive': {
          const p = pick(panels(), r[0]!);
          if (!p) return 'skip';
          if (r[1]! < 0.3) p.toggleAttribute('hidden');
          else p.inactive = !p.inactive;
          return `inactive/hidden ${p.dataset['test']}`;
        }
        case 'remove-panel': {
          const p = pick(panels(), r[0]!);
          if (!p) return 'skip';
          p.remove();
          return `remove ${p.dataset['test']}`;
        }
        case 'remove-focused-panel': {
          const p = pick(panels().filter((x) => x.attached), r[0]!);
          if (!p) return 'skip';
          const control = p.shadowRoot!.querySelector<HTMLElement>('button:not([hidden]), input, select');
          control?.focus();
          p.remove();
          return `remove focused ${p.dataset['test']}`;
        }
        case 'remove-target': {
          const t = pick(targets(), r[0]!);
          if (!t || targets().length < 2) return 'skip';
          t.remove();
          w.removedTargets.push(t);
          return `remove target ${t.id}`;
        }
        case 're-add-target': {
          const t = w.removedTargets.shift();
          if (!t) return 'skip';
          document.querySelector('main')!.prepend(t);
          return `re-add target ${t.id}`;
        }
        case 'toggle-hidden': {
          const t = pick(targets(), r[0]!);
          t?.toggleAttribute('hidden');
          return `hidden ${t?.id}`;
        }
        case 'toggle-inert': {
          const t = pick(targets(), r[0]!);
          t?.toggleAttribute('inert');
          return `inert ${t?.id}`;
        }
        case 'change-region': {
          const p = pick(panels(), r[0]!);
          if (!p) return 'skip';
          p.setAttribute('region', pick(regions, r[1]!)!);
          return `region ${p.dataset['test']} ${p.getAttribute('region')}`;
        }
        case 'change-theme': {
          const t = pick(targets(), r[0]!);
          const v = pick(['dark', 'light', 'foo', null], r[1]!);
          if (v === null) t?.removeAttribute('theme');
          else t?.setAttribute('theme', v!);
          return `theme ${t?.id} ${v}`;
        }
        case 'change-layout': {
          const t = pick(targets(), r[0]!);
          if (t?.getAttribute('layout') === 'fill') t.removeAttribute('layout');
          else t?.setAttribute('layout', 'fill');
          return `layout ${t?.id}`;
        }
        case 'change-placement': {
          const t = pick(targets(), r[0]!);
          t?.setAttribute('inspector-placement', pick(['auto', 'end', 'start', 'bottom'], r[1]!)!);
          return `placement ${t?.id} ${t?.getAttribute('inspector-placement')}`;
        }
        default:
          return 'unknown';
      }
    },
    { op, r },
  );
}

/** A pointer drag on a detached Fade slider while a framework moves the comparison (one task) */
async function dragAndMove(page: Page): Promise<string> {
  const prepared = await page.evaluate(() => {
    type Cmp = HTMLElement & { mode: string };
    type Panel = HTMLElement & { target: HTMLElement | null; attached: boolean; region: string | null };
    const t = document.querySelector<Cmp>('y11n-image-compare');
    if (!t) return null;
    t.removeAttribute('hidden');
    t.removeAttribute('inert');
    t.mode = 'fade';
    let p = [...document.querySelectorAll<Panel>('y11n-compare-panel')].find(
      (x) => x.attached && x.region === 'controls' && (x.target ?? document.getElementById(x.getAttribute('for') ?? '')) === t,
    );
    if (!p) {
      p = document.createElement('y11n-compare-panel') as Panel;
      p.setAttribute('region', 'controls');
      p.dataset['test'] = 'drag-panel';
      p.target = t;
      document.getElementById('footer')!.append(p);
    }
    if (!p.attached) return null;
    p.dataset['dragging'] = '1';
    return t.id;
  });
  if (!prepared) return 'drag skip';
  await page.waitForTimeout(50);
  const slider = page.locator('[data-dragging="1"]').locator('[data-ref="fade-slider"]');
  const box = await slider.boundingBox();
  if (!box) {
    await page.evaluate(() => document.querySelector('[data-dragging="1"]')?.removeAttribute('data-dragging'));
    return 'drag skip (not visible)';
  }
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2, { steps: 3 });
  // A framework re-parents the comparison within one task
  await page.evaluate((id) => {
    const t = document.getElementById(id)!;
    const main = document.querySelector('main')!;
    main.append(t);
  }, prepared);
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 3 });
  await page.mouse.up();
  const clean = await page.evaluate((id) => {
    const t = document.getElementById(id) as HTMLElement & { fade: number };
    const p = document.querySelector<HTMLElement>('[data-dragging="1"]')!;
    p.removeAttribute('data-dragging');
    const slider = p.shadowRoot!.querySelector<HTMLInputElement>('[data-ref="fade-slider"]');
    return {
      dragging: t.matches(':state(dragging)'),
      synced: slider ? Number(slider.value) === t.fade : true,
      detached: (t as unknown as { detachedRegions: string[] }).detachedRegions.includes('controls'),
    };
  }, prepared);
  expect(clean.dragging, 'no stuck drag state').toBe(false);
  expect(clean.synced, 'slider and fade agree').toBe(true);
  // A move within the task never churns ownership
  expect(clean.detached, 'controls still detached after a framework move').toBe(true);
  return `drag + move ${prepared}`;
}

/** Invariants after every step; returns a list of violations */
async function checkInvariants(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const SELECTOR: Record<string, string> = {
      toolbar: '.toolbar',
      'mode-switcher': '.mode-group',
      'view-controls': '[part~="view-controls"]',
      controls: '[data-ref="mode-bar"]',
      inspector: '#y11n-inspector',
      'status-bar': '.status-bar',
    };
    type Panel = HTMLElement & { attached: boolean; region: string | null };
    const w = window as unknown as {
      removedTargets?: HTMLElement[];
      listenerCount(root: ShadowRoot): number;
      regionNodes?: WeakMap<HTMLElement, Record<string, HTMLElement>>;
    };
    w.regionNodes ??= new WeakMap();
    const all = [...document.querySelectorAll<HTMLElement>('y11n-image-compare'), ...(w.removedTargets ?? [])];
    const panels = [...document.querySelectorAll<Panel>('y11n-compare-panel')];
    const isFrame = (n: Node | null): n is HTMLElement => n instanceof HTMLElement && n.matches('.root.panel');
    for (const t of all) {
      let nodes = w.regionNodes.get(t);
      if (!nodes) {
        // Captured once per comparison (all of them were home before any panel existed)
        nodes = {};
        for (const [r, sel] of Object.entries(SELECTOR)) nodes[r] = t.shadowRoot!.querySelector<HTMLElement>(sel)!;
        w.regionNodes.set(t, nodes);
      }
      const detached: string[] = [];
      for (const [region, node] of Object.entries(nodes)) {
        if (!node) {
          problems.push(`${t.id}: ${region} node missing`);
          continue;
        }
        const parent = node.parentNode;
        if (isFrame(parent)) {
          detached.push(region);
          const host = (parent.getRootNode() as ShadowRoot).host as Panel;
          if (!host.isConnected) problems.push(`${t.id}: ${region} in a disconnected panel`);
          if (host.region !== region) problems.push(`${t.id}: ${region} in a panel for ${host.region}`);
          if (!host.attached) problems.push(`${t.id}: ${region} in a panel that does not report attached`);
          if (parent.children.length !== 1) problems.push(`${t.id}: panel frame holds ${parent.children.length} nodes`);
        } else {
          // Home: in the main root, or a sub-region inside the toolbar wherever it is
          const sub = region === 'mode-switcher' || region === 'view-controls';
          const home = sub ? parent === nodes['toolbar'] : node.getRootNode() === t.shadowRoot;
          if (!home) problems.push(`${t.id}: ${region} neither home nor in a panel frame`);
        }
      }
      if (t.isConnected) {
        const reported = (t as unknown as { detachedRegions: string[] }).detachedRegions;
        if (reported.join() !== detached.join()) problems.push(`${t.id}: detachedRegions ${reported} vs DOM ${detached}`);
      } else if (detached.length > 0) {
        problems.push(`${t.id}: disconnected (a task or more) but still has detached ${detached}`);
      }
      // Placeholders: one per detached region except the inspector, none otherwise
      const comments: string[] = [];
      const walk = (root: Node) => {
        const it = document.createNodeIterator(root, NodeFilter.SHOW_COMMENT);
        for (let c = it.nextNode(); c; c = it.nextNode()) comments.push((c.textContent ?? '').trim());
      };
      walk(t.shadowRoot!);
      if (nodes['toolbar'] && nodes['toolbar'].getRootNode() !== t.shadowRoot) walk(nodes['toolbar']);
      for (const region of Object.keys(SELECTOR)) {
        const n = comments.filter((c) => c === `y11n ${region}`).length;
        const want = detached.includes(region) && region !== 'inspector' ? 1 : 0;
        if (n !== want) problems.push(`${t.id}: ${n} placeholder(s) for ${region}, expected ${want}`);
      }
    }
    for (const p of panels) {
      const count = w.listenerCount(p.shadowRoot!);
      if (!p.attached && count !== 0) problems.push(`${p.dataset['test']}: released but ${count} listener(s) on its root`);
      if (p.attached && count === 0) problems.push(`${p.dataset['test']}: attached but its root delegates no clicks`);
    }
    return problems;
  });
}

test('200 seeded random operations keep every invariant', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await instrumentListeners(page);
  await openPanels(page);
  await page.evaluate(() => {
    const second = document.createElement('y11n-image-compare') as HTMLElement & { images: unknown };
    second.id = 'cmp2';
    second.setAttribute('label', 'Second comparison');
    const first = document.getElementById('cmp') as HTMLElement & { images: unknown };
    document.querySelector('main')!.append(second);
    second.images = first.images;
  });
  // Capture the home nodes of both comparisons before any panel exists
  expect(await checkInvariants(page)).toEqual([]);

  const rand = mulberry32(SEED);
  const log: string[] = [];
  for (let step = 0; step < STEPS; step++) {
    // Every 20th step is the drag + framework move, so it always runs several times
    const op: Op = step % 20 === 19 ? 'drag-move-target' : OPS[Math.floor(rand() * OPS.length)]!;
    const r = [rand(), rand(), rand(), rand()];
    console.log(`${step}: ${op} ${r.map((x) => x.toFixed(2)).join(",")}`);
    log.push(`${step}: ${await runOp(page, op, r)}`);
    console.log(log.at(-1));
    // Deferred releases (microtasks) and observers (a task) settle
    await page.evaluate(() => new Promise((res) => setTimeout(res, 0)));
    const problems = await checkInvariants(page);
    expect(problems, `after ${log.slice(-3).join(' | ')}`).toEqual([]);
  }
  expect(log.filter((l) => l.includes('drag + move')).length).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});
