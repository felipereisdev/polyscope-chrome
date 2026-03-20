import { useState, useEffect, useRef } from "react";

/** Keep in sync with `packages/chrome-extension/src/content/ui-state.ts` */
const POLYSCOPE_PAGE_UI_ENABLED_KEY = "polyscopeExtensionUiEnabled";

type View = "main" | "settings" | "prompt" | "quick-prompt";

interface WorkspaceInfo {
  id: string;
  branch: string;
  repositoryName: string;
  repositoryFullName: string;
  agentStatus: string | null;
  status: string;
}

interface SelectedElement {
  selector: string;
  tag: string;
  text: string;
}

function AgentStatusBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
        <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground" />
        Idle
      </span>
    );
  }

  const isActive = status === "running" || status === "active";
  const label = status.charAt(0).toUpperCase() + status.slice(1);

  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] ${
        isActive ? "text-success" : "text-muted-foreground"
      }`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          isActive ? "bg-success" : "bg-muted-foreground"
        }`}
      />
      {label}
    </span>
  );
}

export function App() {
  const [view, setView] = useState<View>("main");
  const [hasToken, setHasToken] = useState(false);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedElement, setSelectedElement] = useState<SelectedElement | null>(null);
  const [promptText, setPromptText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ ok: boolean; error?: string } | null>(null);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [capturingScreenshot, setCapturingScreenshot] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginState, setLoginState] = useState<{
    status: string;
    code?: string;
    authUrl?: string;
  } | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const [pageUiOn, setPageUiOn] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    chrome.storage.local.get(POLYSCOPE_PAGE_UI_ENABLED_KEY, (r) => {
      setPageUiOn(r[POLYSCOPE_PAGE_UI_ENABLED_KEY] === true);
    });
  }, []);

  useEffect(() => {
    const onStorage = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== "local" || !changes[POLYSCOPE_PAGE_UI_ENABLED_KEY]) return;
      setPageUiOn(changes[POLYSCOPE_PAGE_UI_ENABLED_KEY].newValue === true);
    };
    chrome.storage.onChanged.addListener(onStorage);
    return () => chrome.storage.onChanged.removeListener(onStorage);
  }, []);

  useEffect(() => {
    chrome.storage.local.get(
      ["apiToken", "lastSelectedElement", "loginState"],
      (result) => {
        setHasToken(!!result.apiToken);
        if (result.lastSelectedElement) {
          setSelectedElement(result.lastSelectedElement);
        }
        if (result.loginState) {
          setLoginState(result.loginState);
          setLoggingIn(true);
        }
      },
    );

    chrome.runtime.sendMessage(
      { type: "get-tab-workspaces" },
      (response) => {
        if (response?.workspaces) {
          setWorkspaces(response.workspaces);
        }
        if (response?.selectedId) {
          setSelectedId(response.selectedId);
        }
      },
    );

    // Listen for storage changes to track login progress
    const onStorageChanged = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string,
    ) => {
      if (area !== "local") return;
      if (changes.loginState) {
        const newVal = changes.loginState.newValue;
        setLoginState(newVal ?? null);
        if (!newVal) setLoggingIn(false);
      }
      if (changes.apiToken) {
        setHasToken(!!changes.apiToken.newValue);
        if (changes.apiToken.newValue) {
          setLoggingIn(false);
          setLoginError(null);
          setLoginState(null);
          // Re-fetch workspaces
          chrome.runtime.sendMessage(
            { type: "get-tab-workspaces" },
            (wsResponse) => {
              if (wsResponse?.workspaces) setWorkspaces(wsResponse.workspaces);
              if (wsResponse?.selectedId) setSelectedId(wsResponse.selectedId);
            },
          );
        }
      }
    };
    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => chrome.storage.onChanged.removeListener(onStorageChanged);
  }, []);

  // Auto-navigate to prompt view when element is selected and we have a workspace
  useEffect(() => {
    if (selectedElement && selectedId && view === "main") {
      setView("prompt");
    }
  }, [selectedElement, selectedId, view]);

  // Fetch the current tab URL
  useEffect(() => {
    chrome.runtime.sendMessage({ type: "get-tab-url" }, (response) => {
      if (response?.url) {
        setPageUrl(response.url);
      }
    });
  }, []);

  // Focus textarea when entering prompt or quick-prompt view
  useEffect(() => {
    if (view === "prompt" || view === "quick-prompt") {
      setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [view]);

  function activatePicker() {
    chrome.runtime.sendMessage({ type: "activate-picker" });
    // Close popup so the user can interact with the page
    window.close();
  }

  function startLogin() {
    setLoggingIn(true);
    setLoginError(null);
    chrome.runtime.sendMessage({ type: "start-login" }, (response) => {
      setLoggingIn(false);
      if (response?.ok) {
        // Code is now stored in loginState; storage listener will update UI
        // Polling happens in the background automatically
      } else if (response?.error) {
        setLoginState(null);
        setLoginError(response.error);
      }
    });
  }

  function cancelLogin() {
    chrome.runtime.sendMessage({ type: "cancel-login" });
    setLoggingIn(false);
    setLoginState(null);
    setLoginError(null);
  }

  async function logout() {
    chrome.runtime.sendMessage({ type: "logout" }, () => {
      setHasToken(false);
      setWorkspaces([]);
      setSelectedId(null);
      setView("main");
    });
  }

  function selectWorkspace(workspace: WorkspaceInfo) {
    const isDeselect = selectedId === workspace.id;
    const next = isDeselect ? null : workspace;
    setSelectedId(next?.id ?? null);
    chrome.runtime.sendMessage({
      type: "select-workspace",
      workspace: next,
    });
  }

  function clearElement() {
    setSelectedElement(null);
    chrome.storage.local.remove("lastSelectedElement");
  }

  async function captureScreenshot() {
    setCapturingScreenshot(true);
    chrome.runtime.sendMessage({ type: "capture-screenshot" }, (response) => {
      setCapturingScreenshot(false);
      if (response?.ok && response.dataUrl) {
        setScreenshotDataUrl(response.dataUrl);
      }
    });
  }

  function removeScreenshot() {
    setScreenshotDataUrl(null);
  }

  function formatQuickPrompt(): string {
    const parts: string[] = [];
    if (pageUrl) {
      parts.push(`[Page URL: ${pageUrl}]`);
    }
    if (screenshotDataUrl) {
      parts.push(`[Screenshot: ${screenshotDataUrl}]`);
    }
    if (parts.length > 0) {
      parts.push("");
    }
    parts.push(promptText);
    return parts.join("\n");
  }

  async function sendQuickPrompt() {
    if (!selectedId || !promptText.trim()) return;

    setSending(true);
    setSendResult(null);

    const formatted = formatQuickPrompt();

    chrome.runtime.sendMessage(
      {
        type: "send-prompt",
        workspaceId: selectedId,
        prompt: formatted,
      },
      (response) => {
        setSending(false);
        if (response?.ok) {
          setSendResult({ ok: true });
          setPromptText("");
          setScreenshotDataUrl(null);
        } else {
          setSendResult({
            ok: false,
            error: response?.error ?? "Failed to send prompt",
          });
        }
      },
    );
  }

  function formatPrompt(): string {
    const parts: string[] = [];
    if (selectedElement) {
      const textPart = selectedElement.text
        ? `, text content: "${selectedElement.text}"`
        : "";
      parts.push(
        `[Selected element: <${selectedElement.tag}> matching selector "${selectedElement.selector}"${textPart}]`,
      );
      parts.push("");
    }
    parts.push(promptText);
    return parts.join("\n");
  }

  async function sendPrompt() {
    if (!selectedId || !promptText.trim()) return;

    setSending(true);
    setSendResult(null);

    const formatted = formatPrompt();

    chrome.runtime.sendMessage(
      {
        type: "send-prompt",
        workspaceId: selectedId,
        prompt: formatted,
      },
      (response) => {
        setSending(false);
        if (response?.ok) {
          setSendResult({ ok: true });
          setPromptText("");
          setSelectedElement(null);
        } else {
          setSendResult({
            ok: false,
            error: response?.error ?? "Failed to send prompt",
          });
        }
      },
    );
  }

  // --- SETTINGS VIEW ---
  if (view === "settings") {
    return (
      <div className="p-4">
        <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => setView("main")}
            className="text-muted-foreground hover:text-foreground text-sm"
          >
            &larr;
          </button>
          <div className="text-base font-semibold">Settings</div>
        </div>

        <div className="text-xs text-muted-foreground mb-3">Account</div>

        {hasToken ? (
          <div>
            <div className="flex items-center gap-1.5 text-sm text-success mb-3">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-success" />
              Signed in
            </div>
            <button
              onClick={logout}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary text-destructive hover:opacity-90"
            >
              Sign out
            </button>
          </div>
        ) : loginState?.status === "polling" && loginState.code ? (
          <div>
            <p className="text-sm text-muted-foreground mb-2">
              Enter this code on the login page:
            </p>
            <div className="px-3 py-2.5 rounded-md bg-card border border-border text-center mb-3">
              <div className="text-lg font-mono font-bold text-foreground tracking-wider">
                {loginState.code}
              </div>
            </div>
            {loginState.authUrl && (
              <a
                href={loginState.authUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full px-3 py-2 text-sm text-center rounded-md bg-primary text-primary-foreground hover:opacity-90 mb-2"
              >
                Open login page
              </a>
            )}
            <p className="text-xs text-muted-foreground mb-3">
              Waiting for authorization...
            </p>
            <button
              onClick={cancelLogin}
              className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary text-foreground hover:opacity-90"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div>
            <button
              onClick={startLogin}
              disabled={loggingIn}
              className="w-full px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {loggingIn ? "Signing in..." : "Sign in to Polyscope"}
            </button>
            {loginError && (
              <div className="mt-2 px-2.5 py-1.5 rounded-md text-xs bg-destructive/10 text-destructive">
                {loginError}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --- PROMPT COMPOSER VIEW ---
  if (view === "prompt") {
    const selectedWorkspace = workspaces.find((ws) => ws.id === selectedId);

    return (
      <div className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => {
              setView("main");
              setSendResult(null);
            }}
            className="text-muted-foreground hover:text-foreground text-sm"
          >
            &larr;
          </button>
          <div className="text-base font-semibold">Send Prompt</div>
        </div>

        {/* Target workspace */}
        {selectedWorkspace && (
          <div className="text-xs text-muted-foreground mb-3 flex items-center gap-1.5">
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="currentColor"
              className="shrink-0"
            >
              <path d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z" />
            </svg>
            <span className="font-mono truncate">
              {selectedWorkspace.repositoryName} / {selectedWorkspace.branch}
            </span>
          </div>
        )}

        {/* Selected element context */}
        {selectedElement ? (
          <div className="mb-3 px-2.5 py-2 rounded-md bg-card border border-border">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-muted-foreground mb-1">
                  Selected element
                </div>
                <div className="text-xs font-mono text-foreground truncate">
                  &lt;{selectedElement.tag}&gt;
                </div>
                <div className="text-[11px] text-muted-foreground font-mono truncate mt-0.5">
                  {selectedElement.selector}
                </div>
                {selectedElement.text && (
                  <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    "{selectedElement.text}"
                  </div>
                )}
              </div>
              <button
                onClick={clearElement}
                className="shrink-0 text-muted-foreground hover:text-foreground p-0.5"
                title="Clear element"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <button
            onClick={activatePicker}
            className="w-full mb-3 flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:border-muted-foreground/60 hover:text-foreground transition-colors"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M2 2L7 14L9 9L14 7L2 2Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <path
                d="M9 9L13 13"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            Pick an element (optional)
          </button>
        )}

        {/* Prompt textarea */}
        <textarea
          ref={textareaRef}
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="Describe the change you want..."
          rows={4}
          className="w-full px-2.5 py-2 text-sm rounded-md bg-input text-foreground border border-border placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-y min-h-[80px]"
        />

        {/* Send button */}
        <button
          onClick={sendPrompt}
          disabled={sending || !promptText.trim()}
          className="w-full mt-2 flex items-center justify-center gap-1.5 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 transition-opacity"
        >
          {sending ? "Sending..." : "Send to Workspace"}
        </button>

        {/* Feedback */}
        {sendResult && (
          <div
            className={`mt-2 px-2.5 py-1.5 rounded-md text-xs ${
              sendResult.ok
                ? "bg-success/10 text-success"
                : "bg-destructive/10 text-destructive"
            }`}
          >
            {sendResult.ok
              ? "Prompt sent successfully!"
              : sendResult.error ?? "Failed to send prompt"}
          </div>
        )}
      </div>
    );
  }

  // --- QUICK PROMPT VIEW ---
  if (view === "quick-prompt") {
    const selectedWorkspace = workspaces.find((ws) => ws.id === selectedId);

    return (
      <div className="p-4">
        <div className="flex items-center gap-2 mb-3">
          <button
            onClick={() => {
              setView("main");
              setSendResult(null);
              setScreenshotDataUrl(null);
            }}
            className="text-muted-foreground hover:text-foreground text-sm"
          >
            &larr;
          </button>
          <div className="text-base font-semibold">Quick Prompt</div>
        </div>

        {/* Target workspace */}
        {selectedWorkspace && (
          <div className="text-xs text-muted-foreground mb-3 flex items-center gap-1.5">
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="currentColor"
              className="shrink-0"
            >
              <path d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z" />
            </svg>
            <span className="font-mono truncate">
              {selectedWorkspace.repositoryName} / {selectedWorkspace.branch}
            </span>
          </div>
        )}

        {/* Page URL context */}
        {pageUrl && (
          <div className="mb-3 px-2.5 py-2 rounded-md bg-card border border-border">
            <div className="text-[11px] text-muted-foreground mb-1">
              Page URL (included automatically)
            </div>
            <div className="text-xs font-mono text-foreground truncate">
              {pageUrl}
            </div>
          </div>
        )}

        {/* Screenshot attachment */}
        {screenshotDataUrl ? (
          <div className="mb-3 px-2.5 py-2 rounded-md bg-card border border-border">
            <div className="flex items-center justify-between mb-1.5">
              <div className="text-[11px] text-muted-foreground">
                Screenshot attached
              </div>
              <button
                onClick={removeScreenshot}
                className="shrink-0 text-muted-foreground hover:text-foreground p-0.5"
                title="Remove screenshot"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M3.72 3.72a.75.75 0 0 1 1.06 0L8 6.94l3.22-3.22a.75.75 0 1 1 1.06 1.06L9.06 8l3.22 3.22a.75.75 0 1 1-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 0 1-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 0 1 0-1.06Z" />
                </svg>
              </button>
            </div>
            <img
              src={screenshotDataUrl}
              alt="Page screenshot"
              className="w-full rounded border border-border"
            />
          </div>
        ) : (
          <button
            onClick={captureScreenshot}
            disabled={capturingScreenshot}
            className="w-full mb-3 flex items-center justify-center gap-1.5 px-3 py-2 text-xs rounded-md border border-dashed border-border text-muted-foreground hover:border-muted-foreground/60 hover:text-foreground transition-colors disabled:opacity-40"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="currentColor"
            >
              <path d="M10.5 1.5H5.5L4 3.5H1.5C.948 3.5.5 3.948.5 4.5V12.5C.5 13.052.948 13.5 1.5 13.5H14.5C15.052 13.5 15.5 13.052 15.5 12.5V4.5C15.5 3.948 15.052 3.5 14.5 3.5H12L10.5 1.5ZM8 11.5C6.067 11.5 4.5 9.933 4.5 8C4.5 6.067 6.067 4.5 8 4.5C9.933 4.5 11.5 6.067 11.5 8C11.5 9.933 9.933 11.5 8 11.5ZM8 10C9.105 10 10 9.105 10 8C10 6.895 9.105 6 8 6C6.895 6 6 6.895 6 8C6 9.105 6.895 10 8 10Z" />
            </svg>
            {capturingScreenshot ? "Capturing..." : "Attach screenshot (optional)"}
          </button>
        )}

        {/* Prompt textarea */}
        <textarea
          ref={textareaRef}
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="Ask a question or describe a change..."
          rows={4}
          className="w-full px-2.5 py-2 text-sm rounded-md bg-input text-foreground border border-border placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-y min-h-[80px]"
        />

        {/* Send button */}
        <button
          onClick={sendQuickPrompt}
          disabled={sending || !promptText.trim()}
          className="w-full mt-2 flex items-center justify-center gap-1.5 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 transition-opacity"
        >
          {sending ? "Sending..." : "Send to Workspace"}
        </button>

        {/* Feedback */}
        {sendResult && (
          <div
            className={`mt-2 px-2.5 py-1.5 rounded-md text-xs ${
              sendResult.ok
                ? "bg-success/10 text-success"
                : "bg-destructive/10 text-destructive"
            }`}
          >
            {sendResult.ok
              ? "Prompt sent successfully!"
              : sendResult.error ?? "Failed to send prompt"}
          </div>
        )}
      </div>
    );
  }

  // --- MAIN VIEW ---
  return (
    <div className="p-4">
      {/* Header */}
      <div className="flex items-center gap-2 mb-4">
        <div className="text-base font-semibold">Polyscope</div>
        <div className="ml-auto flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 text-xs ${
              hasToken ? "text-success" : "text-muted-foreground"
            }`}
          >
            <span
              className={`inline-block w-1.5 h-1.5 rounded-full ${
                hasToken ? "bg-success" : "bg-muted-foreground"
              }`}
            />
            {hasToken ? "Connected" : "Not connected"}
          </div>
          <button
            onClick={() => setView("settings")}
            className="text-muted-foreground hover:text-foreground"
            title="Settings"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M6.5 1.75a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 .75.75v.3a.75.75 0 0 0 .45.69c.162.068.318.148.468.24a.75.75 0 0 0 .82-.04l.22-.165a.75.75 0 0 1 1.06.06l1.06 1.06a.75.75 0 0 1 .06 1.06l-.165.22a.75.75 0 0 0-.04.82c.092.15.172.306.24.468a.75.75 0 0 0 .69.45h.3a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-.75.75h-.3a.75.75 0 0 0-.69.45 4.5 4.5 0 0 1-.24.468.75.75 0 0 0 .04.82l.165.22a.75.75 0 0 1-.06 1.06l-1.06 1.06a.75.75 0 0 1-1.06.06l-.22-.165a.75.75 0 0 0-.82-.04 4.5 4.5 0 0 1-.468.24.75.75 0 0 0-.45.69v.3a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1-.75-.75v-.3a.75.75 0 0 0-.45-.69 4.5 4.5 0 0 1-.468-.24.75.75 0 0 0-.82.04l-.22.165a.75.75 0 0 1-1.06-.06l-1.06-1.06a.75.75 0 0 1-.06-1.06l.165-.22a.75.75 0 0 0 .04-.82 4.5 4.5 0 0 1-.24-.468.75.75 0 0 0-.69-.45h-.3A.75.75 0 0 1 1 8.75v-1.5a.75.75 0 0 1 .75-.75h.3a.75.75 0 0 0 .69-.45c.068-.162.148-.318.24-.468a.75.75 0 0 0-.04-.82l-.165-.22a.75.75 0 0 1 .06-1.06l1.06-1.06a.75.75 0 0 1 1.06-.06l.22.165a.75.75 0 0 0 .82.04c.15-.092.306-.172.468-.24a.75.75 0 0 0 .45-.69v-.3ZM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 mb-3 px-2.5 py-2 rounded-lg border border-border bg-card">
        <div>
          <div className="text-xs font-medium text-foreground">In-page tools</div>
          <div className="text-[10px] text-muted-foreground mt-0.5">
            Toolbar icon toggles · Right-click icon → Open panel
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            chrome.storage.local.get(POLYSCOPE_PAGE_UI_ENABLED_KEY, (r) => {
              const next = r[POLYSCOPE_PAGE_UI_ENABLED_KEY] !== true;
              chrome.storage.local.set({ [POLYSCOPE_PAGE_UI_ENABLED_KEY]: next });
              setPageUiOn(next);
            });
          }}
          className={`shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
            pageUiOn
              ? "bg-primary text-primary-foreground"
              : "bg-secondary text-muted-foreground"
          }`}
        >
          {pageUiOn ? "On" : "Off"}
        </button>
      </div>

      {pageUrl?.startsWith("http") && pageUiOn && (
        <div className="text-[11px] text-muted-foreground mb-3 leading-snug">
          Tip: sign in, pick a repo, and create a workspace from the Polyscope
          button on this page (bottom-right).
        </div>
      )}
      {pageUrl?.startsWith("http") && !pageUiOn && (
        <div className="text-[11px] text-muted-foreground mb-3 leading-snug">
          In-page Polyscope UI is hidden. Turn &quot;In-page tools&quot; on here or
          click the extension icon in the toolbar.
        </div>
      )}

      {/* No token state */}
      {!hasToken ? (
        <div className="text-sm text-muted-foreground">
          {loginState?.status === "polling" && loginState.code ? (
            <div>
              <p className="mb-2">
                Enter this code on the Polyscope login page:
              </p>
              <button
                onClick={() => {
                  if (loginState.code) {
                    navigator.clipboard.writeText(loginState.code);
                    setCodeCopied(true);
                    setTimeout(() => setCodeCopied(false), 2000);
                  }
                }}
                className="w-full px-3 py-2.5 rounded-md bg-card border border-border text-center mb-3 cursor-pointer hover:border-muted-foreground/60 transition-colors"
                title="Click to copy"
              >
                <div className="text-lg font-mono font-bold text-foreground tracking-wider">
                  {loginState.code}
                </div>
                <div className="text-[10px] text-muted-foreground mt-1">
                  {codeCopied ? "Copied!" : "Click to copy"}
                </div>
              </button>
              {loginState.authUrl && (
                <a
                  href={loginState.authUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block w-full px-3 py-2 text-sm text-center rounded-md bg-primary text-primary-foreground hover:opacity-90 mb-2"
                >
                  Open login page
                </a>
              )}
              <p className="text-xs text-muted-foreground mb-3">
                Waiting for authorization...
              </p>
              <button
                onClick={cancelLogin}
                className="w-full px-3 py-1.5 text-sm rounded-md bg-secondary text-foreground hover:opacity-90"
              >
                Cancel
              </button>
            </div>
          ) : loginState?.status === "expired" ? (
            <div>
              <p className="mb-2">Login code expired.</p>
              <button
                onClick={() => {
                  setLoginState(null);
                  chrome.storage.local.remove("loginState");
                  startLogin();
                }}
                className="w-full px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90"
              >
                Try again
              </button>
            </div>
          ) : (
            <div>
              <p>Sign in to get started.</p>
              <button
                onClick={startLogin}
                disabled={loggingIn}
                className="mt-2 w-full px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40"
              >
                {loggingIn ? "Signing in..." : "Sign in to Polyscope"}
              </button>
              {loginError && (
                <div className="mt-2 px-2.5 py-1.5 rounded-md text-xs bg-destructive/10 text-destructive">
                  {loginError}
                </div>
              )}
            </div>
          )}
        </div>
      ) : workspaces.length > 0 ? (
        /* Workspace list */
        <div>
          <div className="text-xs text-muted-foreground mb-2">
            {workspaces.length === 1
              ? "1 matching workspace"
              : `${workspaces.length} matching workspaces`}
          </div>
          <div className="space-y-1.5">
            {workspaces.map((ws) => {
              const isSelected = selectedId === ws.id;
              return (
                <button
                  key={ws.id}
                  onClick={() => selectWorkspace(ws)}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    isSelected
                      ? "border-primary bg-primary/10"
                      : "border-border bg-card hover:border-muted-foreground/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {/* Repo icon */}
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 16 16"
                          fill="currentColor"
                          className="shrink-0 text-muted-foreground"
                        >
                          <path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.25.25 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z" />
                        </svg>
                        <span className="text-sm font-medium text-foreground truncate">
                          {ws.repositoryName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        {/* Branch icon */}
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 16 16"
                          fill="currentColor"
                          className="shrink-0 text-muted-foreground"
                        >
                          <path d="M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z" />
                        </svg>
                        <span className="text-xs text-muted-foreground font-mono truncate">
                          {ws.branch}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 flex flex-col items-end gap-1">
                      <AgentStatusBadge status={ws.agentStatus} />
                      {isSelected && (
                        <span className="text-[10px] text-primary font-medium">
                          Active
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Action buttons when workspace is selected */}
          {selectedId && (
            <div className="mt-3 space-y-2">
              {/* Quick Prompt — primary action */}
              <button
                onClick={() => {
                  setSendResult(null);
                  setScreenshotDataUrl(null);
                  setView("quick-prompt");
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M1.5 2.5C1.5 1.948 1.948 1.5 2.5 1.5H13.5C14.052 1.5 14.5 1.948 14.5 2.5V10.5C14.5 11.052 14.052 11.5 13.5 11.5H4L1.5 14V2.5Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
                Quick Prompt
              </button>

              {/* Divider */}
              <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                <div className="flex-1 border-t border-border" />
                or target an element
                <div className="flex-1 border-t border-border" />
              </div>

              {pageUrl?.startsWith("http") && (
                <p className="text-[10px] text-muted-foreground text-center leading-snug px-1">
                  For multiple spots, use{" "}
                  <span className="text-foreground/80">Page annotations</span>{" "}
                  on the page (chat icon, bottom-right). Pins on the same site
                  batch into one prompt when you send.
                </p>
              )}

              {/* Pick Element — secondary action */}
              <button
                onClick={activatePicker}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-sm rounded-md bg-secondary text-foreground hover:opacity-90 transition-opacity"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M2 2L7 14L9 9L14 7L2 2Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M9 9L13 13"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
                Pick Element
              </button>
            </div>
          )}
        </div>
      ) : (
        /* No workspaces matched */
        <div className="text-sm text-muted-foreground">
          <p>No workspaces match this tab.</p>
          <p className="mt-1.5 text-xs">
            {pageUrl?.startsWith("http") ? (
              <>
                Open{" "}
                <span className="text-foreground/80">Page annotations</span>{" "}
                on the page (chat icon, bottom-right), choose a repository in
                that panel, add pins on any page on the site, then send once —
                that creates a workspace for this tab&apos;s URL. Or configure a
                preview URL in{" "}
                <span className="font-mono text-foreground/70">polyscope.json</span>{" "}
                to match an existing workspace.
              </>
            ) : (
              <>
                Make sure this page is a preview URL configured in a workspace's{" "}
                <span className="font-mono text-foreground/70">polyscope.json</span>.
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}
