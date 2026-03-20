/**
 * Polyscope content script.
 *
 * Injected into web pages to detect preview URLs, communicate
 * with the background service worker, and activate the element picker.
 */

import { activatePicker, deactivatePicker } from "./element-picker";
import { POLYSCOPE_PAGE_UI_ENABLED_KEY } from "./ui-state";
import { applyPageUiPreference } from "./ui-controller";

function init() {
  // Notify background of the current page URL so it can match workspaces
  chrome.runtime.sendMessage({ type: "page-loaded", url: window.location.href });

  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      chrome.runtime.sendMessage({
        type: "page-loaded",
        url: window.location.href,
      });
      window.dispatchEvent(new CustomEvent("polyscope:page-url-changed"));
    }
  }, 400);

  void applyPageUiPreference();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]) return;
    void applyPageUiPreference();
  });
}

/** Listen for messages from the background service worker. */
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "workspace-selected") {
    // Store the selected workspace so page scripts can access it if needed
    window.dispatchEvent(
      new CustomEvent("polyscope:workspace-selected", {
        detail: message.workspace,
      }),
    );
  }

  if (message.type === "activate-picker") {
    activatePicker();
  }

  if (message.type === "deactivate-picker") {
    deactivatePicker();
  }
});

init();
