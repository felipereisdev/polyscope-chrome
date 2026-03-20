/**
 * Instruckt-style page annotations: multiple pins + notes, batch-send to Polyscope.
 */

import { getSelector, getTextPreview, identifyElement } from "./element-picker";
import {
  POLYSCOPE_FONT_IMPORT,
  POLYSCOPE_HOST_DESIGN_TOKENS,
  POLYSCOPE_HOST_DESIGN_TOKENS_DARK,
  POLYSCOPE_MARKER_SURFACE_VARS,
  POLYSCOPE_TARGET_OUTLINE_CSS,
} from "./polyscope-theme";
import { POLYSCOPE_PAGE_UI_ENABLED_KEY, readIsPageUiEnabled } from "./ui-state";

const STORAGE_KEY = "polyscopePageAnnotations";

/** Hover outline + click-capture layer — below markers (3645) and extension panels (3646). */
const ANNOTATION_PICK_Z_INDEX = 2147483644;

let markerElements: { el: HTMLElement; ann: PageAnnotation }[] = [];
let boundSync: (() => void) | null = null;

export interface PageAnnotation {
  id: string;
  selector: string;
  tag: string;
  text: string;
  note: string;
  /** Document-space coordinates for marker center */
  anchorDocX: number;
  anchorDocY: number;
}

function pageKey(): string {
  return window.location.href;
}

/** Host + port (lowercase), for grouping stored annotations across pages on the same origin. */
export function currentSiteHostKey(): string {
  return window.location.host.toLowerCase();
}

function siteHostFromStoredPageUrl(pageUrl: string): string | null {
  try {
    return new URL(pageUrl).host.toLowerCase();
  } catch {
    return null;
  }
}

function emitChanged(): void {
  window.dispatchEvent(new CustomEvent("polyscope:annotations-changed"));
}

function stopNoteHostPropagation(host: HTMLElement): void {
  for (const evt of ["click", "mousedown", "pointerdown", "keydown"] as const) {
    host.addEventListener(evt, (e) => e.stopPropagation());
  }
}

async function readStore(): Promise<Record<string, PageAnnotation[]>> {
  const { [STORAGE_KEY]: raw } = await chrome.storage.local.get(STORAGE_KEY);
  return (raw as Record<string, PageAnnotation[]> | undefined) ?? {};
}

async function writeStore(data: Record<string, PageAnnotation[]>): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: data });
}

export async function loadAnnotationsForPage(): Promise<PageAnnotation[]> {
  const all = await readStore();
  return all[pageKey()] ?? [];
}

export async function getAnnotationCount(): Promise<number> {
  const list = await loadAnnotationsForPage();
  return list.length;
}

export async function loadAnnotationsForSiteHost(
  siteHost: string,
): Promise<{ pageUrl: string; annotations: PageAnnotation[] }[]> {
  const all = await readStore();
  const h = siteHost.toLowerCase();
  const out: { pageUrl: string; annotations: PageAnnotation[] }[] = [];
  for (const [pageUrl, list] of Object.entries(all)) {
    if (!list?.length) continue;
    if (siteHostFromStoredPageUrl(pageUrl) !== h) continue;
    out.push({ pageUrl, annotations: list });
  }
  out.sort((a, b) => a.pageUrl.localeCompare(b.pageUrl));
  return out;
}

export async function getAnnotationCountForSiteHost(
  siteHost: string,
): Promise<number> {
  const rows = await loadAnnotationsForSiteHost(siteHost);
  return rows.reduce((n, r) => n + r.annotations.length, 0);
}

