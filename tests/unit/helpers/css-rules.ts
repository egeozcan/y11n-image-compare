/** One style rule of a stylesheet: its enclosing at-rule preludes, selector and declarations. */
export interface CssRule {
  /** Enclosing at-rule preludes, outermost first (e.g. `@container y11n-root (min-width: 860px)`) */
  chain: string[];
  selector: string;
  body: string;
}

const squash = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * Flattens CSS into its style rules, in source order, with whitespace normalized and comments
 * removed. Enough for the component's own stylesheet: block at-rules nest, no CSS nesting.
 */
export function parseCssRules(css: string): CssRule[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  let i = 0;

  const readBlock = (chain: string[]): void => {
    let prelude = '';
    while (i < src.length) {
      const ch = src[i]!;
      if (ch === '"' || ch === "'") {
        const end = src.indexOf(ch, i + 1);
        prelude += src.slice(i, end + 1);
        i = end + 1;
        continue;
      }
      if (ch === '}') {
        i += 1;
        return;
      }
      if (ch === ';') {
        // A statement at-rule (none today): kept as its own entry
        if (squash(prelude)) rules.push({ chain, selector: squash(prelude), body: '' });
        prelude = '';
        i += 1;
        continue;
      }
      if (ch === '{') {
        i += 1;
        const head = squash(prelude);
        prelude = '';
        if (head.startsWith('@')) {
          readBlock([...chain, head]);
        } else {
          let body = '';
          while (i < src.length && src[i] !== '}') {
            const c = src[i]!;
            if (c === '"' || c === "'") {
              const end = src.indexOf(c, i + 1);
              body += src.slice(i, end + 1);
              i = end + 1;
              continue;
            }
            body += c;
            i += 1;
          }
          i += 1;
          rules.push({ chain, selector: head, body: squash(body) });
        }
        continue;
      }
      prelude += ch;
      i += 1;
    }
  };

  readBlock([]);
  return rules;
}
