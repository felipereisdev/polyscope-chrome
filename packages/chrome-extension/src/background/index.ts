/**
 * Polyscope background service worker.
 *
 * Authenticates with the Polyscope API, monitors tab URL changes,
 * and detects matching workspaces via the JS SDK.
 */

import { Polyscope, type Workspace, type WorkspaceData } from "@polyscope/sdk";

/** Serializable workspace info stored in chrome.storage and sent to popup/content script. */
export interface WorkspaceInfo {
  id: string;
  branch: string;
  repositoryName: string;
  repositoryFullName: string;
  agentStatus: string | null;
  status: string;
}

/** Extract serializable info from a Workspace SDK object. */
function toWorkspaceInfo(ws: Workspace): WorkspaceInfo {
  return {
    id: ws.id,
    branch: ws.branch,
    repositoryName: ws.repository?.name ?? "Unknown",
    repositoryFullName: ws.repository?.fullName ?? "Unknown",
    agentStatus: ws.agent?.status ?? null,
    status: ws.status,
  };
}

const BACKEND_URL = "https://getpolyscope.com";

/** In-page FABs / markers — toggled by clicking the extension toolbar icon. */
const POLYSCOPE_PAGE_UI_ENABLED_KEY = "polyscopeExtensionUiEnabled";

/** Per-tab chosen repository when no workspace matches yet (annotations → create workspace on send). */
const POLYSCOPE_DRAFT_REPO_BY_TAB_KEY = "polyscopeDraftRepoByTab";

/** Remembered repo per hostname when no workspace matches (survives same-host navigation). */
const POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY = "polyscopeDraftRepoByHostname";

/** Tracks last seen hostname per tab so we clear tab-scoped draft when the host changes. */
const POLYSCOPE_TAB_LAST_HOSTNAME_KEY = "polyscopeTabLastHostname";

interface DraftRepoForTab {
  repositoryId: string;
  serverId: string | null;
}

/** Stored in the per-tab map; includes origin so stale entries are ignored after host changes. */
interface DraftRepoTabStored extends DraftRepoForTab {
  originHostname: string;
}

function draftRepoTabKey(tabId: number): string {
  return String(tabId);
}

function normalizeHostname(url: string): string | null {
  if (!url.startsWith("http://") && !url.startsWith("https://")) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

async function readLastHostnameForTab(tabId: number): Promise<string | undefined> {
  const { [POLYSCOPE_TAB_LAST_HOSTNAME_KEY]: raw = {} } =
    await chrome.storage.session.get(POLYSCOPE_TAB_LAST_HOSTNAME_KEY);
  return (raw as Record<string, string>)[draftRepoTabKey(tabId)];
}

async function updateLastHostnameForTab(
  tabId: number,
  url: string,
): Promise<void> {
  const { [POLYSCOPE_TAB_LAST_HOSTNAME_KEY]: raw = {} } =
    await chrome.storage.session.get(POLYSCOPE_TAB_LAST_HOSTNAME_KEY);
  const map = { ...(raw as Record<string, string>) };
  const k = draftRepoTabKey(tabId);
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    delete map[k];
  } else {
    const host = normalizeHostname(url);
    if (host) map[k] = host;
    else delete map[k];
  }
  await chrome.storage.session.set({ [POLYSCOPE_TAB_LAST_HOSTNAME_KEY]: map });
}

/**
 * When the tab's URL host changes, drop tab-scoped draft (hostname map still holds preference).
 */
async function clearTabDraftIfHostnameChanged(
  tabId: number,
  url: string,
): Promise<void> {
  const host = normalizeHostname(url);
  const prev = await readLastHostnameForTab(tabId);
  if (host && prev !== undefined && prev !== host) {
    await clearDraftRepoForTab(tabId);
  }
}

async function handleTabUrlNavigation(tabId: number, url: string): Promise<void> {
  await clearTabDraftIfHostnameChanged(tabId, url);
  await updateLastHostnameForTab(tabId, url);
  await checkUrlForWorkspace(tabId, url);
}

