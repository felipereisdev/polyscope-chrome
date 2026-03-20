/**
 * Gates in-page Polyscope UI (FABs, markers) behind storage flag
 * {@link POLYSCOPE_PAGE_UI_ENABLED_KEY} — toggled by clicking the extension icon.
 */

import {
  initAnnotationsFromStorage,
  teardownAnnotationPickModeAndNotePopups,
  teardownAnnotationUi,
} from "./annotations";
import { mountAnnotationToolbar } from "./annotation-toolbar";
import { deactivatePicker } from "./element-picker";
import { mountPageOverlay } from "./overlay";
import {
  POLYSCOPE_PAGE_UI_ENABLED_KEY,
  readIsPageUiEnabled,
} from "./ui-state";

const OVERLAY_HOST_ID = "polyscope-page-panel-host";
const TOOLBAR_HOST_ID = "polyscope-annotation-toolbar-host";

export async function applyPageUiPreference(): Promise<void> {
  if (!window.location.protocol.startsWith("http")) return;

  const enabled = await readIsPageUiEnabled();
  if (!enabled) {
    teardownAnnotationPickModeAndNotePopups();
    deactivatePicker();
    document.getElementById(OVERLAY_HOST_ID)?.style.setProperty("display", "none");
    document.getElementById(TOOLBAR_HOST_ID)?.style.setProperty("display", "none");
    teardownAnnotationUi();
    return;
  }

  initAnnotationsFromStorage();
  mountPageOverlay();
  mountAnnotationToolbar();
}
