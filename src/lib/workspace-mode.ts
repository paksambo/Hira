import type { UserMode } from "@/db/schema";

export const WORKSPACE_MODE_STORAGE_KEY = "hira_workspace_mode";

export function readStoredWorkspaceMode(): UserMode | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(WORKSPACE_MODE_STORAGE_KEY);
    return raw === "TALENT" || raw === "COMPANY" ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredWorkspaceMode(mode: UserMode): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(WORKSPACE_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}
