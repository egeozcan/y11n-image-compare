/**
 * The public `--y11n-*` custom properties the component reads. A region detached into a panel no
 * longer inherits from the comparison element, so the values set on it are carried over to panels
 * (by `RegionHost`). A unit test checks this list against every `var(--y11n-…)` in the stylesheet.
 * `--y11n-panel-fallback-inline-size` is not listed: it is set on a panel, never carried over.
 */
export const Y11N_CUSTOM_PROPERTIES: readonly string[] = [
  '--y11n-bg',
  '--y11n-surface',
  '--y11n-surface-elevated',
  '--y11n-border',
  '--y11n-border-subtle',
  '--y11n-text',
  '--y11n-text-muted',
  '--y11n-accent',
  '--y11n-accent-hover',
  '--y11n-accent-text',
  '--y11n-focus-ring',
  '--y11n-danger',
  '--y11n-danger-bg',
  '--y11n-checker-a',
  '--y11n-checker-b',
  '--y11n-radius',
  '--y11n-stage-min-height',
  '--y11n-pane-min-height',
  '--y11n-inspector-max-block-size',
  '--y11n-inspector-width',
];
