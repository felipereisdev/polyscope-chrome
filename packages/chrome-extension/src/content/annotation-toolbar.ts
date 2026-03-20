/**
 * When a workspace matches the tab, show an in-page toolbar to batch annotations (instruckt-style).
 */

import {
  POLYSCOPE_FONT_IMPORT,
  POLYSCOPE_HOST_DESIGN_TOKENS,
  POLYSCOPE_HOST_DESIGN_TOKENS_DARK,
} from "./polyscope-theme";
import { POLYSCOPE_PAGE_UI_ENABLED_KEY, readIsPageUiEnabled } from "./ui-state";
import {
  clearAnnotationsForSiteHost,
  currentSiteHostKey,
  formatSiteHostAnnotationsPrompt,
  getAnnotationCount,
  getAnnotationCountForSiteHost,
  loadAnnotationsForSiteHost,
  startAnnotationMode,
} from "./annotations";

const HOST_ID = "polyscope-annotation-toolbar-host";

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
  ] as const) {
    host.addEventListener(evt, (e) => e.stopPropagation());
  }
}

const TOOLBAR_CSS = `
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
.t-wrap {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
  max-width: min(380px, calc(100vw - 32px));
}
.t-fab {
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
  position: relative;
  flex-shrink: 0;
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.t-fab:hover:not(:disabled) { opacity: 0.92; transform: scale(1.03); }
.t-fab:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}
.t-fab-icon {
  display: block;
  width: 22px;
  height: 22px;
  object-fit: contain;
  pointer-events: none;
}
.t-badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--ps-destructive);
  color: var(--ps-destructive-foreground);
  font-size: 10px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
  display: none;
}
.t-badge.on { display: block; }
.t-panel {
  width: min(360px, calc(100vw - 32px));
  max-height: min(70vh, 520px);
  display: flex;
  flex-direction: column;
  background: var(--ps-background);
  border: 1px solid var(--ps-border);
  border-radius: var(--ps-radius);
  box-shadow: var(--ps-shadow-panel);
  overflow: hidden;
}
.t-head {
  padding: 12px 14px;
  border-bottom: 1px solid var(--ps-border);
}
.t-head h2 { margin: 0; font-size: 14px; font-weight: 600; color: var(--ps-foreground); letter-spacing: -0.02em; }
.t-head p { margin: 4px 0 0; font-size: 11px; color: var(--ps-muted-foreground); }
.t-body { padding: 10px 14px 14px; overflow-y: auto; flex: 1; }
.t-actions { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
.t-btn {
  width: 100%;
  padding: 9px 16px;
  border-radius: calc(var(--ps-radius) - 2px);
  border: none;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  font-family: inherit;
  transition: opacity 0.15s ease;
}
.t-btn-primary { background: var(--ps-primary); color: var(--ps-primary-foreground); }
.t-btn-primary:hover:not(:disabled) { opacity: 0.9; }
.t-btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
.t-btn-secondary {
  background: var(--ps-secondary);
  color: var(--ps-secondary-foreground);
  border: 1px solid var(--ps-border);
}
.t-btn-secondary:hover:not(:disabled) { opacity: 0.92; }
.t-btn-secondary:disabled { opacity: 0.45; cursor: not-allowed; }
.t-btn-danger {
  background: transparent;
  color: var(--ps-destructive);
  border: 1px solid var(--ps-destructive);
  font-weight: 500;
}
.t-btn-danger:hover:not(:disabled) { opacity: 0.88; }
.t-btn-danger:disabled { opacity: 0.45; cursor: not-allowed; }
.t-select:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.t-err { font-size: 12px; color: var(--ps-destructive); margin-bottom: 8px; }
.t-hint { font-size: 12px; color: var(--ps-muted-foreground); margin: 0; line-height: 1.45; }
.t-site-scope { font-size: 11px; color: var(--ps-muted-foreground); margin: 0 0 10px; line-height: 1.4; }
.t-repo { margin-bottom: 12px; }
.t-repo-loading {
  font-size: 12px;
  color: var(--ps-muted-foreground);
  margin: 0 0 12px;
}
.t-repo label { display: block; font-size: 11px; color: var(--ps-muted-foreground); margin-bottom: 4px; }
.t-select {
  width: 100%;
  padding: 8px 10px;
  border-radius: calc(var(--ps-radius) - 2px);
  border: 1px solid var(--ps-border);
  background: var(--ps-background);
  color: var(--ps-foreground);
  font-size: 13px;
  font-family: inherit;
}
`;

