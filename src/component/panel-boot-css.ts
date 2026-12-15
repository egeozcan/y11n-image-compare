/**
 * The only stylesheet `<y11n-compare-panel>` brings itself: hides the panel's frame until a target
 * has attached a region (the component stylesheet then comes from the target). Kept tiny so
 * `COMPONENT_CSS` never ships in `panel.js`.
 */
export const PANEL_BOOT_CSS = ':host{display:block}:host([hidden]){display:none}:host(:not([y11n-state~="attached"])) .root{display:none}';
