/** In-page Polyscope UI (FABs, markers) — toggled via toolbar icon click. */

export const POLYSCOPE_PAGE_UI_ENABLED_KEY = "polyscopeExtensionUiEnabled" as const;

export async function readIsPageUiEnabled(): Promise<boolean> {
  const { [POLYSCOPE_PAGE_UI_ENABLED_KEY]: v } = await chrome.storage.local.get(
    POLYSCOPE_PAGE_UI_ENABLED_KEY,
  );
  return v === true;
}
