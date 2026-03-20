/**
 * Element picker for in-page element highlighting and selection.
 *
 * Ported from the Polyscope desktop app's element-picker.ts.
 * Uses Chrome extension messaging instead of the polyscope:// custom protocol.
 */

import { POLYSCOPE_TARGET_OUTLINE_CSS } from "./polyscope-theme";

declare global {
  interface Window {
    __polyscopePickerActive?: boolean;
  }
}

/** Returns a short, human-readable element path (max 4 levels). */
function getElementPath(el: Element): string {
  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < 4) {
    const tag = current.tagName.toLowerCase();
    if (tag === "html" || tag === "body") break;

    if (current.id) {
      parts.unshift("#" + current.id);
      break;
    }

    let cls = "";
    if (current.className && typeof current.className === "string") {
      const meaningful = current.className
        .trim()
        .split(/\s+/)
        .filter((c) => {
          if (c.length <= 2) return false;
          if (/[A-Z0-9_]{5,}/.test(c)) return false; // CSS module hash
          if (/^[a-z]{1,2}$/.test(c)) return false;
          return true;
        });
      if (meaningful.length > 0) cls = "." + meaningful[0].split("_")[0];
    }

    parts.unshift(cls || tag);
    current = current.parentElement;
    depth++;
  }

  return parts.join(" > ");
}

/** Returns a semantic name for the element (e.g. button "Submit", link "Home"). */
export function identifyElement(el: Element): string {
  const tag = el.tagName.toLowerCase();
  const text = (el.textContent || "").trim();
  const short = text.length > 30 ? text.slice(0, 30) + "..." : text;
  const ariaLabel = el.getAttribute("aria-label");

  if (tag === "button") {
    if (ariaLabel) return "button [" + ariaLabel + "]";
    return short ? 'button "' + short + '"' : "button";
  }
  if (tag === "a") {
    if (short) return 'link "' + short + '"';
    const href = el.getAttribute("href");
    return href ? "link to " + href.slice(0, 30) : "link";
  }
  if (tag === "input") {
    const type = el.getAttribute("type") || "text";
    const ph = el.getAttribute("placeholder");
    const name = el.getAttribute("name");
    if (ph) return 'input "' + ph + '"';
    if (name) return type + " input [" + name + "]";
    return type + " input";
  }
  if (tag === "textarea") return "textarea";
  if (tag === "select") return "select";
  if (tag === "img") {
    const alt = el.getAttribute("alt");
    return alt ? 'image "' + alt.slice(0, 30) + '"' : "image";
  }
  if (/^h[1-6]$/.test(tag)) return short ? tag + ' "' + short + '"' : tag;
  if (tag === "p") return short ? 'paragraph "' + short + '"' : "paragraph";
  if (tag === "li") return short ? 'list item "' + short + '"' : "list item";
  if (tag === "nav") return "nav";
  if (tag === "header") return "header";
  if (tag === "footer") return "footer";
  if (
    tag === "section" ||
    tag === "article" ||
    tag === "aside" ||
    tag === "main"
  ) {
    if (ariaLabel) return tag + " [" + ariaLabel + "]";
    const role = el.getAttribute("role");
    if (role) return role;
  }

  // For div/span/other, try to infer from class name
  if (el.className && typeof el.className === "string") {
    const words = el.className
      .split(/[\s_-]+/)
      .map((c) => c.replace(/[A-Z0-9]{5,}.*$/, ""))
      .filter((c) => c.length > 2)
      .slice(0, 2);
    if (words.length > 0) return words.join(" ");
  }

  return tag === "div" ? "container" : tag;
}

/** Combines identifyElement and getElementPath into a full selector string. */
export function getSelector(el: Element): string {
  const name = identifyElement(el);
  const path = getElementPath(el);
  return name + " (" + path + ")";
}

/** Extracts and truncates element text content. */
export function getTextPreview(el: Element): string {
  const text = (el.textContent || "").trim().replace(/\s+/g, " ");
  return text.length > 80 ? text.slice(0, 80) + "..." : text;
}

/** Activates the element picker overlay on the page. */
export function activatePicker(): void {
  if (window.__polyscopePickerActive) return;
  window.__polyscopePickerActive = true;

  // --- Overlay container (pointer-events:none, holds highlight + tooltip) ---
  const container = document.createElement("div");
  container.id = "__polyscope_picker__";
  container.style.cssText =
    "position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483647;pointer-events:none;";
  document.documentElement.appendChild(container);

  const pickStyle = document.createElement("style");
  pickStyle.textContent = POLYSCOPE_TARGET_OUTLINE_CSS;
  container.appendChild(pickStyle);

  const highlight = document.createElement("div");
  highlight.className = "polyscope-target-outline";
  container.appendChild(highlight);

  const tooltip = document.createElement("div");
  tooltip.className = "polyscope-target-label";
  container.appendChild(tooltip);

  // --- Click-capture overlay (intercepts all pointer events) ---
  const clickOverlay = document.createElement("div");
  clickOverlay.id = "__polyscope_picker_overlay__";
  clickOverlay.style.cssText =
    "position:fixed;top:0;left:0;width:100%;height:100%;z-index:2147483646;cursor:crosshair;";
  document.documentElement.appendChild(clickOverlay);

  let currentElement: Element | null = null;

  function updateHighlight(el: Element | null): void {
    if (
      !el ||
      el === document.body ||
      el === document.documentElement ||
      el === container ||
      el === clickOverlay
    ) {
      highlight.style.display = "none";
      tooltip.style.display = "none";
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

    tooltip.style.display = "block";
    tooltip.textContent = identifyElement(el);
    const tooltipY = rect.top > 30 ? rect.top - 26 : rect.bottom + 6;
    const tooltipX = Math.max(
      4,
      Math.min(rect.left, window.innerWidth - 200),
    );
    tooltip.style.left = tooltipX + "px";
    tooltip.style.top = tooltipY + "px";
  }

  function cleanup(): void {
    clickOverlay.removeEventListener("mousemove", handleMouseMove);
    clickOverlay.removeEventListener("click", handleClick);
    document.removeEventListener("keydown", handleKeyDown, true);
    container.parentNode?.removeChild(container);
    clickOverlay.parentNode?.removeChild(clickOverlay);
    window.__polyscopePickerActive = false;
  }

  function handleMouseMove(e: MouseEvent): void {
    clickOverlay.style.pointerEvents = "none";
    const el = document.elementFromPoint(e.clientX, e.clientY);
    clickOverlay.style.pointerEvents = "";

    if (el && !container.contains(el) && el !== clickOverlay) {
      updateHighlight(el);
    }
  }

  function handleClick(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (!currentElement) return;

    const selector = getSelector(currentElement);
    const tag = currentElement.tagName.toLowerCase();
    const text = getTextPreview(currentElement);

    cleanup();

    chrome.runtime.sendMessage({
      type: "element-selected",
      selector,
      tag,
      text,
    });
  }

  function handleKeyDown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
      chrome.runtime.sendMessage({ type: "picker-cancelled" });
    }
  }

  clickOverlay.addEventListener("mousemove", handleMouseMove);
  clickOverlay.addEventListener("click", handleClick);
  document.addEventListener("keydown", handleKeyDown, true);
}

/** Removes the picker overlay if it is active. */
export function deactivatePicker(): void {
  const container = document.getElementById("__polyscope_picker__");
  if (container) container.parentNode?.removeChild(container);
  const overlay = document.getElementById("__polyscope_picker_overlay__");
  if (overlay) overlay.parentNode?.removeChild(overlay);
  window.__polyscopePickerActive = false;
}