function resolveDraftRepoForContentScript(
  tabId: number,
  tabUrl: string | null | undefined,
  draftMap: Record<string, DraftRepoTabStored>,
  hostMap: Record<string, DraftRepoForTab>,
): DraftRepoForTab | null {
  const curHost = tabUrl ? normalizeHostname(tabUrl) : null;
  const rawTab = draftMap[draftRepoTabKey(tabId)] ?? null;
  let tabDraft: DraftRepoForTab | null = null;
  if (rawTab && curHost) {
    if (!rawTab.originHostname || rawTab.originHostname === curHost) {
      tabDraft = {
        repositoryId: rawTab.repositoryId,
        serverId: rawTab.serverId,
      };
    }
  } else if (rawTab && !curHost) {
    tabDraft = {
      repositoryId: rawTab.repositoryId,
      serverId: rawTab.serverId,
    };
  }
  const hostDraft =
    curHost && hostMap[curHost]
      ? {
          repositoryId: hostMap[curHost].repositoryId,
          serverId: hostMap[curHost].serverId,
        }
      : null;
  return tabDraft ?? hostDraft;
}

async function clearDraftRepoForTab(tabId: number): Promise<void> {
  const { [POLYSCOPE_DRAFT_REPO_BY_TAB_KEY]: raw = {} } =
    await chrome.storage.local.get(POLYSCOPE_DRAFT_REPO_BY_TAB_KEY);
  const map = raw as Record<string, DraftRepoTabStored>;
  const k = draftRepoTabKey(tabId);
  if (!map[k]) return;
  delete map[k];
  await chrome.storage.local.set({ [POLYSCOPE_DRAFT_REPO_BY_TAB_KEY]: map });
}

async function syncPageUiToolbarState(): Promise<void> {
  const { [POLYSCOPE_PAGE_UI_ENABLED_KEY]: v } = await chrome.storage.local.get(
    POLYSCOPE_PAGE_UI_ENABLED_KEY,
  );
  const on = v === true;
  // Avoid setting badge text here — workspace match count uses per-tab badges.
  await chrome.action.setTitle({
    title: on
      ? "Polyscope — in-page tools on (click to turn off)"
      : "Polyscope — in-page tools off (click to turn on)",
  });
}
const POLL_INTERVAL_MS = 3_000;
const MAX_POLL_DURATION_MS = 10 * 60 * 1_000; // 10 minutes

let client: Polyscope | null = null;
let loginAbortController: AbortController | null = null;

/** Initialize or re-initialize the SDK client from stored API token. */
async function initClient(): Promise<Polyscope | null> {
  const { apiToken } = await chrome.storage.local.get("apiToken");
  if (!apiToken) {
    client = null;
    return null;
  }
  client = new Polyscope({ apiToken });
  return client;
}

/**
 * Request a device code from the backend.
 * Returns the code and auth URL immediately so the popup can display them.
 * Starts polling in the background (fire-and-forget).
 */
async function requestDeviceCode(): Promise<{
  ok: boolean;
  code?: string;
  authUrl?: string;
  error?: string;
}> {
  loginAbortController?.abort();
  loginAbortController = new AbortController();
  const signal = loginAbortController.signal;

  try {
    const res = await fetch(`${BACKEND_URL}/api/auth/device-codes`, {
      method: "POST",
      headers: { Accept: "application/json" },
      signal,
    });

    if (!res.ok) {
      return { ok: false, error: "Failed to start login. Please try again." };
    }

    const { deviceCodeId, code } = (await res.json()) as {
      deviceCodeId: string;
      code: string;
    };

    // Format code with hyphen for readability: ABCDEFGH -> ABCD-EFGH
    const formatted = code.slice(0, 4) + "-" + code.slice(4);
    const authUrl = `${BACKEND_URL}/auth/device-code?code=${encodeURIComponent(formatted)}`;

    // Store login state so popup can show the code
    await chrome.storage.local.set({
      loginState: { status: "polling", code: formatted, authUrl },
    });

    // Start polling in the background (don't await — let the popup proceed)
    pollForApproval(deviceCodeId, signal);

    return { ok: true, code: formatted, authUrl };
  } catch (err: unknown) {
    if (signal.aborted) return { ok: false, error: "Login cancelled." };
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Login failed.",
    };
  }
}

