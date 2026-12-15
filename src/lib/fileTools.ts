import { Channel, invoke } from "@tauri-apps/api/core";

/**
 * Typed wrappers for the Rust File Tools commands (src-tauri/src/file_tools.rs).
 * Desktop-only: callers must guard with isDesktopApp() (see DesktopOnly).
 */

export interface ScanProgress {
  phase: string;
  current: string;
  files: number;
}

export interface InstalledApp {
  id: string;
  hive: string;
  subkey: string;
  name: string;
  publisher: string;
  version: string;
  install_location: string;
  uninstall: string;
  quiet_uninstall: string;
  estimated_size: number | null;
}

export interface FileEntryDto {
  path: string;
  size: number;
  modified: number;
}

export interface DuplicateGroup {
  hash: string;
  size: number;
  files: FileEntryDto[];
}

export interface DuplicatesResult {
  groups: DuplicateGroup[];
  total_wasted: number;
  scanned_files: number;
  errors: string[];
}

export interface OrphanFolder {
  path: string;
  name: string;
  size: number;
  modified: number;
  confidence: string;
  reason: string;
}

export interface OrphansResult {
  folders: OrphanFolder[];
  matched_installed: number;
  excluded_common: number;
}

export interface ProjectJunk {
  path: string;
  project: string;
  kind: string;
  size: number;
  files: number;
  modified: number;
}

export interface ProjectJunkResult {
  entries: ProjectJunk[];
  total_size: number;
}

export interface RegistryMatch {
  hive: string;
  path: string;
  name: string;
  value_count: number;
}

export interface DirEntryDto {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified: number;
}

export interface RenameItem {
  from_name: string;
  to_name: string;
}

export interface RenameResult {
  applied: string[];
  error: string | null;
  rolled_back: boolean;
}

function progressChannel(onProgress?: (p: ScanProgress) => void): Channel<ScanProgress> {
  const ch = new Channel<ScanProgress>();
  if (onProgress) ch.onmessage = onProgress;
  return ch;
}

export function listInstalledApps(): Promise<InstalledApp[]> {
  return invoke<InstalledApp[]>("list_installed_apps");
}

export function runUninstaller(id: string, quiet: boolean): Promise<{ pid: number; command: string }> {
  return invoke("run_uninstaller", { id, quiet });
}

export function scanDuplicates(
  roots: string[],
  minSize: number,
  onProgress?: (p: ScanProgress) => void,
): Promise<DuplicatesResult> {
  return invoke("scan_duplicates", { roots, minSize, onProgress: progressChannel(onProgress) });
}

export function scanOrphans(onProgress?: (p: ScanProgress) => void): Promise<OrphansResult> {
  return invoke("scan_orphans", { onProgress: progressChannel(onProgress) });
}

export function scanProjectJunk(root: string, onProgress?: (p: ScanProgress) => void): Promise<ProjectJunkResult> {
  return invoke("scan_project_junk", { root, onProgress: progressChannel(onProgress) });
}

export function cancelScan(): Promise<void> {
  return invoke("cancel_scan");
}

export function scanRegistryLeftovers(appName: string, publisher: string): Promise<RegistryMatch[]> {
  return invoke("scan_registry_leftovers", { appName, publisher });
}

export function exportRegistryKey(hive: string, path: string, dest: string): Promise<void> {
  return invoke("export_registry_key", { hive, path, dest });
}

export function deleteRegistryKey(hive: string, path: string): Promise<void> {
  return invoke("delete_registry_key", { hive, path });
}

export function deleteToRecycleBin(paths: string[]): Promise<void> {
  return invoke("delete_to_recycle_bin", { paths });
}

export function createRestorePoint(): Promise<{ success: boolean; message: string }> {
  return invoke("create_restore_point");
}

export function listDirEntries(folder: string): Promise<DirEntryDto[]> {
  return invoke("list_dir_entries", { folder });
}

export function executeRename(folder: string, plan: RenameItem[]): Promise<RenameResult> {
  return invoke("execute_rename", { folder, plan });
}

/** Native folder picker (desktop only). Returns [] when cancelled. */
export async function pickFolders(multiple: boolean): Promise<string[]> {
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({ directory: true, multiple });
  if (!picked) return [];
  return Array.isArray(picked) ? picked.map(String) : [String(picked)];
}

export function formatModified(secs: number): string {
  if (!secs) return "unknown date";
  return new Date(secs * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
