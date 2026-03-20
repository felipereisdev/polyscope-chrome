/**
 * In-page Polyscope UI (shadow DOM + injected CSS), similar to instruckt's
 * approach — avoids cramming sign-in and workspace setup into the extension popup.
 */

import {
  POLYSCOPE_FONT_IMPORT,
  POLYSCOPE_HOST_DESIGN_TOKENS,
  POLYSCOPE_HOST_DESIGN_TOKENS_DARK,
} from "./polyscope-theme";
import { POLYSCOPE_PAGE_UI_ENABLED_KEY, readIsPageUiEnabled } from "./ui-state";

const HOST_ID = "polyscope-page-panel-host";

const POLYSCOPE_FAB_ICON_URL = chrome.runtime.getURL("icons/icon128.png");

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stopHostPropagation(host: HTMLElement): void {
  for (const evt of [
    "click",
    "mousedown",
    "pointerdown",
    "keydown",
    "keyup",
    "submit",
  ] as const) {
    host.addEventListener(evt, (e) => e.stopPropagation());
  }
}

const OVERLAY_CSS = `
${POLYSCOPE_FONT_IMPORT}
:host {
  all: initial;
  display: block;
  position: fixed;
  z-index: 2147483646;
  font-family: var(--ps-font-sans);
  font-size: 13px;
  line-height: 1.4;
  -webkit-font-smoothing: antialiased;
  ${POLYSCOPE_HOST_DESIGN_TOKENS}
}
@media (prefers-color-scheme: dark) {
  :host { ${POLYSCOPE_HOST_DESIGN_TOKENS_DARK} }
}
* { box-sizing: border-box; }

.ps-wrap {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  max-width: min(360px, calc(100vw - 32px));
}

.ps-fab {
  width: 48px;
  height: 48px;
  border-radius: 9999px;
  border: none;
  cursor: pointer;
  background: var(--ps-primary);
  color: var(--ps-primary-foreground);
  box-shadow: var(--ps-shadow-panel);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.ps-fab:hover { opacity: 0.92; transform: scale(1.03); }
.ps-fab-icon {
  display: block;
  width: 22px;
  height: 22px;
  object-fit: contain;
  pointer-events: none;
}

.ps-panel {
  width: min(340px, calc(100vw - 32px));
  background: var(--ps-background);
  border: 1px solid var(--ps-border);
  border-radius: var(--ps-radius);
  box-shadow: var(--ps-shadow-panel);
  padding: 14px 14px 12px;
  color: var(--ps-foreground);
  animation: ps-in 0.14s ease;
}
@keyframes ps-in {
  from { opacity: 0; transform: translateY(6px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.ps-title { font-weight: 600; font-size: 14px; margin: 0 0 6px; letter-spacing: -0.02em; }
.ps-sub { font-size: 12px; color: var(--ps-muted-foreground); margin: 0 0 12px; }

.ps-code {
  font-family: var(--ps-font-mono);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-align: center;
  padding: 10px;
  background: var(--ps-muted);
  border: 1px solid var(--ps-border);
  border-radius: var(--ps-radius);
  margin-bottom: 10px;
  cursor: pointer;
  color: var(--ps-foreground);
}
.ps-code-hint { font-size: 10px; color: var(--ps-muted-foreground); text-align: center; margin-top: 4px; }

.ps-btn {
  display: block;
  width: 100%;
  padding: 9px 16px;
  border-radius: calc(var(--ps-radius) - 2px);
  border: none;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  font-family: inherit;
  margin-bottom: 8px;
  text-align: center;
  text-decoration: none;
  transition: opacity 0.15s ease, background 0.15s ease;
}
.ps-btn:last-child { margin-bottom: 0; }
.ps-btn-primary {
  background: var(--ps-primary);
  color: var(--ps-primary-foreground);
}
.ps-btn-primary:hover { opacity: 0.9; }
.ps-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.ps-btn-secondary {
  background: var(--ps-secondary);
  color: var(--ps-secondary-foreground);
  border: 1px solid var(--ps-border);
}
.ps-btn-secondary:hover { opacity: 0.92; }

.ps-err {
  font-size: 12px;
  color: var(--ps-destructive);
  margin-bottom: 8px;
}

.ps-muted { font-size: 11px; color: var(--ps-muted-foreground); margin-top: 8px; }
`;

interface TabStateReply {
  hasToken: boolean;
  loginState: {
    status: string;
    code?: string;
    authUrl?: string;
  } | null;
  workspaces: unknown[];
  tabUrl: string | null;
}