/** Poll for device-code approval in the background. */
async function pollForApproval(
  deviceCodeId: string,
  signal: AbortSignal,
): Promise<void> {
  const startTime = Date.now();

  while (Date.now() - startTime < MAX_POLL_DURATION_MS) {
    if (signal.aborted) return;

    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));

    if (signal.aborted) return;

    try {
      const pollRes = await fetch(
        `${BACKEND_URL}/api/auth/device-codes/${deviceCodeId}/poll`,
        { headers: { Accept: "application/json" }, signal },
      );

      if (!pollRes.ok) continue;

      const poll = (await pollRes.json()) as {
        status: "pending" | "approved" | "expired";
        token?: string;
      };

      if (poll.status === "approved" && poll.token) {
        await chrome.storage.local.set({ apiToken: poll.token });
        await chrome.storage.local.remove("loginState");
        await initClient();

        const [tab] = await chrome.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (tab?.id && tab.url) {
          await handleTabUrlNavigation(tab.id, tab.url);
        }
        return;
      }

      if (poll.status === "expired") {
        await chrome.storage.local.set({
          loginState: { status: "expired" },
        });
        return;
      }
    } catch (err: unknown) {
      if (signal.aborted) return;
    }
  }

  // Timed out
  await chrome.storage.local.set({
    loginState: { status: "expired" },
  });
}

/** Cancel any in-progress login. */
function cancelLogin(): void {
  loginAbortController?.abort();
  loginAbortController = null;
  chrome.storage.local.remove("loginState");
}

/** Clear badge and stored workspace data for a tab. */
async function clearTabState(tabId: number): Promise<void> {
  await chrome.action.setBadgeText({ text: "", tabId });
  const { matchedWorkspaces = {} } = await chrome.storage.local.get(
    "matchedWorkspaces",
  );
  delete matchedWorkspaces[tabId];
  await chrome.storage.local.set({ matchedWorkspaces });
}

/** Notify the content script in a tab about the selected workspace. */
async function notifyContentScript(
  tabId: number,
  workspace: WorkspaceInfo | null,
): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: "workspace-selected",
      workspace,
    });
  } catch {
    // Content script may not be loaded yet
  }
}

/** Check if a URL matches any workspace and update badge/storage. */
async function checkUrlForWorkspace(
  tabId: number,
  url: string,
): Promise<void> {
  if (!client) {
    await initClient();
  }

  if (!client) {
    await clearTabState(tabId);
    return;
  }

  // Skip non-http(s) URLs
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    await clearTabState(tabId);
    return;
  }

  try {
    const workspaces = await client.findWorkspacesByPreviewUrl(url);
    const { matchedWorkspaces = {} } = await chrome.storage.local.get(
      "matchedWorkspaces",
    );

    if (workspaces.length > 0) {
      const infos = workspaces.map(toWorkspaceInfo);
      matchedWorkspaces[tabId] = infos;
      await chrome.storage.local.set({ matchedWorkspaces });
      await clearDraftRepoForTab(tabId);

      await chrome.action.setBadgeText({
        text: String(workspaces.length),
        tabId,
      });
      await chrome.action.setBadgeBackgroundColor({
        color: "#30d158",
        tabId,
      });

      // Auto-select if only one workspace matches
      const { selectedWorkspace } = await chrome.storage.local.get(
        "selectedWorkspace",
      );
      if (!selectedWorkspace || !infos.some((w) => w.id === selectedWorkspace.id)) {
        if (infos.length === 1) {
          await chrome.storage.local.set({ selectedWorkspace: infos[0] });
          await notifyContentScript(tabId, infos[0]);
        }
      }
    } else {
      delete matchedWorkspaces[tabId];
      await chrome.storage.local.set({ matchedWorkspaces });
      await chrome.action.setBadgeText({ text: "", tabId });
    }
  } catch (error) {
    console.error("[Polyscope] Error checking workspace:", error);
    await clearTabState(tabId);
  }
}

// --- Event listeners ---

/** When a tab is activated, sync hostname tracking and workspace match. */
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url) {
      await handleTabUrlNavigation(tabId, tab.url);
    }
  } catch {
    // Tab may have been closed
  }
});