export async function addAnnotation(a: Omit<PageAnnotation, "id">): Promise<void> {
  const all = await readStore();
  const key = pageKey();
  const list = all[key] ?? [];
  const id = crypto.randomUUID?.() ?? `ann-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  list.push({ ...a, id });
  all[key] = list;
  await writeStore(all);
  emitChanged();
  renderMarkers();
}

export async function removeAnnotation(id: string): Promise<void> {
  const all = await readStore();
  const key = pageKey();
  const list = (all[key] ?? []).filter((x) => x.id !== id);
  if (list.length === 0) {
    delete all[key];
  } else {
    all[key] = list;
  }
  await writeStore(all);
  emitChanged();
  renderMarkers();
}

export async function updateAnnotationNote(id: string, note: string): Promise<void> {
  const all = await readStore();
  const key = pageKey();
  const list = all[key];
  if (!list) return;
  const idx = list.findIndex((x) => x.id === id);
  if (idx === -1) return;
  list[idx] = { ...list[idx], note };
  all[key] = list;
  await writeStore(all);
  emitChanged();
  await renderMarkers();
}

export async function clearAnnotationsForPage(): Promise<void> {
  const all = await readStore();
  delete all[pageKey()];
  await writeStore(all);
  emitChanged();
  renderMarkers();
}

export async function clearAnnotationsForSiteHost(siteHost: string): Promise<void> {
  const all = await readStore();
  const h = siteHost.toLowerCase();
  let changed = false;
  for (const key of Object.keys(all)) {
    if (siteHostFromStoredPageUrl(key) === h) {
      delete all[key];
      changed = true;
    }
  }
  if (!changed) return;
  await writeStore(all);
  emitChanged();
  renderMarkers();
}

/** One page worth of pins inside a multi-page annotation message. */
export function formatAnnotationsSectionForPage(
  pageUrl: string,
  items: PageAnnotation[],
): string {
  if (items.length === 0) return "";

  const lines: string[] = [`[Page URL: ${pageUrl}]`, ""];

  items.forEach((a, i) => {
    lines.push(`### ${i + 1}. <${a.tag}> ${a.selector}`);
    if (a.note.trim()) {
      lines.push("");
      lines.push(`**Note:** ${a.note.trim()}`);
    }
    if (a.text.trim()) {
      lines.push("");
      lines.push(`**Visible text:** "${a.text.trim()}"`);
    }
    lines.push("");
  });

  return lines.join("\n").trimEnd();
}

/** Markdown-style block for one Polyscope user message (single page). */
export function formatAnnotationsPrompt(
  pageUrl: string,
  items: PageAnnotation[],
): string {
  if (items.length === 0) return "";
  const body = formatAnnotationsSectionForPage(pageUrl, items);
  return ["## Page annotations", "", body].join("\n").trimEnd();
}

/** Batch prompt: every page on this host that has pins, in stable URL order. */
export function formatSiteHostAnnotationsPrompt(
  byPage: { pageUrl: string; annotations: PageAnnotation[] }[],
): string {
  const sections = byPage
    .filter((r) => r.annotations.length > 0)
    .map(({ pageUrl, annotations }) =>
      formatAnnotationsSectionForPage(pageUrl, annotations),
    );
  if (sections.length === 0) return "";

  const pageCount = sections.length;
  const lead =
    pageCount > 1
      ? `_Annotations collected from ${pageCount} pages on this site._\n\n`
      : "";
  const body = sections.join("\n\n---\n\n");
  return `## Page annotations\n\n${lead}${body}`.trimEnd();
}

function detachMarkerSync(): void {
  if (boundSync) {
    window.removeEventListener("scroll", boundSync, true);
    window.removeEventListener("resize", boundSync);
    boundSync = null;
  }
}

function syncMarkerPositions(): void {
  const half = 14; /* .polyscope-ann-marker-root is 28px */
  for (const { el, ann } of markerElements) {
    el.style.left = `${ann.anchorDocX - window.scrollX - half}px`;
    el.style.top = `${ann.anchorDocY - window.scrollY - half}px`;
  }
}

/** Remove pins and scroll listeners (e.g. when in-page UI is turned off). */
export function teardownAnnotationUi(): void {
  detachMarkerSync();
  for (const { el } of markerElements) {
    el.remove();
  }
  markerElements = [];
}

