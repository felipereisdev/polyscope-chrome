/**
 * Design tokens aligned with polyscope-website `resources/css/app.css` (shadcn-style neutrals, Figtree).
 * Used in shadow-DOM styles for in-page extension UI.
 */

/** Google Font used on getpolyscope.com — browser caches across shadow roots. */
export const POLYSCOPE_FONT_IMPORT = `
@import url("https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,400;0,500;0,600;0,700&display=swap");
`;

/**
 * Custom properties for `:host` in extension shadow roots (overlay, toolbar, note dialog).
 * Pair with `all: initial` + layout rules on the same `:host` selector in each bundle.
 */
export const POLYSCOPE_HOST_DESIGN_TOKENS = `
  --ps-font-sans: "Figtree", ui-sans-serif, system-ui, sans-serif;
  --ps-font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, monospace;
  --ps-radius: 0.5rem;
  --ps-background: hsl(0 0% 100%);
  --ps-foreground: hsl(0 0% 3.9%);
  --ps-muted: hsl(0 0% 96.1%);
  --ps-muted-foreground: hsl(0 0% 45.1%);
  --ps-primary: hsl(0 0% 9%);
  --ps-primary-foreground: hsl(0 0% 98%);
  --ps-secondary: hsl(0 0% 92.1%);
  --ps-secondary-foreground: hsl(0 0% 9%);
  --ps-border: hsl(0 0% 92.8%);
  --ps-input: hsl(0 0% 89.8%);
  --ps-destructive: hsl(0 84.2% 60.2%);
  --ps-destructive-foreground: hsl(0 0% 98%);
  --ps-shadow-panel: 0 10px 38px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.04);
`;

export const POLYSCOPE_HOST_DESIGN_TOKENS_DARK = `
  --ps-background: hsl(0 0% 3.9%);
  --ps-foreground: hsl(0 0% 98%);
  --ps-muted: hsl(0 0% 16.08%);
  --ps-muted-foreground: hsl(0 0% 63.9%);
  --ps-primary: hsl(0 0% 98%);
  --ps-primary-foreground: hsl(0 0% 9%);
  --ps-secondary: hsl(0 0% 14.9%);
  --ps-secondary-foreground: hsl(0 0% 98%);
  --ps-border: hsl(0 0% 14.9%);
  --ps-input: hsl(0 0% 14.9%);
  --ps-destructive: hsl(0 84% 60%);
  --ps-shadow-panel: 0 10px 38px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.06);
`;

/** Shared outline + label for element picker and annotation crosshair — always blue (not theme-dependent). */
export const POLYSCOPE_TARGET_OUTLINE_CSS = `
.polyscope-target-outline {
  position: absolute;
  border: 2px solid rgb(59 130 246 / 0.92);
  background: rgb(59 130 246 / 0.12);
  pointer-events: none;
  transition: left 0.05s ease, top 0.05s ease, width 0.05s ease, height 0.05s ease;
  display: none;
  border-radius: 6px;
}
.polyscope-target-label {
  position: absolute;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  padding: 4px 8px;
  border-radius: 6px;
  white-space: nowrap;
  pointer-events: none;
  display: none;
  max-width: min(320px, calc(100vw - 16px));
  overflow: hidden;
  text-overflow: ellipsis;
  background: rgb(30 64 175 / 0.95);
  color: rgb(248 250 252);
  box-shadow: 0 2px 10px rgb(37 99 235 / 0.35);
}
`;

/** Marker pins live in the document light DOM; theme via class + prefers-color-scheme. */
export const POLYSCOPE_MARKER_SURFACE_VARS = `
.polyscope-ann-marker-root {
  --pin-bg: hsl(0 0% 9%);
  --pin-fg: hsl(0 0% 98%);
  --pin-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  --tip-bg: hsl(0 0% 9% / 0.92);
  --tip-fg: hsl(0 0% 98%);
}
@media (prefers-color-scheme: dark) {
  .polyscope-ann-marker-root {
    --pin-bg: hsl(0 0% 98%);
    --pin-fg: hsl(0 0% 9%);
    --pin-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    --tip-bg: hsl(0 0% 98% / 0.94);
    --tip-fg: hsl(0 0% 9%);
  }
}
`;
