/**
 * Engine facts the flexible-layout plan relies on (docs/plans/2026-12-14-flexible-layout.md,
 * §"Code facts" and §3.6): moving a region between shadow roots with `moveBefore` keeps focus;
 * with `insertBefore` focus is lost, with a `blur` in Blink and silently in Gecko and WebKit.
 * If one of these fails, the engine changed and the plan's focus handling must be revisited.
 */
import { expect, test, type Page } from '@playwright/test';

interface MoveProbe {
  /** The input is still focused after the move (its new shadow root reports it active) */
  focusKept: boolean;
  /** Events the input received during the move, in order */
  events: string[];
  /** `isConnected` of the input at the moment `blur` fired (null: no blur) */
  connectedAtBlur: boolean | null;
  /** The typed draft survived */
  value: string;
}

/** Two shadow roots; root A holds a region with a focused text input that has a typed draft */
async function setUp(page: Page): Promise<void> {
  await page.setContent('<div id="a"></div><div id="b"></div>');
  await page.evaluate(() => {
    const rootA = document.getElementById('a')!.attachShadow({ mode: 'open' });
    document.getElementById('b')!.attachShadow({ mode: 'open' });
    const region = document.createElement('div');
    region.className = 'region';
    const input = document.createElement('input');
    input.type = 'text';
    region.append(input);
    rootA.append(region);
    input.focus();
  });
  // A real user edit: `change` is pending until the field is left
  await page.keyboard.type('12');
}

async function move(page: Page, method: 'moveBefore' | 'insertBefore'): Promise<MoveProbe> {
  return page.evaluate((method) => {
    const rootA = document.getElementById('a')!.shadowRoot!;
    const rootB = document.getElementById('b')!.shadowRoot!;
    const region = rootA.querySelector('.region')!;
    const input = region.querySelector('input')!;
    const events: string[] = [];
    let connectedAtBlur: boolean | null = null;
    for (const type of ['blur', 'focusout', 'focus', 'focusin', 'change']) {
      input.addEventListener(type, () => {
        events.push(type);
        if (type === 'blur') connectedAtBlur = input.isConnected;
      });
    }
    if (method === 'moveBefore') {
      (rootB as unknown as { moveBefore(node: Node, child: Node | null): void }).moveBefore(region, null);
    } else {
      rootB.insertBefore(region, null);
    }
    return {
      focusKept: rootB.activeElement === input,
      events,
      connectedAtBlur,
      value: input.value,
    };
  }, method);
}

test.describe('engine probe: moving a focused region between shadow roots', () => {
  test('moveBefore is present in Chromium and Firefox, absent in WebKit', async ({ page, browserName }) => {
    await page.setContent('<p>probe</p>');
    const presence = await page.evaluate(() => ({
      element: typeof (Element.prototype as unknown as { moveBefore?: unknown }).moveBefore === 'function',
      shadowRoot: typeof (ShadowRoot.prototype as unknown as { moveBefore?: unknown }).moveBefore === 'function',
    }));
    const expected = browserName !== 'webkit';
    expect(presence).toEqual({ element: expected, shadowRoot: expected });
  });

  test('moveBefore across two shadow roots keeps focus and the draft, with no events', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit has no moveBefore');
    await setUp(page);
    const probe = await move(page, 'moveBefore');
    expect(probe).toEqual({ focusKept: true, events: [], connectedAtBlur: null, value: '12' });
  });

  test('insertBefore of a focused input’s ancestor across shadow roots drops focus', async ({ page, browserName }) => {
    await setUp(page);
    const probe = await move(page, 'insertBefore');
    test.info().annotations.push({ type: 'insertBefore', description: JSON.stringify(probe) });
    expect(probe.focusKept).toBe(false);
    expect(probe.value).toBe('12');
    if (browserName === 'chromium') {
      // Blink blurs during the removal, while the input still reports itself connected; the
      // pending edit is committed as a `change` first
      expect(probe.events).toEqual(['change', 'blur', 'focusout']);
      expect(probe.connectedAtBlur).toBe(true);
    } else {
      // Gecko and WebKit drop focus silently
      expect(probe.events).toEqual([]);
    }
  });
});