const MARKER_STYLE_ID = "polyscope-annotation-marker-styles";

const MARKER_PIN_CSS = `
${POLYSCOPE_FONT_IMPORT}
${POLYSCOPE_MARKER_SURFACE_VARS}
.polyscope-ann-marker-root {
  position: fixed;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--pin-bg);
  color: var(--pin-fg);
  font-size: 11px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
  cursor: pointer;
  font-family: "Figtree", ui-sans-serif, system-ui, sans-serif;
  box-shadow: var(--pin-shadow);
  z-index: 2147483645;
  box-sizing: border-box;
  isolation: isolate;
}
.polyscope-ann-marker-num {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  line-height: 1;
}
.polyscope-ann-marker-pencil {
  display: none;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
}
.polyscope-ann-marker-root:hover .polyscope-ann-marker-num {
  display: none;
}
.polyscope-ann-marker-root:hover .polyscope-ann-marker-pencil {
  display: block;
}
.polyscope-ann-marker-tip {
  display: none;
  /* Pin is only 28px wide; without max-content the tooltip’s shrink-to-fit width is ~1 character. */
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  bottom: calc(100% + 8px);
  width: max-content;
  max-width: min(240px, calc(100vw - 24px));
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--tip-bg);
  color: var(--tip-fg);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.35;
  white-space: normal;
  overflow-wrap: break-word;
  word-break: normal;
  pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  z-index: 1;
}
.polyscope-ann-marker-root:hover .polyscope-ann-marker-tip {
  display: block;
}
`;