interface RepoRow {
  id: string;
  name: string;
  fullName: string;
  path: string;
  serverId: string | null;
}

interface TabState {
  hasToken: boolean;
  workspaces: unknown[];
  selectedWorkspaceId: string | null;
  tabUrl: string | null;
  draftRepo: { repositoryId: string; serverId: string | null } | null;
}

export function mountAnnotationToolbar(): void {
  if (!window.location.protocol.startsWith("http")) return;
  const existing = document.getElementById(HOST_ID) as HTMLElement | null;
  if (existing) {
    existing.style.display = "";
    return;
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.setAttribute("data-polyscope", "annotation-toolbar");
  stopHostPropagation(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = TOOLBAR_CSS;
  shadow.appendChild(style);
  const root = document.createElement("div");
  root.className = "t-root";
  shadow.appendChild(root);
  document.documentElement.appendChild(host);

  let expanded = false;
  let sending = false;
  /** True while clearing all annotations for this site (async storage write). */
  let clearingSite = false;
  let sendError: string | null = null;
  /** `null` = not loaded for this “session” (reset on URL / token change). */
  let repos: RepoRow[] | null = null;
  let reposError: string | null = null;
  let reposFetchInFlight = false;
  /** Bumped when URL/token changes so stale list-repositories responses are ignored. */
  let reposFetchGeneration = 0;

  async function fetchState(): Promise<TabState | null> {
    try {
      return (await chrome.runtime.sendMessage({
        type: "get-content-tab-state",
      })) as TabState | null;
    } catch {
      return null;
    }
  }

  async function render(): Promise<void> {
    if (!host.isConnected) return;
    if (!(await readIsPageUiEnabled())) {
      host.style.display = "none";
      return;
    }
    const s = await fetchState();
    const matched = (s?.workspaces?.length ?? 0) > 0;
    const draft = s?.draftRepo ?? null;
    const hasDraftRepo = !!draft?.repositoryId;
    const showToolbar =
      !!s?.tabUrl?.startsWith("http") && !!s?.hasToken;
    if (!showToolbar) {
      host.style.display = "none";
      return;
    }
    host.style.display = "block";

    const siteHost = currentSiteHostKey();
    const siteCount = await getAnnotationCountForSiteHost(siteHost);
    const pageCount = await getAnnotationCount();
    const wsId = s?.selectedWorkspaceId ?? null;

    const errBlock = sendError ? `<div class="t-err">${esc(sendError)}</div>` : "";

    const headSubtitle = matched
      ? "Add pins on any page on this site (same host). Open the panel here to send every pin in one prompt."
      : "Pick a repository, add pins across pages on this site, then send once to create a workspace for this tab’s URL.";
    const siteScopeHint =
      siteCount > 0 && pageCount < siteCount
        ? `<p class="t-site-scope">${esc(String(pageCount))} on this page · ${esc(String(siteCount))} total on this site</p>`
        : "";

    let repoBlock = "";
    if (expanded && !matched) {
      if (repos === null) {
        repoBlock = `<p class="t-repo-loading">Loading repositories…</p>`;
      } else if (reposError) {
        repoBlock = `<div class="t-err">${esc(reposError)}</div>`;
      } else if (repos.length === 0) {
        repoBlock = `<p class="t-repo-loading">No repositories found. Add a repo in the Polyscope app first.</p>`;
      } else {
        const opts = repos
          .map(
            (r) =>
              `<option value="${esc(r.id)}" data-server="${esc(r.serverId ?? "")}">${esc(r.fullName || r.name)}</option>`,
          )
          .join("");
        repoBlock = `
          <div class="t-repo">
            <label for="polyscope-repo-select">Repository</label>
            <select id="polyscope-repo-select" class="t-select" data-polyscope-repo>
              <option value="">Select a repository…</option>
              ${opts}
            </select>
          </div>`;
      }
    }

    function scheduleRepoFetchIfNeeded(): void {
      if (!expanded || matched || repos !== null || reposFetchInFlight) return;
      reposFetchInFlight = true;
      const gen = reposFetchGeneration;
      void (async () => {
        try {
          const res = (await chrome.runtime.sendMessage({
            type: "list-repositories",
          })) as { ok: boolean; repositories?: RepoRow[]; error?: string };
          if (gen !== reposFetchGeneration) return;
          if (res.ok && res.repositories) {
            repos = res.repositories;
            reposError = null;
          } else {
            repos = [];
            reposError = res.error ?? "Could not load repositories.";
          }
        } catch (e) {
          if (gen !== reposFetchGeneration) return;
          repos = [];
          reposError =
            e instanceof Error ? e.message : "Could not load repositories.";
        } finally {
          if (gen !== reposFetchGeneration) return;
          reposFetchInFlight = false;
          if (host.isConnected) void render();
        }
      })();
    }

    scheduleRepoFetchIfNeeded();

    const uiLocked = sending || clearingSite;

    const sendDisabled =
      uiLocked ||
      siteCount === 0 ||
      (matched && !wsId) ||
      (!matched && !hasDraftRepo);

    const sendLabel = sending
      ? "Sending…"
      : !matched && hasDraftRepo
        ? `Create workspace & send ${siteCount}`
        : `Send ${siteCount} to workspace`;

    const footHint =
      matched && !wsId
        ? `<p style="font-size:11px;color:var(--ps-muted-foreground);margin:8px 0 0">Select a workspace in the Polyscope extension popup.</p>`
        : "";

    root.innerHTML = `
      <div class="t-wrap">
        ${expanded ? `
        <div class="t-panel" data-panel>
          <div class="t-head">
            <h2>Page annotations</h2>
            <p>${esc(headSubtitle)}</p>
          </div>
          <div class="t-body">
            ${repoBlock}
            ${errBlock}
            ${siteScopeHint}
            <div class="t-actions">
              <button type="button" class="t-btn t-btn-secondary" data-annotate ${uiLocked ? "disabled" : ""}>Add annotations</button>
              <button type="button" class="t-btn t-btn-primary" data-send ${sendDisabled ? "disabled" : ""}>
                ${sendLabel}
              </button>
              <button type="button" class="t-btn t-btn-danger" data-clear ${uiLocked || siteCount === 0 ? "disabled" : ""}>${clearingSite ? "Clearing…" : "Clear all on this site"}</button>
            </div>
            <p class="t-hint">Pins on this page are numbered here; other tabs on the same site still count toward Send. Hover a pin to edit; Send includes every pin stored for this site.</p>
            ${footHint}
          </div>
        </div>` : ""}
        <button type="button" class="t-fab" data-toggle title="Polyscope annotations" ${uiLocked ? "disabled" : ""}>
          <span class="t-badge ${siteCount > 0 ? "on" : ""}">${siteCount > 9 ? "9+" : String(siteCount)}</span>
          <img class="t-fab-icon" src="${esc(POLYSCOPE_FAB_ICON_URL)}" width="22" height="22" alt="" draggable="false" />
        </button>
      </div>
    `;

    root.querySelector("[data-toggle]")?.addEventListener("click", (e) => {
      e.preventDefault();
      if (sending || clearingSite) return;
      expanded = !expanded;
      sendError = null;
      void render();
    });

    const panel = root.querySelector("[data-panel]");
    if (expanded && !matched && draft?.repositoryId) {
      const rs = panel?.querySelector(
        "[data-polyscope-repo]",
      ) as HTMLSelectElement | null;
      if (rs) {
        const hasOpt = Array.from(rs.options).some(
          (o) => o.value === draft.repositoryId,
        );
        if (hasOpt) rs.value = draft.repositoryId;
        if (uiLocked) rs.disabled = true;
      }
    }
    panel?.querySelector("[data-polyscope-repo]")?.addEventListener("change", (ev) => {
      if (sending || clearingSite) return;
      const sel = ev.target as HTMLSelectElement;
      const id = sel.value;
      const opt = sel.selectedOptions[0];
      const serverRaw = opt?.getAttribute("data-server") ?? "";
      const serverId = serverRaw === "" ? null : serverRaw;
      void chrome.runtime.sendMessage({
        type: "set-draft-repo-for-tab",
        repositoryId: id || null,
        serverId,
      });
    });
    panel?.querySelector("[data-annotate]")?.addEventListener("click", () => {
      if (sending || clearingSite) return;
      startAnnotationMode();
      expanded = true;
      void render();
    });
    panel?.querySelector("[data-clear]")?.addEventListener("click", () => {
      void (async () => {
        if (sending || clearingSite || siteCount === 0) return;
        clearingSite = true;
        sendError = null;
        void render();
        try {
          await clearAnnotationsForSiteHost(currentSiteHostKey());
        } finally {
          clearingSite = false;
          void render();
        }
      })();
    });
    panel?.querySelector("[data-send]")?.addEventListener("click", () => {
      void (async () => {
        const state = await fetchState();
        const host = currentSiteHostKey();
        const byPage = await loadAnnotationsForSiteHost(host);
        const batchTotal = byPage.reduce((n, r) => n + r.annotations.length, 0);
        if (batchTotal === 0 || sending || clearingSite) return;

        const matched = (state?.workspaces?.length ?? 0) > 0;
        const sid = state?.selectedWorkspaceId ?? null;
        const draft = state?.draftRepo ?? null;

        sending = true;
        sendError = null;
        void render();

        const prompt = formatSiteHostAnnotationsPrompt(byPage);

        if (matched && sid) {
          chrome.runtime.sendMessage(
            { type: "send-prompt", workspaceId: sid, prompt },
            async (res: { ok?: boolean; error?: string }) => {
              sending = false;
              if (chrome.runtime.lastError) {
                sendError =
                  chrome.runtime.lastError.message ?? "Could not reach extension";
                void render();
                return;
              }
              if (res?.ok) {
                await clearAnnotationsForSiteHost(host);
                sendError = null;
                expanded = false;
              } else {
                sendError = res?.error ?? "Failed to send";
              }
              void render();
            },
          );
          return;
        }

        if (draft?.repositoryId) {
          chrome.runtime.sendMessage(
            {
              type: "create-workspace-for-tab",
              repositoryId: draft.repositoryId,
              serverId: draft.serverId,
              prompt,
            },
            async (res: { ok?: boolean; error?: string }) => {
              sending = false;
              if (chrome.runtime.lastError) {
                sendError =
                  chrome.runtime.lastError.message ?? "Could not reach extension";
                void render();
                return;
              }
              if (res?.ok) {
                await clearAnnotationsForSiteHost(host);
                sendError = null;
                expanded = false;
              } else {
                sendError = res?.error ?? "Failed to create workspace";
              }
              void render();
            },
          );
          return;
        }

        sending = false;
        void render();
      })();
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.apiToken) {
      repos = null;
      reposError = null;
      reposFetchGeneration += 1;
      reposFetchInFlight = false;
    }
    if (
      changes.matchedWorkspaces ||
      changes.selectedWorkspace ||
      changes.polyscopePageAnnotations ||
      changes.polyscopeDraftRepoByTab ||
      changes.polyscopeDraftRepoByHostname ||
      changes.apiToken ||
      changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]
    ) {
      void render();
    }
  });

  window.addEventListener("polyscope:annotations-changed", () => {
    void render();
  });

  window.addEventListener("polyscope:page-url-changed", () => {
    repos = null;
    reposError = null;
    reposFetchGeneration += 1;
    reposFetchInFlight = false;
    void render();
  });

  void render();
}