/** When a tab's URL changes (navigation), re-check. */
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.url) {
    await handleTabUrlNavigation(tabId, changeInfo.url);
  }
});

/** Clean up storage when a tab is closed. */
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const { matchedWorkspaces = {} } = await chrome.storage.local.get(
    "matchedWorkspaces",
  );
  delete matchedWorkspaces[tabId];
  await chrome.storage.local.set({ matchedWorkspaces });
  await clearDraftRepoForTab(tabId);
  const { [POLYSCOPE_TAB_LAST_HOSTNAME_KEY]: raw = {} } =
    await chrome.storage.session.get(POLYSCOPE_TAB_LAST_HOSTNAME_KEY);
  const hostMap = { ...(raw as Record<string, string>) };
  delete hostMap[draftRepoTabKey(tabId)];
  await chrome.storage.session.set({ [POLYSCOPE_TAB_LAST_HOSTNAME_KEY]: hostMap });
});

/** Send a message to the content script in the active tab. */
async function sendToActiveTab(
  message: Record<string, unknown>,
): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id) {
      await chrome.tabs.sendMessage(tab.id, message);
    }
  } catch {
    // Content script may not be loaded
  }
}

/** Handle messages from content scripts and popup. */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "page-loaded" && sender.tab?.id && message.url) {
    void handleTabUrlNavigation(sender.tab.id, message.url as string);
  }

  if (message.type === "start-login") {
    requestDeviceCode().then((result) => {
      sendResponse(result);
    });
    return true; // Keep message channel open for async response
  }

  if (message.type === "cancel-login") {
    cancelLogin();
    sendResponse({ ok: true });
  }

  if (message.type === "logout") {
    chrome.storage.local.remove("apiToken").then(async () => {
      client = null;
      await chrome.storage.local.remove([
        "matchedWorkspaces",
        "selectedWorkspace",
        "lastSelectedElement",
        "loginState",
        POLYSCOPE_DRAFT_REPO_BY_TAB_KEY,
        POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY,
      ]);
      await chrome.storage.session.remove(POLYSCOPE_TAB_LAST_HOSTNAME_KEY);
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs) {
        if (tab.id) {
          await chrome.action.setBadgeText({ text: "", tabId: tab.id });
        }
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === "token-updated") {
    initClient().then(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id && tab.url) {
        await handleTabUrlNavigation(tab.id, tab.url);
      }
    });
    sendResponse({ ok: true });
  }

  if (message.type === "get-tab-workspaces") {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        if (!tab?.id) {
          sendResponse({ workspaces: [], selectedId: null });
          return;
        }
        const { matchedWorkspaces = {}, selectedWorkspace = null } =
          await chrome.storage.local.get([
            "matchedWorkspaces",
            "selectedWorkspace",
          ]);
        sendResponse({
          workspaces: matchedWorkspaces[tab.id] ?? [],
          selectedId: selectedWorkspace?.id ?? null,
        });
      });
    return true; // Keep message channel open for async response
  }

  if (message.type === "get-content-tab-state" && sender.tab?.id) {
    const tabId = sender.tab.id;
    (async () => {
      const {
        apiToken,
        loginState,
        matchedWorkspaces = {},
        selectedWorkspace,
        [POLYSCOPE_DRAFT_REPO_BY_TAB_KEY]: draftMapRaw = {},
        [POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY]: hostDraftRaw = {},
      } = await chrome.storage.local.get([
        "apiToken",
        "loginState",
        "matchedWorkspaces",
        "selectedWorkspace",
        POLYSCOPE_DRAFT_REPO_BY_TAB_KEY,
        POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY,
      ]);
      const draftMap = draftMapRaw as Record<string, DraftRepoTabStored>;
      const hostMap = hostDraftRaw as Record<string, DraftRepoForTab>;
      const draftRepo = resolveDraftRepoForContentScript(
        tabId,
        sender.tab?.url ?? null,
        draftMap,
        hostMap,
      );
      sendResponse({
        hasToken: !!apiToken,
        loginState: loginState ?? null,
        workspaces: matchedWorkspaces[tabId] ?? [],
        tabUrl: sender.tab?.url ?? null,
        selectedWorkspaceId: selectedWorkspace?.id ?? null,
        draftRepo,
      });
    })();
    return true;
  }

  if (message.type === "set-draft-repo-for-tab" && sender.tab?.id) {
    const tabId = sender.tab.id;
    const tabUrl = sender.tab.url ?? "";
    const { repositoryId, serverId } = message as {
      repositoryId?: string | null;
      serverId?: string | null;
    };
    (async () => {
      const { [POLYSCOPE_DRAFT_REPO_BY_TAB_KEY]: raw = {} } =
        await chrome.storage.local.get(POLYSCOPE_DRAFT_REPO_BY_TAB_KEY);
      const map = { ...(raw as Record<string, DraftRepoTabStored>) };
      const k = draftRepoTabKey(tabId);
      const host = normalizeHostname(tabUrl);

      const { [POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY]: hostRaw = {} } =
        await chrome.storage.local.get(POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY);
      const hostMap = { ...(hostRaw as Record<string, DraftRepoForTab>) };

      if (!repositoryId) {
        delete map[k];
        if (host) delete hostMap[host];
      } else if (host) {
        const entry: DraftRepoTabStored = {
          repositoryId,
          serverId: serverId ?? null,
          originHostname: host,
        };
        map[k] = entry;
        hostMap[host] = {
          repositoryId,
          serverId: serverId ?? null,
        };
      } else {
        delete map[k];
      }

      await chrome.storage.local.set({
        [POLYSCOPE_DRAFT_REPO_BY_TAB_KEY]: map,
        [POLYSCOPE_DRAFT_REPO_BY_HOSTNAME_KEY]: hostMap,
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (message.type === "list-repositories") {
    (async () => {
      if (!client) {
        await initClient();
      }
      if (!client) {
        sendResponse({
          ok: false,
          error: "Not authenticated",
          repositories: [],
        });
        return;
      }
      try {
        const list = await client.repositories();
        sendResponse({
          ok: true,
          repositories: list.map((r) => ({
            id: r.id,
            name: r.name,
            fullName: r.name,
            path: r.path,
            serverId: r.serverId,
          })),
        });
      } catch (error: unknown) {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Failed to list repositories",
          repositories: [],
        });
      }
    })();
    return true;
  }

  if (message.type === "create-workspace-for-tab" && sender.tab?.id) {
    const tabId = sender.tab.id;
    const url = sender.tab.url;
    const { repositoryId, serverId, prompt: userPrompt } = message as {
      repositoryId?: string;
      serverId?: string | null;
      prompt?: string;
    };

    (async () => {
      if (!repositoryId || !url?.startsWith("http")) {
        sendResponse({ ok: false, error: "Invalid request" });
        return;
      }
      if (!client) {
        await initClient();
      }
      if (!client) {
        sendResponse({ ok: false, error: "Not authenticated" });
        return;
      }
      const prompt =
        userPrompt != null && userPrompt.trim() !== ""
          ? userPrompt.trim()
          : "Workspace created from the Polyscope browser extension for this preview page.";
      try {
        // Use direct fetch because the published SDK's createWorkspace
        // doesn't support the preview_url parameter yet.
        const { apiToken } = await chrome.storage.local.get("apiToken");
        const body: Record<string, unknown> = {
          repository_id: repositoryId,
          prompt,
        };
        if (serverId) body.server_id = serverId;
        if (url) body.preview_url = url;

        const res = await fetch(`${BACKEND_URL}/api/workspaces`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiToken}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => null);
          throw new Error(
            (errBody as { message?: string })?.message ??
              `Request failed (${res.status})`,
          );
        }
        const { data: wsData } = (await res.json()) as { data: WorkspaceData };
        const info: WorkspaceInfo = {
          id: wsData.id,
          branch: wsData.branch,
          repositoryName: wsData.repository?.name ?? "Unknown",
          repositoryFullName: wsData.repository?.full_name ?? "Unknown",
          agentStatus: wsData.agent?.status ?? null,
          status: wsData.status,
        };
        const { matchedWorkspaces = {} } = await chrome.storage.local.get(
          "matchedWorkspaces",
        );
        matchedWorkspaces[tabId] = [info];
        await chrome.storage.local.set({
          matchedWorkspaces,
          selectedWorkspace: info,
        });
        await clearDraftRepoForTab(tabId);
        await chrome.action.setBadgeText({ text: "1", tabId });
        await chrome.action.setBadgeBackgroundColor({
          color: "#30d158",
          tabId,
        });
        await notifyContentScript(tabId, info);
        sendResponse({ ok: true, workspace: info });
      } catch (error: unknown) {
        sendResponse({
          ok: false,
          error:
            error instanceof Error ? error.message : "Failed to create workspace",
        });
      }
    })();
    return true;
  }

  if (message.type === "select-workspace") {
    const workspace: WorkspaceInfo | null = message.workspace;
    chrome.storage.local.set({ selectedWorkspace: workspace }).then(async () => {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (tab?.id) {
        await notifyContentScript(tab.id, workspace);
      }
      sendResponse({ ok: true });
    });
    return true;
  }

  if (message.type === "activate-picker") {
    sendToActiveTab({ type: "activate-picker" });
    sendResponse({ ok: true });
  }

  if (message.type === "element-selected") {
    // Forward element selection to storage so popup can access it
    chrome.storage.local
      .set({
        lastSelectedElement: {
          selector: message.selector,
          tag: message.tag,
          text: message.text,
        },
      })
      .then(() => {
        chrome.windows.create({
          url: chrome.runtime.getURL("popup.html"),
          type: "popup",
          width: 420,
          height: 640,
          focused: true,
        });
      });
  }

  if (message.type === "send-prompt") {
    const { workspaceId, prompt } = message as {
      workspaceId: string;
      prompt: string;
    };

    (async () => {
      if (!client) {
        await initClient();
      }
      if (!client) {
        sendResponse({ ok: false, error: "Not authenticated" });
        return;
      }
      try {
        const ws = await client.workspace(workspaceId);
        await ws.prompt(prompt);
        // Clear selected element after successful send
        await chrome.storage.local.remove("lastSelectedElement");
        sendResponse({ ok: true });
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : "Failed to send prompt";
        sendResponse({ ok: false, error: msg });
      }
    })();
    return true; // Keep message channel open for async response
  }

  if (message.type === "get-tab-url") {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        sendResponse({ url: tab?.url ?? null });
      });
    return true;
  }

  if (message.type === "capture-screenshot") {
    chrome.tabs
      .captureVisibleTab({ format: "png" })
      .then((dataUrl) => {
        sendResponse({ ok: true, dataUrl });
      })
      .catch((error) => {
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Failed to capture screenshot",
        });
      });
    return true;
  }

  if (message.type === "picker-cancelled") {
    // No-op — picker already cleaned up in content script
  }
});

