/**
 * VS Code theme import.
 *
 * A VS Code theme is JSON: `{ name, type: "dark"|"light", colors: {...},
 * tokenColors: [...] }`. The `colors` object uses workbench keys like
 * "editor.background" and "sideBar.background". We map the well-known keys
 * onto our preset tokens; anything a theme leaves out falls back to a
 * sensible VS Code default, so a partial theme still yields a usable preset.
 *
 * Only `colors` (the UI chrome) is mapped here. Syntax/token colours are
 * intentionally left alone for now - code blocks keep the app's own
 * highlighting until a Shiki-backed syntax pass lands.
 */

const KEY_MAP = {
  "editor.background": "background",
  "editor.foreground": "foreground",
  "sideBar.background": "sidebar",
  "sideBar.border": "border",
  "activityBar.background": "secondary",
  "editorGroupHeader.tabsBackground": "secondary",
  "titleBar.activeBackground": "secondary",
  "statusBar.background": "secondary",
  "input.background": "card",
  "editorWidget.background": "popover",
  "editorSuggestWidget.background": "popover",
  "dropdown.background": "popover",
  "button.background": "primary",
  "button.foreground": "primaryForeground",
  "focusBorder": "ring",
  "editorGroup.border": "border",
  "panel.border": "border",
  "input.border": "input",
  "editorIndentGuide.background": "border",
  "editorWidget.border": "border",
  "list.hoverBackground": "accent",
  "list.activeSelectionBackground": "accent",
  "badge.background": "primary",
  "editorWarning.foreground": "warning",
  "editorError.foreground": "destructive",
  "selection.background": "accent",
  "descriptionForeground": "mutedForeground",
  "editorLineNumber.foreground": "faint",
  "editorCodeLens.foreground": "faint",
  "editorLink.activeForeground": "ring",
};

const DARK_DEFAULTS = {
  background: "#1E1E1E", foreground: "#D4D4D4", card: "#252526", popover: "#252526",
  primary: "#0E639C", primaryForeground: "#FFFFFF",
  secondary: "#2D2D30", muted: "#2D2D30", mutedForeground: "#858585",
  accent: "#2A2A2B", border: "#3C3C3C", input: "#3C3C3C", ring: "#007ACC",
  sidebar: "#252526", faint: "#6A6A6A", code: "#2D2D30",
  destructive: "#F14C4C", success: "#89D185", warning: "#CCA700",
};

const LIGHT_DEFAULTS = {
  background: "#FFFFFF", foreground: "#1F1F1F", card: "#F3F3F3", popover: "#FFFFFF",
  primary: "#005FB8", primaryForeground: "#FFFFFF",
  secondary: "#E5E5E5", muted: "#E5E5E5", mutedForeground: "#6E6E6E",
  accent: "#ECECEC", border: "#D4D4D4", input: "#D4D4D4", ring: "#005FB8",
  sidebar: "#F3F3F3", faint: "#919191", code: "#F3F3F3",
  destructive: "#D1242F", success: "#0F7A0F", warning: "#BF8803",
};

/** True only for a plain #rgb / #rrggbb / #rrggbbaa colour. */
const isHex = (v) => typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v);

/**
 * Map a VS Code theme JSON into our preset shape. Both the light and dark
 * variants are set to the same mapped colours so the Dark-mode toggle can't
 * strand the imported theme; a future pass can pair a separate light theme.
 */
export function mapVsCodeTheme(name, json) {
  const colors = json?.colors || {};
  const base = json?.type === "light" ? { ...LIGHT_DEFAULTS } : { ...DARK_DEFAULTS };

  for (const [vscKey, token] of Object.entries(KEY_MAP)) {
    if (isHex(colors[vscKey])) base[token] = colors[vscKey];
  }

  return {
    name: name || json?.name || "Imported",
    blurb: "Imported from a VS Code theme.",
    swatch: [base.background, base.primary, base.foreground],
    light: { ...base },
    dark: { ...base },
  };
}

/** A slug for the custom-preset id: "Catppuccin Mocha" -> "custom-catppuccin-mocha". */
export function slugify(name) {
  const s = String(name || "theme").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return "custom-" + (s || "theme");
}