function ensureMarkerStyles(): void {
  if (document.getElementById(MARKER_STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = MARKER_STYLE_ID;
  st.textContent = MARKER_PIN_CSS;
  document.documentElement.appendChild(st);
}

function markerTooltipText(note: string): string {
  const t = note.trim();
  if (!t) return "No note yet — click to add";
  return t.length > 280 ? `${t.slice(0, 277)}…` : t;
}

type AnnotationNoteEditorResult =
  | { type: "saved"; note: string }
  | { type: "cancel" }
  | { type: "delete" };

const NOTE_POPUP_CSS = `
${POLYSCOPE_FONT_IMPORT}
:host {
  all: initial;
  font-family: var(--ps-font-sans);
  -webkit-font-smoothing: antialiased;
  ${POLYSCOPE_HOST_DESIGN_TOKENS}
}
@media (prefers-color-scheme: dark) {
  :host { ${POLYSCOPE_HOST_DESIGN_TOKENS_DARK} }
}
.wrap {
  position: fixed;
  z-index: 2147483647;
  width: min(360px, calc(100vw - 24px));
  background: var(--ps-background);
  border: 1px solid var(--ps-border);
  border-radius: var(--ps-radius);
  box-shadow: var(--ps-shadow-panel);
  padding: 12px;
  font: 13px/1.4 var(--ps-font-sans);
  color: var(--ps-foreground);
}
h3 { margin: 0 0 8px; font-size: 13px; font-weight: 600; letter-spacing: -0.02em; }
.meta {
  font-size: 11px;
  color: var(--ps-muted-foreground);
  margin-bottom: 8px;
  font-family: var(--ps-font-mono);
}
textarea {
  width: 100%;
  min-height: 72px;
  resize: vertical;
  padding: 8px 10px;
  border: 1px solid var(--ps-border);
  border-radius: calc(var(--ps-radius) - 2px);
  background: var(--ps-background);
  color: var(--ps-foreground);
  font: inherit;
  margin-bottom: 10px;
  box-sizing: border-box;
}
.row { display: flex; gap: 8px; align-items: center; }
.row-end { justify-content: flex-end; width: 100%; }
.row-split { justify-content: space-between; width: 100%; }
button {
  padding: 8px 14px;
  border-radius: calc(var(--ps-radius) - 2px);
  font: inherit;
  font-weight: 500;
  font-size: 13px;
  cursor: pointer;
  border: none;
  transition: opacity 0.15s ease;
}
.btn-primary {
  background: var(--ps-primary);
  color: var(--ps-primary-foreground);
}
.btn-primary:hover:not(:disabled) { opacity: 0.9; }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-danger {
  background: transparent;
  color: var(--ps-destructive);
  border: 1px solid var(--ps-destructive);
  font-size: 12px;
  font-weight: 500;
}
.btn-danger:hover { opacity: 0.88; }
`;

function openAnnotationNoteEditor(opts: {
  selectorDisplay: string;
  placeNearX: number;
  placeNearY: number;
  heading: string;
  initialNote: string;
  allowDelete: boolean;
}): Promise<AnnotationNoteEditorResult> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.setAttribute("data-polyscope", "note-popup");
    stopNoteHostPropagation(host);
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = NOTE_POPUP_CSS;
    shadow.appendChild(style);

    const wrap = document.createElement("div");
    wrap.className = "wrap";
    const footer = opts.allowDelete
      ? `<div class="row row-split">
          <button type="button" class="btn-danger" data-delete>Delete pin</button>
          <button type="button" class="btn-primary" data-save disabled>Save</button>
        </div>`
      : `<div class="row row-end">
          <button type="button" class="btn-primary" data-save disabled>Save</button>
        </div>`;
    wrap.innerHTML = `
      <h3></h3>
      <div class="meta"></div>
      <textarea placeholder="What should change here?"></textarea>
      ${footer}
    `;
    shadow.appendChild(wrap);
    wrap.querySelector("h3")!.textContent = opts.heading;
    const meta = wrap.querySelector(".meta")!;
    meta.textContent =
      opts.selectorDisplay.length > 120
        ? opts.selectorDisplay.slice(0, 117) + "…"
        : opts.selectorDisplay;

    const textarea = wrap.querySelector("textarea") as HTMLTextAreaElement;
    textarea.value = opts.initialNote;
    const saveBtn = wrap.querySelector("[data-save]") as HTMLButtonElement;
    saveBtn.textContent = opts.allowDelete ? "Save" : "Add";

    function syncSaveEnabled(): void {
      saveBtn.disabled = textarea.value.trim().length === 0;
    }
    syncSaveEnabled();

    function position() {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.min(360, vw - 24);
      const left = Math.max(12, Math.min(opts.placeNearX + 8, vw - w - 12));
      const top = Math.max(12, Math.min(opts.placeNearY + 8, vh - 200));
      host.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${w}px;z-index:2147483647`;
    }
    position();

    function finish(result: AnnotationNoteEditorResult): void {
      host.remove();
      resolve(result);
    }

    function submitSave(): void {
      const v = textarea.value.trim();
      if (!v) return;
      finish({ type: "saved", note: v });
    }

    saveBtn.addEventListener("click", () => submitSave());

    wrap.querySelector("[data-delete]")?.addEventListener("click", () => {
      finish({ type: "delete" });
    });

    textarea.addEventListener("input", () => syncSaveEnabled());

    textarea.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        finish({ type: "cancel" });
        return;
      }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!saveBtn.disabled) submitSave();
      }
    });

    document.documentElement.appendChild(host);
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  });
}

async function promptNoteForElement(
  _el: Element,
  selector: string,
  placeNearX: number,
  placeNearY: number,
): Promise<string | null> {
  const out = await openAnnotationNoteEditor({
    selectorDisplay: selector,
    placeNearX,
    placeNearY,
    heading: "Add annotation",
    initialNote: "",
    allowDelete: false,
  });
  return out.type === "saved" ? out.note : null;
}

export async function renderMarkers(): Promise<void> {
  if (!(await readIsPageUiEnabled())) {
    teardownAnnotationUi();
    return;
  }

  detachMarkerSync();
  for (const { el } of markerElements) {
    el.remove();
  }
  markerElements = [];

  ensureMarkerStyles();

  const items = await loadAnnotationsForPage();
  if (items.length === 0) return;

  items.forEach((a, idx) => {
    const n = idx + 1;
    const root = document.createElement("div");
    root.setAttribute("data-polyscope-marker", a.id);
    root.setAttribute("data-polyscope", "marker-pin");
    root.className = "polyscope-ann-marker-root";

    const numEl = document.createElement("span");
    numEl.className = "polyscope-ann-marker-num";
    numEl.textContent = String(n);

    const pencil = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    pencil.setAttribute("class", "polyscope-ann-marker-pencil");
    pencil.setAttribute("viewBox", "0 0 24 24");
    pencil.setAttribute("fill", "none");
    pencil.setAttribute("stroke", "currentColor");
    pencil.setAttribute("stroke-width", "2");
    pencil.setAttribute("stroke-linecap", "round");
    pencil.setAttribute("stroke-linejoin", "round");
    const p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p1.setAttribute("d", "M12 20h9");
    const p2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p2.setAttribute(
      "d",
      "M16.5 3.5a2.121 2.121 0 0 1 3 3L8 18l-4 1 1-4 11.5-11.5z",
    );
    pencil.append(p1, p2);

    const tip = document.createElement("div");
    tip.className = "polyscope-ann-marker-tip";
    tip.textContent = markerTooltipText(a.note);

    root.style.position = "fixed";
    root.append(numEl, pencil, tip);

    root.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const r = root.getBoundingClientRect();
      void (async () => {
        const out = await openAnnotationNoteEditor({
          selectorDisplay: a.selector,
          placeNearX: r.left + r.width / 2,
          placeNearY: r.top + r.height / 2,
          heading: "Edit annotation",
          initialNote: a.note,
          allowDelete: true,
        });
        if (out.type === "cancel") return;
        if (out.type === "delete") {
          await removeAnnotation(a.id);
          return;
        }
        if (out.type === "saved") {
          await updateAnnotationNote(a.id, out.note);
        }
      })();
    });

    document.body.appendChild(root);
    markerElements.push({ el: root, ann: a });
  });

  boundSync = () => syncMarkerPositions();
  syncMarkerPositions();
  window.addEventListener("scroll", boundSync, true);
  window.addEventListener("resize", boundSync);
}

declare global {
  interface Window {
    __polyscopeAnnotationMode?: boolean;
  }
}

/** Non-null while crosshair annotation picking is active. */
let annotationPickModeCleanup: (() => void) | null = null;

/** Remove pick overlay, listeners, and open note dialogs (e.g. when in-page UI is toggled off). */
export function teardownAnnotationPickModeAndNotePopups(): void {
  annotationPickModeCleanup?.();
  annotationPickModeCleanup = null;
  document.querySelectorAll('[data-polyscope="note-popup"]').forEach((h) => h.remove());
}

/**
 * Crosshair mode: click elements to add annotated pins; Escape exits.
 */
export function startAnnotationMode(): void {
  if (window.__polyscopeAnnotationMode) return;
  window.__polyscopeAnnotationMode = true;

  const container = document.createElement("div");
  container.id = "__polyscope_ann_overlay__";
  container.style.cssText =
    `position:fixed;top:0;left:0;width:100%;height:100%;z-index:${ANNOTATION_PICK_Z_INDEX};pointer-events:none;`;
  document.documentElement.appendChild(container);

  const pickStyle = document.createElement("style");
  pickStyle.textContent = POLYSCOPE_TARGET_OUTLINE_CSS;
  container.appendChild(pickStyle);

  const highlight = document.createElement("div");
  highlight.className = "polyscope-target-outline";
  container.appendChild(highlight);

  const hoverLabel = document.createElement("div");
  hoverLabel.className = "polyscope-target-label";
  container.appendChild(hoverLabel);

  const clickOverlay = document.createElement("div");
  clickOverlay.style.cssText =
    `position:fixed;top:0;left:0;width:100%;height:100%;z-index:${ANNOTATION_PICK_Z_INDEX};cursor:crosshair;`;
  document.documentElement.appendChild(clickOverlay);

  let currentElement: Element | null = null;

  function updateHighlight(el: Element | null): void {
    if (!el || el === document.body || el === document.documentElement || el === clickOverlay) {
      highlight.style.display = "none";
      hoverLabel.style.display = "none";
      currentElement = null;
      return;
    }
    if ((el as HTMLElement).closest?.("[data-polyscope]")) {
      highlight.style.display = "none";
      hoverLabel.style.display = "none";
      currentElement = null;
      return;
    }
    currentElement = el;
    const rect = el.getBoundingClientRect();
    highlight.style.display = "block";
    highlight.style.left = rect.left + "px";
    highlight.style.top = rect.top + "px";
    highlight.style.width = rect.width + "px";
    highlight.style.height = rect.height + "px";

    hoverLabel.textContent = identifyElement(el);
    hoverLabel.style.display = "block";
    const labelY = rect.top > 30 ? rect.top - 26 : rect.bottom + 6;
    const labelX = Math.max(
      8,
      Math.min(rect.left, window.innerWidth - 200),
    );
    hoverLabel.style.left = labelX + "px";
    hoverLabel.style.top = labelY + "px";
  }

  let busy = false;

  async function handleClick(e: MouseEvent): Promise<void> {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    if (busy || !currentElement) return;
    if ((currentElement as HTMLElement).closest?.("[data-polyscope]")) return;

    busy = true;
    const el = currentElement;
    const selector = getSelector(el);
    const tag = el.tagName.toLowerCase();
    const text = getTextPreview(el);
    const rect = el.getBoundingClientRect();
    const anchorDocX = rect.left + window.scrollX + rect.width / 2;
    const anchorDocY = rect.top + window.scrollY + rect.height / 2;

    const note = await promptNoteForElement(el, selector, e.clientX, e.clientY);
    busy = false;

    if (note === null) {
      return;
    }

    await addAnnotation({
      selector,
      tag,
      text,
      note,
      anchorDocX,
      anchorDocY,
    });
  }

  function handleMouseMove(e: MouseEvent): void {
    // Note popup uses shadow DOM; `closest("[data-polyscope]")` does not reach the host,
    // so hover would keep updating the blue box while typing. Disable until dialog closes.
    if (busy) {
      updateHighlight(null);
      return;
    }
    clickOverlay.style.pointerEvents = "none";
    const el = document.elementFromPoint(e.clientX, e.clientY);
    clickOverlay.style.pointerEvents = "";
    if (
      el &&
      el !== clickOverlay &&
      !(el as HTMLElement).closest?.("[data-polyscope]")
    ) {
      updateHighlight(el);
    }
  }

  function cleanup(): void {
    annotationPickModeCleanup = null;
    window.__polyscopeAnnotationMode = false;
    clickOverlay.removeEventListener("mousemove", handleMouseMove);
    clickOverlay.removeEventListener("click", onClickCapture);
    document.removeEventListener("keydown", onKey, true);
    container.remove();
    clickOverlay.remove();
  }

  annotationPickModeCleanup = cleanup;

  function onClickCapture(e: MouseEvent): void {
    void handleClick(e);
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  }

  clickOverlay.addEventListener("mousemove", handleMouseMove);
  clickOverlay.addEventListener("click", onClickCapture);
  document.addEventListener("keydown", onKey, true);
}

let annotationsHooksInstalled = false;

export function initAnnotationsFromStorage(): void {
  void renderMarkers();
  if (annotationsHooksInstalled) return;
  annotationsHooksInstalled = true;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[STORAGE_KEY] || changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]) {
      void renderMarkers();
    }
  });
  window.addEventListener("polyscope:page-url-changed", () => {
    void renderMarkers();
  });
}