/** Handle keyboard shortcut commands. */
chrome.commands.onCommand.addListener((command) => {
  if (command === "activate-picker") {
    sendToActiveTab({ type: "activate-picker" });
  }
});

/** On install/update, initialize the client. */
chrome.runtime.onInstalled.addListener(async () => {
  console.log("[Polyscope] Extension installed");
  await initClient();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "polyscope-open-panel",
      title: "Open Polyscope panel…",
      contexts: ["action"],
    });
  });
  await syncPageUiToolbarState();
});

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    void syncPageUiToolbarState();
  });
}

chrome.action.onClicked.addListener(() => {
  void (async () => {
    const { [POLYSCOPE_PAGE_UI_ENABLED_KEY]: v } = await chrome.storage.local.get(
      POLYSCOPE_PAGE_UI_ENABLED_KEY,
    );
    await chrome.storage.local.set({
      [POLYSCOPE_PAGE_UI_ENABLED_KEY]: v !== true,
    });
  })();
});

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "polyscope-open-panel") {
    chrome.windows.create({
      url: chrome.runtime.getURL("popup.html"),
      type: "popup",
      width: 420,
      height: 640,
      focused: true,
    });
  }
});

void syncPageUiToolbarState();

/** When storage changes (e.g., token cleared), re-init. */
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.apiToken) {
    initClient();
  }
  if (area === "local" && changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]) {
    void syncPageUiToolbarState();
  }
});