export function mountPageOverlay(): void {
  if (!window.location.protocol.startsWith("http")) return;
  const existing = document.getElementById(HOST_ID) as HTMLElement | null;
  if (existing) {
    existing.style.display = "";
    return;
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-polyscope", "page-panel");
  stopHostPropagation(host);

  const shadow = host.attachShadow({ mode: "open" });
  const styleEl = document.createElement("style");
  styleEl.textContent = OVERLAY_CSS;
  shadow.appendChild(styleEl);

  const root = document.createElement("div");
  root.className = "ps-root";
  shadow.appendChild(root);

  document.documentElement.appendChild(host);

  let expanded = false;

  async function fetchTabState(): Promise<TabStateReply | null> {
    try {
      return (await chrome.runtime.sendMessage({
        type: "get-content-tab-state",
      })) as TabStateReply;
    } catch {
      return null;
    }
  }

  /**
   * Shield FAB only when the user still needs to sign in on this URL.
   * Signed-in users without a matching workspace use the annotations panel (repo dropdown there).
   */
  function mode(s: TabStateReply | null): "hidden" | "auth" | "loading" {
    if (!s?.tabUrl?.startsWith("http")) return "hidden";
    if (s.workspaces.length > 0) return "hidden";
    if (!s.hasToken) return "auth";
    return "hidden";
  }

  function render(): void {
    if (!host.isConnected) return;
    void readIsPageUiEnabled().then((enabled) => {
      if (!enabled) {
        host.style.display = "none";
        return;
      }
      void fetchTabState().then((s) => {
        renderWithState(s);
      });
    });
  }

  function renderWithState(s: TabStateReply | null): void {
    if (!host.isConnected) return;
    const m = s ? mode(s) : "loading";
    if (m === "hidden" || m === "loading") {
      host.style.display = "none";
      return;
    }
    host.style.display = "block";

    const showPanel = expanded;
    const login = s?.loginState;

    let panelHtml = "";

    if (m === "auth") {
      if (login?.status === "polling" && login.code) {
        panelHtml = `
          <div class="ps-title">Sign in to Polyscope</div>
          <p class="ps-sub">Enter this code on the Polyscope login page:</p>
          <div class="ps-code" data-copy-code title="Click to copy">${esc(login.code)}</div>
          <div class="ps-code-hint">Click code to copy</div>
          ${
            login.authUrl
              ? `<a class="ps-btn ps-btn-primary" href="${esc(login.authUrl)}" target="_blank" rel="noopener noreferrer">Open login page</a>`
              : ""
          }
          <button type="button" class="ps-btn ps-btn-secondary" data-cancel-login>Cancel</button>
          <p class="ps-muted">Waiting for authorization…</p>
        `;
      } else if (login?.status === "expired") {
        panelHtml = `
          <div class="ps-title">Code expired</div>
          <p class="ps-sub">Start a new sign-in.</p>
          <button type="button" class="ps-btn ps-btn-primary" data-retry-login>Try again</button>
        `;
      } else {
        panelHtml = `
          <div class="ps-title">Polyscope</div>
          <p class="ps-sub">Connect your account to link this preview tab to a workspace.</p>
          <button type="button" class="ps-btn ps-btn-primary" data-start-login>Sign in</button>
        `;
      }
    }

    root.innerHTML = `
      <div class="ps-wrap">
        ${
          showPanel
            ? `<div class="ps-panel" data-panel>${panelHtml}</div>`
            : ""
        }
        <button type="button" class="ps-fab" data-toggle aria-label="Polyscope" title="Polyscope">
          <img class="ps-fab-icon" src="${esc(POLYSCOPE_FAB_ICON_URL)}" width="22" height="22" alt="" draggable="false" />
        </button>
      </div>
    `;

    const panel = root.querySelector("[data-panel]");

    const fab = root.querySelector("[data-toggle]");
    fab?.addEventListener("click", (e) => {
      e.preventDefault();
      expanded = !expanded;
      void fetchTabState().then((fresh) => {
        renderWithState(fresh);
      });
    });

    panel?.querySelector("[data-start-login]")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "start-login" });
    });
    panel?.querySelector("[data-retry-login]")?.addEventListener("click", () => {
      chrome.storage.local.remove("loginState");
      chrome.runtime.sendMessage({ type: "start-login" });
    });
    panel?.querySelector("[data-cancel-login]")?.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "cancel-login" });
    });
    panel?.querySelector("[data-copy-code]")?.addEventListener("click", (ev) => {
      const el = ev.currentTarget as HTMLElement;
      const t = el.textContent?.replace(/\s/g, "") ?? "";
      if (t) navigator.clipboard.writeText(t).catch(() => {});
    });

  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (
      changes.apiToken ||
      changes.loginState ||
      changes.matchedWorkspaces ||
      changes.selectedWorkspace ||
      changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]
    ) {
      render();
    }
  });

  window.addEventListener("polyscope:page-url-changed", () => {
    render();
  });

  render();
}
