//! File Tools backend (Sprint 9): installed-apps registry reading + uninstall
//! execution, duplicate hashing, orphan/project-junk scanning, registry
//! leftovers, Recycle Bin deletion, and batch rename.
//!
//! Safety model: the frontend only ever passes registry key IDs and file
//! paths — never commands. `run_uninstaller` re-reads the uninstall string
//! from the registry backend-side and spawns it directly (no shell).
//! Deletion always goes to the Recycle Bin (SHFileOperation FOF_ALLOWUNDO)
//! and the backend hard-denies system locations regardless of UI requests.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

static SCAN_CANCELLED: AtomicBool = AtomicBool::new(false);

/* --------------------------------- DTO types -------------------------------- */

#[derive(Debug, Serialize, Clone)]
pub struct ScanProgress {
    pub phase: String,
    pub current: String,
    pub files: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct InstalledApp {
    pub id: String, // "<hive>|<uninstall subkey name>"
    pub hive: String,
    pub subkey: String,
    pub name: String,
    pub publisher: String,
    pub version: String,
    pub install_location: String,
    pub uninstall: String,
    pub quiet_uninstall: String,
    pub estimated_size: Option<u64>,
}

#[derive(Debug, Serialize, Clone)]
pub struct UninstallStarted {
    pub pid: u32,
    pub command: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct FileEntryDto {
    pub path: String,
    pub size: u64,
    pub modified: i64, // unix seconds, 0 = unknown
}

#[derive(Debug, Serialize, Clone)]
pub struct DuplicateGroup {
    pub hash: String,
    pub size: u64,
    pub files: Vec<FileEntryDto>,
}

#[derive(Debug, Serialize, Clone)]
pub struct DuplicatesResult {
    pub groups: Vec<DuplicateGroup>,
    pub total_wasted: u64,
    pub scanned_files: u64,
    pub errors: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct OrphanFolder {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub modified: i64,
    pub confidence: String, // "high" | "medium"
    pub reason: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct OrphansResult {
    pub folders: Vec<OrphanFolder>,
    pub matched_installed: u64,
    pub excluded_common: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct ProjectJunk {
    pub path: String,
    pub project: String,
    pub kind: String,
    pub size: u64,
    pub files: u64,
    pub modified: i64,
}

#[derive(Debug, Serialize, Clone)]
pub struct ProjectJunkResult {
    pub entries: Vec<ProjectJunk>,
    pub total_size: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistryMatch {
    pub hive: String, // "HKCU" | "HKLM"
    pub path: String, // relative to Software\ e.g. "Vendor\\App"
    pub name: String,
    pub value_count: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct RestorePointResult {
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct DirEntryDto {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: i64,
}

#[derive(Debug, Deserialize, Clone)]
pub struct RenameItem {
    pub from_name: String,
    pub to_name: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct RenameResult {
    pub applied: Vec<String>,
    pub error: Option<String>,
    pub rolled_back: bool,
}

/* ---------------------------------- helpers --------------------------------- */

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn modified_secs(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Lowercase alphanumeric-only normalization for name matching.
pub fn normalize_name(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn is_denied_root(path: &Path) -> bool {
    // Lexical check on the absolute path (no canonicalization cost per file).
    let text = path.to_string_lossy().replace('/', "\\").to_uppercase();
    const DENIED: [&str; 6] = [
        "C:\\WINDOWS",
        "C:\\PROGRAM FILES",
        "C:\\PROGRAM FILES (X86)",
        "C:\\SYSTEM VOLUME INFORMATION",
        "C:\\RECYCLER",
        "C:\\$RECYCLE.BIN",
    ];
    DENIED.iter().any(|d| text == *d || text.starts_with(&format!("{d}\\")))
}

fn is_denied_delete(path: &Path) -> bool {
    if is_denied_root(path) {
        return true;
    }
    // Never delete drive roots, profile roots, or very shallow paths like
    // C:\Users\j or C:\ProgramData (component count <= 2).
    let depth = path.components().count();
    if depth <= 2 {
        return true;
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        if path == Path::new(&home) {
            return true;
        }
    }
    false
}

fn send_progress(channel: Option<&Channel<ScanProgress>>, phase: &str, current: &str, files: u64) {
    if let Some(ch) = channel {
        let _ = ch.send(ScanProgress {
            phase: phase.to_string(),
            current: current.to_string(),
            files,
        });
    }
}

struct WalkedFile {
    path: PathBuf,
    size: u64,
    modified: i64,
}

/// Recursively collect files under `root` (symlinks skipped, denied dirs pruned).
/// Returns Err("cancelled") if the cancel flag trips.
fn collect_files(
    root: &Path,
    channel: Option<&Channel<ScanProgress>>,
    phase: &str,
    counter: &mut u64,
) -> Result<Vec<WalkedFile>, String> {
    let mut out = Vec::new();
    let mut stack: Vec<PathBuf> = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if SCAN_CANCELLED.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let ft = match entry.file_type() {
                Ok(f) => f,
                Err(_) => continue,
            };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                if !is_denied_root(&path) {
                    stack.push(path);
                }
            } else if ft.is_file() {
                if let Ok(meta) = entry.metadata() {
                    *counter += 1;
                    if *counter % 200 == 0 {
                        send_progress(channel, phase, &path.to_string_lossy(), *counter);
                    }
                    out.push(WalkedFile {
                        path,
                        size: meta.len(),
                        modified: modified_secs(&meta),
                    });
                }
            }
        }
    }
    Ok(out)
}

fn sha256_file(path: &Path, limit: Option<u64>) -> std::io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut remaining = limit.unwrap_or(u64::MAX);
    let mut buf = [0u8; 65536];
    loop {
        if remaining == 0 {
            break;
        }
        let to_read = (remaining.min(buf.len() as u64)) as usize;
        let n = file.read(&mut buf[..to_read])?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        remaining -= n as u64;
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect())
}

/* ------------------------------- installed apps ------------------------------ */

fn reg_string(key: &RegKey, name: &str) -> String {
    key.get_value::<String, _>(name).unwrap_or_default()
}

fn reg_u32(key: &RegKey, name: &str) -> Option<u32> {
    match key.get_value::<u32, _>(name) {
        Ok(v) => Some(v),
        Err(_) => key.get_value::<u64, _>(name).ok().map(|v| v as u32),
    }
}

fn hive_defs() -> Vec<(&'static str, RegKey, &'static str)> {
    vec![
        (
            "HKLM",
            RegKey::predef(HKEY_LOCAL_MACHINE),
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            "HKLM32",
            RegKey::predef(HKEY_LOCAL_MACHINE),
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            "HKCU",
            RegKey::predef(HKEY_CURRENT_USER),
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
    ]
}

pub fn read_installed_apps() -> Vec<InstalledApp> {
    let mut apps = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for (hive, root, base_path) in hive_defs() {
        let Ok(base) = root.open_subkey(base_path) else {
            continue;
        };
        for sub_name in base.enum_keys().flatten() {
            let Ok(key) = base.open_subkey(&sub_name) else {
                continue;
            };
            if reg_u32(&key, "SystemComponent") == Some(1) {
                continue;
            }
            let name = reg_string(&key, "DisplayName");
            if name.trim().is_empty() {
                continue;
            }
            let uninstall = reg_string(&key, "UninstallString");
            if uninstall.trim().is_empty() {
                continue;
            }
            let publisher = reg_string(&key, "Publisher");
            let dedupe_key = format!(
                "{}|{}|{}",
                normalize_name(&name),
                normalize_name(&publisher),
                normalize_name(&uninstall)
            );
            if !seen.insert(dedupe_key) {
                continue;
            }
            let estimated_size = reg_u32(&key, "EstimatedSize").map(|kb| (kb as u64) * 1024);
            apps.push(InstalledApp {
                id: format!("{hive}|{sub_name}"),
                hive: hive.to_string(),
                subkey: sub_name,
                name,
                publisher,
                version: reg_string(&key, "DisplayVersion"),
                install_location: reg_string(&key, "InstallLocation"),
                uninstall,
                quiet_uninstall: reg_string(&key, "QuietUninstallString"),
                estimated_size,
            });
        }
    }
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

/// Tokenize a Windows command line respecting double quotes (simplified
/// CommandLineToArgvW rules sufficient for uninstall strings).
pub fn parse_command_line(cmd: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut in_quotes = false;
    let mut has_token = false;
    let mut chars = cmd.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
                has_token = true;
            }
            '\\' if in_quotes && matches!(chars.peek(), Some('"') | Some('\\')) => {
                if let Some(next) = chars.next() {
                    current.push(next);
                }
                has_token = true;
            }
            c if c.is_whitespace() && !in_quotes => {
                if has_token {
                    out.push(current.clone());
                    current.clear();
                    has_token = false;
                }
            }
            _ => {
                current.push(c);
                has_token = true;
            }
        }
    }
    if has_token {
        out.push(current);
    }
    out
}

fn hive_root(label: &str) -> Result<(RegKey, &'static str), String> {
    for (name, root, base) in hive_defs() {
        if name == label {
            // Leak-free mapping: return the base path string for this hive.
            let base_static: &'static str = match base {
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" => {
                    r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"
                }
                _ => r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            };
            return Ok((root, base_static));
        }
    }
    Err(format!("unknown hive {label}"))
}

#[tauri::command]
pub async fn list_installed_apps() -> Result<Vec<InstalledApp>, String> {
    tauri::async_runtime::spawn_blocking(read_installed_apps)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_uninstaller(id: String, quiet: bool) -> Result<UninstallStarted, String> {
    tauri::async_runtime::spawn_blocking(move || run_uninstaller_blocking(&id, quiet))
        .await
        .map_err(|e| e.to_string())?
}

fn run_uninstaller_blocking(id: &str, quiet: bool) -> Result<UninstallStarted, String> {
    let (hive_label, subkey) = id
        .split_once('|')
        .ok_or_else(|| "invalid app id".to_string())?;
    let (root, base_path) = hive_root(hive_label)?;
    let full_path = format!("{base_path}\\{subkey}");
    let key = root
        .open_subkey(&full_path)
        .map_err(|e| format!("could not re-read uninstall entry ({e})"))?;
    let uninstall = reg_string(&key, "UninstallString");
    let quiet_str = reg_string(&key, "QuietUninstallString");
    let chosen = if quiet && !quiet_str.trim().is_empty() {
        quiet_str.clone()
    } else if quiet {
        return Err("this app has no quiet uninstall string".to_string());
    } else {
        uninstall.clone()
    };
    let tokens = parse_command_line(&chosen);
    if tokens.is_empty() {
        return Err("empty uninstall command".to_string());
    }
    let exe_token = &tokens[0];
    let exe_path: PathBuf = if exe_token.contains('\\') || exe_token.contains('/') {
        PathBuf::from(exe_token)
    } else if exe_token.eq_ignore_ascii_case("msiexec") || exe_token.eq_ignore_ascii_case("msiexec.exe") {
        let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        Path::new(&system_root).join("system32\\msiexec.exe")
    } else {
        return Err(format!("refusing to run bare command '{exe_token}' (no shell, no PATH lookup)"));
    };
    if !exe_path.is_file() {
        return Err(format!("uninstall executable not found: {}", exe_path.display()));
    }
    let child = Command::new(&exe_path)
        .args(&tokens[1..])
        .spawn()
        .map_err(|e| format!("failed to launch uninstaller: {e}"))?;
    Ok(UninstallStarted {
        pid: child.id(),
        command: chosen,
    })
}

/* --------------------------------- duplicates -------------------------------- */

fn group_by_size(files: &[WalkedFile], min_size: u64) -> HashMap<u64, Vec<PathBuf>> {
    let mut map: HashMap<u64, Vec<PathBuf>> = HashMap::new();
    for f in files {
        if f.size >= min_size && f.size > 0 {
            map.entry(f.size).or_default().push(f.path.clone());
        }
    }
    map.retain(|_, v| v.len() > 1);
    map
}

#[tauri::command]
pub async fn cancel_scan() -> Result<(), String> {
    SCAN_CANCELLED.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn scan_duplicates(
    roots: Vec<String>,
    min_size: u64,
    on_progress: Channel<ScanProgress>,
) -> Result<DuplicatesResult, String> {
    SCAN_CANCELLED.store(false, Ordering::Relaxed);
    let channel = on_progress;
    tauri::async_runtime::spawn_blocking(move || scan_duplicates_blocking(roots, min_size, Some(&channel)))
        .await
        .map_err(|e| e.to_string())?
}

fn scan_duplicates_blocking(
    roots: Vec<String>,
    min_size: u64,
    channel: Option<&Channel<ScanProgress>>,
) -> Result<DuplicatesResult, String> {
    let mut errors: Vec<String> = Vec::new();
    let mut all_files: Vec<WalkedFile> = Vec::new();
    let mut counter: u64 = 0;
    for root_str in &roots {
        let root = PathBuf::from(root_str);
        if !root.is_dir() {
            errors.push(format!("not a folder: {root_str}"));
            continue;
        }
        if is_denied_root(&root) {
            errors.push(format!("refusing to scan system folder: {root_str}"));
            continue;
        }
        match collect_files(&root, channel, "scanning", &mut counter) {
            Ok(mut files) => all_files.append(&mut files),
            Err(e) if e == "cancelled" => return Err("cancelled".to_string()),
            Err(e) => errors.push(e),
        }
    }
    let scanned = all_files.len() as u64;
    let by_meta: HashMap<PathBuf, (u64, i64)> = all_files
        .iter()
        .map(|f| (f.path.clone(), (f.size, f.modified)))
        .collect();

    // Size groups -> partial hash (first 64 KiB) -> full hash.
    let size_groups = group_by_size(&all_files, min_size);
    let mut by_partial: HashMap<(u64, String), Vec<PathBuf>> = HashMap::new();
    for (size, paths) in &size_groups {
        for p in paths {
            if SCAN_CANCELLED.load(Ordering::Relaxed) {
                return Err("cancelled".to_string());
            }
            match sha256_file(p, Some(65536)) {
                Ok(h) => by_partial.entry((*size, h)).or_default().push(p.clone()),
                Err(e) => errors.push(format!("{}: {e}", p.display())),
            }
        }
    }
    let mut groups: Vec<DuplicateGroup> = Vec::new();
    let mut total_wasted: u64 = 0;
    for ((size, _), paths) in by_partial.iter().filter(|(_, v)| v.len() > 1) {
        let mut by_full: HashMap<String, Vec<PathBuf>> = HashMap::new();
        for p in paths {
            if SCAN_CANCELLED.load(Ordering::Relaxed) {
                return Err("cancelled".to_string());
            }
            match sha256_file(p, None) {
                Ok(h) => by_full.entry(h).or_default().push(p.clone()),
                Err(e) => errors.push(format!("{}: {e}", p.display())),
            }
        }
        for (hash, dup_files) in by_full {
            if dup_files.len() < 2 {
                continue;
            }
            let dtos: Vec<FileEntryDto> = dup_files
                .iter()
                .map(|p| {
                    let (size, modified) = by_meta.get(p).copied().unwrap_or((*size, 0));
                    FileEntryDto {
                        path: p.to_string_lossy().to_string(),
                        size,
                        modified,
                    }
                })
                .collect();
            total_wasted += size * (dup_files.len() as u64 - 1);
            groups.push(DuplicateGroup {
                hash,
                size: *size,
                files: dtos,
            });
        }
    }
    groups.sort_by(|a, b| (b.size * (b.files.len() as u64 - 1)).cmp(&(a.size * (a.files.len() as u64 - 1))));
    send_progress(channel, "done", "", scanned);
    Ok(DuplicatesResult {
        groups,
        total_wasted,
        scanned_files: scanned,
        errors,
    })
}

/* ------------------------------ orphaned folders ----------------------------- */

const COMMON_ACTIVE: [&str; 24] = [
    "npm", "pnpm", "yarn", "pip", "cargo", "rustup", "python", "nodejs", "git", "docker",
    "google", "mozilla", "microsoft", "packages", "temp", "cache", "crashpad", "sentry",
    "electron", "code", "cursor", "jetbrains", "steam", "discord",
];

/// Returns Some((confidence, reason)) when the folder looks orphaned, None when
/// it matches an installed app/publisher or the common-active allowlist.
pub fn orphan_verdict(
    folder_norm: &str,
    installed_norms: &[String],
    age_days: Option<i64>,
) -> Option<(String, String)> {
    if COMMON_ACTIVE.contains(&folder_norm) {
        return None;
    }
    for norm in installed_norms {
        if norm == folder_norm {
            return None;
        }
        if norm.len() >= 4 && folder_norm.contains(norm.as_str()) {
            return None;
        }
        if folder_norm.len() >= 4 && norm.contains(folder_norm) {
            return None;
        }
    }
    match age_days {
        Some(days) if days > 180 => Some((
            "high".to_string(),
            "no installed app matches this name and it hasn't been touched in over 6 months".to_string(),
        )),
        _ => Some((
            "medium".to_string(),
            "no installed app matches this name (portable apps don't register — double-check before deleting)".to_string(),
        )),
    }
}

fn appdata_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(v) = std::env::var("LOCALAPPDATA") {
        roots.push(PathBuf::from(v));
    }
    if let Ok(v) = std::env::var("APPDATA") {
        roots.push(PathBuf::from(v));
    }
    roots.push(PathBuf::from(r"C:\ProgramData"));
    roots
}

#[tauri::command]
pub async fn scan_orphans(on_progress: Channel<ScanProgress>) -> Result<OrphansResult, String> {
    SCAN_CANCELLED.store(false, Ordering::Relaxed);
    let channel = on_progress;
    tauri::async_runtime::spawn_blocking(move || scan_orphans_blocking(Some(&channel)))
        .await
        .map_err(|e| e.to_string())?
}

fn scan_orphans_blocking(channel: Option<&Channel<ScanProgress>>) -> Result<OrphansResult, String> {
    let apps = read_installed_apps();
    let mut installed_norms: Vec<String> = Vec::new();
    for a in &apps {
        installed_norms.push(normalize_name(&a.name));
        if !a.publisher.is_empty() {
            installed_norms.push(normalize_name(&a.publisher));
        }
    }

    let mut folders: Vec<OrphanFolder> = Vec::new();
    let mut matched: u64 = 0;
    let mut excluded_common: u64 = 0;
    let mut counter: u64 = 0;

    for root in appdata_roots() {
        if !root.is_dir() {
            continue;
        }
        let Ok(entries) = fs::read_dir(&root) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() || ft.is_symlink() {
                continue;
            }
            if SCAN_CANCELLED.load(Ordering::Relaxed) {
                return Err("cancelled".to_string());
            }
            let name = entry.file_name().to_string_lossy().to_string();
            let norm = normalize_name(&name);
            let files = collect_files(&path, channel, "measuring", &mut counter)?;
            let size: u64 = files.iter().map(|f| f.size).sum();
            let modified = files.iter().map(|f| f.modified).max().unwrap_or(0);
            let age_days = if modified > 0 {
                Some((now_secs() - modified) / 86400)
            } else {
                None
            };
            match orphan_verdict(&norm, &installed_norms, age_days) {
                None => {
                    if COMMON_ACTIVE.contains(&norm.as_str()) {
                        excluded_common += 1;
                    } else {
                        matched += 1;
                    }
                }
                Some((confidence, reason)) => folders.push(OrphanFolder {
                    path: path.to_string_lossy().to_string(),
                    name,
                    size,
                    modified,
                    confidence,
                    reason,
                }),
            }
        }
    }
    folders.sort_by(|a, b| b.size.cmp(&a.size));
    send_progress(channel, "done", "", counter);
    Ok(OrphansResult {
        folders,
        matched_installed: matched,
        excluded_common,
    })
}

/* ------------------------------ project junk scan ----------------------------- */

const JUNK_DIRS: [&str; 20] = [
    "node_modules", "target", ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache",
    ".ruff_cache", ".next", ".nuxt", ".turbo", ".cache", "dist", "build", "out", "bin", "obj",
    ".gradle", ".tox", "coverage",
];

#[tauri::command]
pub async fn scan_project_junk(
    root: String,
    on_progress: Channel<ScanProgress>,
) -> Result<ProjectJunkResult, String> {
    SCAN_CANCELLED.store(false, Ordering::Relaxed);
    let channel = on_progress;
    tauri::async_runtime::spawn_blocking(move || scan_project_junk_blocking(&root, Some(&channel)))
        .await
        .map_err(|e| e.to_string())?
}

fn scan_project_junk_blocking(
    root: &str,
    channel: Option<&Channel<ScanProgress>>,
) -> Result<ProjectJunkResult, String> {
    let root_path = PathBuf::from(root);
    if !root_path.is_dir() {
        return Err(format!("not a folder: {root}"));
    }
    if is_denied_root(&root_path) {
        return Err("refusing to scan a system folder".to_string());
    }
    let mut entries: Vec<ProjectJunk> = Vec::new();
    let mut total_size: u64 = 0;
    let mut counter: u64 = 0;
    let mut stack: Vec<PathBuf> = vec![root_path];
    while let Some(dir) = stack.pop() {
        if SCAN_CANCELLED.load(Ordering::Relaxed) {
            return Err("cancelled".to_string());
        }
        let Ok(read) = fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            let path = entry.path();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() || !ft.is_dir() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name == ".git" {
                continue; // never descend into (or offer) .git internals
            }
            if JUNK_DIRS.contains(&name.as_str()) {
                let files = collect_files(&path, channel, "measuring", &mut counter)?;
                let size: u64 = files.iter().map(|f| f.size).sum();
                let modified = files.iter().map(|f| f.modified).max().unwrap_or(0);
                let project = path
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default();
                total_size += size;
                entries.push(ProjectJunk {
                    path: path.to_string_lossy().to_string(),
                    project,
                    kind: name.clone(),
                    size,
                    files: files.len() as u64,
                    modified,
                });
                continue; // don't descend — nested junk would double-count
            }
            stack.push(path);
        }
    }
    entries.sort_by(|a, b| b.size.cmp(&a.size));
    send_progress(channel, "done", "", counter);
    Ok(ProjectJunkResult {
        entries,
        total_size,
    })
}

/* ------------------------------ registry leftovers ---------------------------- */

#[tauri::command]
pub async fn scan_registry_leftovers(
    app_name: String,
    publisher: String,
) -> Result<Vec<RegistryMatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app_norm = normalize_name(&app_name);
        let pub_norm = normalize_name(&publisher);
        let mut matches = Vec::new();
        for (label, root) in [("HKCU", HKEY_CURRENT_USER), ("HKLM", HKEY_LOCAL_MACHINE)] {
            let key_root = RegKey::predef(root);
            let Ok(software) = key_root.open_subkey("Software") else {
                continue;
            };
            for sub_name in software.enum_keys().flatten() {
                let norm = normalize_name(&sub_name);
                let hit = (!app_norm.is_empty() && (norm == app_norm || (app_norm.len() >= 4 && norm.contains(app_norm.as_str()))))
                    || (!pub_norm.is_empty() && (norm == pub_norm || (pub_norm.len() >= 4 && norm.contains(pub_norm.as_str()))));
                if !hit {
                    continue;
                }
                let value_count = software
                    .open_subkey(&sub_name)
                    .map(|k| k.enum_values().count() as u64)
                    .unwrap_or(0);
                matches.push(RegistryMatch {
                    hive: label.to_string(),
                    path: sub_name.clone(),
                    name: sub_name,
                    value_count,
                });
            }
        }
        Ok::<Vec<RegistryMatch>, String>(matches)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn export_registry_key(hive: String, path: String, dest: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let hive_label = match hive.as_str() {
            "HKCU" => "HKCU",
            "HKLM" => "HKLM",
            other => return Err(format!("unknown hive {other}")),
        };
        if path.starts_with('\\') || path.contains("..") {
            return Err("invalid registry path".to_string());
        }
        let dest_path = PathBuf::from(&dest);
        if dest_path.parent().map(|p| !p.exists()).unwrap_or(true) {
            return Err("destination folder does not exist".to_string());
        }
        let full = format!("{hive_label}\\Software\\{path}");
        let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let reg_exe = Path::new(&system_root).join("system32\\reg.exe");
        let output = Command::new(&reg_exe)
            .args(["export", &full, &dest, "/y"])
            .output()
            .map_err(|e| format!("failed to run reg export: {e}"))?;
        if output.status.success() {
            Ok(())
        } else {
            Err(format!(
                "reg export failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete_registry_key(hive: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if hive != "HKCU" {
            return Err("only HKCU keys can be deleted here (HKLM needs elevation and stays read-only)".to_string());
        }
        if path.starts_with('\\') || path.contains("..") || path.contains('\\') {
            return Err("only top-level Software keys can be deleted here".to_string());
        }
        let root = RegKey::predef(HKEY_CURRENT_USER);
        let software = root
            .open_subkey_with_flags("Software", winreg::enums::KEY_SET_VALUE)
            .map_err(|e| format!("cannot open HKCU\\Software for writing: {e}"))?;
        software
            .delete_subkey_all(&path)
            .map_err(|e| format!("delete failed: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ------------------------------- recycle bin -------------------------------- */

#[repr(C)]
struct SHFileOpStructW {
    hwnd: *mut std::ffi::c_void,
    w_func: u32,
    p_from: *const u16,
    p_to: *const u16,
    flags: u16,
    aborted: i32,
    name_mappings: *mut std::ffi::c_void,
    progress_title: *const u16,
}

unsafe extern "system" {
    fn SHFileOperationW(op: *mut SHFileOpStructW) -> i32;
}

const FO_DELETE: u32 = 3;
const FOF_SILENT: u16 = 0x0004;
const FOF_NOCONFIRMATION: u16 = 0x0010;
const FOF_ALLOWUNDO: u16 = 0x0040; // -> Recycle Bin
const FOF_NOERRORUI: u16 = 0x0400;

fn recycle_paths_blocking(paths: &[String]) -> Result<(), String> {
    if paths.is_empty() {
        return Err("no paths given".to_string());
    }
    let mut validated: Vec<PathBuf> = Vec::new();
    for p in paths {
        let path = PathBuf::from(p);
        if !path.exists() {
            return Err(format!("path no longer exists: {p}"));
        }
        let canonical = fs::canonicalize(&path).map_err(|e| format!("cannot resolve {p}: {e}"))?;
        if is_denied_delete(&canonical) {
            return Err(format!("refusing to delete protected location: {p}"));
        }
        validated.push(canonical);
    }

    // Double-null-terminated wide path list for SHFileOperationW.
    let mut wide: Vec<u16> = Vec::new();
    for p in &validated {
        wide.extend(p.as_os_str().encode_wide());
        wide.push(0);
    }
    wide.push(0);

    let mut op = SHFileOpStructW {
        hwnd: std::ptr::null_mut(),
        w_func: FO_DELETE,
        p_from: wide.as_ptr(),
        p_to: std::ptr::null(),
        flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI,
        aborted: 0,
        name_mappings: std::ptr::null_mut(),
        progress_title: std::ptr::null(),
    };
    let result = unsafe { SHFileOperationW(&mut op) };
    if result != 0 {
        return Err(format!("recycle operation failed (code {result})"));
    }
    if op.aborted != 0 {
        return Err("recycle operation was aborted".to_string());
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_to_recycle_bin(paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || recycle_paths_blocking(&paths))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn create_restore_point() -> Result<RestorePointResult, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let system_root = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".to_string());
        let ps = Path::new(&system_root).join("system32\\windowspowershell\\v1.0\\powershell.exe");
        let output = Command::new(&ps)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "Checkpoint-Computer -Description 'Utility Hub cleanup' -RestorePointType MODIFY_SETTINGS",
            ])
            .output();
        match output {
            Ok(out) if out.status.success() => Ok(RestorePointResult {
                success: true,
                message: "System restore point created.".to_string(),
            }),
            Ok(out) => {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                let short: String = stderr.chars().take(240).collect();
                Ok(RestorePointResult {
                    success: false,
                    message: format!("Restore point not created (usually needs administrator rights): {short}"),
                })
            }
            Err(e) => Ok(RestorePointResult {
                success: false,
                message: format!("Could not attempt restore point: {e}"),
            }),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/* -------------------------------- batch rename ------------------------------- */

#[tauri::command]
pub async fn list_dir_entries(folder: String) -> Result<Vec<DirEntryDto>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&folder);
        if !root.is_dir() {
            return Err(format!("not a folder: {folder}"));
        }
        let mut out = Vec::new();
        for entry in fs::read_dir(&root).map_err(|e| e.to_string())?.flatten() {
            let Ok(meta) = entry.metadata() else { continue };
            let ft = entry.file_type().ok();
            out.push(DirEntryDto {
                name: entry.file_name().to_string_lossy().to_string(),
                path: entry.path().to_string_lossy().to_string(),
                is_dir: ft.map(|f| f.is_dir()).unwrap_or(false),
                size: if meta.is_file() { meta.len() } else { 0 },
                modified: modified_secs(&meta),
            });
        }
        out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Pure plan validation (unit-tested): names, separators, duplicate targets,
/// and collisions with existing entries that are not part of the plan.
pub fn validate_rename_plan(existing: &[String], plan: &[RenameItem]) -> Result<(), String> {
    let existing_exact: HashSet<&str> = existing.iter().map(|s| s.as_str()).collect();
    let existing_lower: HashSet<String> = existing.iter().map(|s| s.to_lowercase()).collect();
    let mut targets: HashMap<String, String> = HashMap::new();
    for item in plan {
        if !existing_exact.contains(item.from_name.as_str()) {
            return Err(format!("source no longer exists: {}", item.from_name));
        }
        let to = item.to_name.trim();
        if to.is_empty() || to == "." || to == ".." {
            return Err(format!("invalid new name for {}", item.from_name));
        }
        if to.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
            return Err(format!("new name contains invalid characters: {to}"));
        }
        let key = to.to_lowercase();
        if let Some(other) = targets.insert(key.clone(), item.from_name.clone()) {
            return Err(format!("duplicate target '{to}' for {other} and {}", item.from_name));
        }
        if existing_lower.contains(&key) && key != item.from_name.to_lowercase() {
            return Err(format!("target '{to}' already exists in this folder"));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn execute_rename(folder: String, plan: Vec<RenameItem>) -> Result<RenameResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&folder);
        if !root.is_dir() {
            return Err(format!("not a folder: {folder}"));
        }
        if is_denied_root(&root) {
            return Err("refusing to rename inside a system folder".to_string());
        }
        let existing: Vec<String> = fs::read_dir(&root)
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|e| e.file_name().to_string_lossy().to_string())
            .collect();
        if let Err(e) = validate_rename_plan(&existing, &plan) {
            return Ok(RenameResult {
                applied: Vec::new(),
                error: Some(e),
                rolled_back: false,
            });
        }
        let mut performed: Vec<(String, String)> = Vec::new();
        for item in &plan {
            let from = root.join(&item.from_name);
            let to = root.join(&item.to_name);
            match fs::rename(&from, &to) {
                Ok(()) => performed.push((item.from_name.clone(), item.to_name.clone())),
                Err(e) => {
                    // Roll back everything already renamed, best-effort reverse order.
                    for (orig, new) in performed.iter().rev() {
                        let _ = fs::rename(root.join(new), root.join(orig));
                    }
                    return Ok(RenameResult {
                        applied: performed.iter().map(|(f, _)| f.clone()).collect(),
                        error: Some(format!("failed renaming {}: {e} (rolled back)", item.from_name)),
                        rolled_back: true,
                    });
                }
            }
        }
        Ok(RenameResult {
            applied: performed.iter().map(|(f, _)| f.clone()).collect(),
            error: None,
            rolled_back: false,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/* ------------------------------------ tests ----------------------------------- */

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_strips_punctuation_and_spaces() {
        assert_eq!(normalize_name("Microsoft Visual C++ 2015"), "microsoftvisualc2015");
        assert_eq!(normalize_name("Some-App_Data"), "someappdata");
    }

    #[test]
    fn command_line_tokenizes_quoted_paths() {
        let tokens = parse_command_line("\"C:\\Program Files\\App\\unins000.exe\" /SILENT");
        assert_eq!(tokens, vec!["C:\\Program Files\\App\\unins000.exe", "/SILENT"]);
        let msiexec = parse_command_line("MsiExec.exe /X{12345678-1234-1234-1234-1234567890AB}");
        assert_eq!(msiexec[0], "MsiExec.exe");
        assert!(msiexec[1].starts_with("/X{"));
    }

    #[test]
    fn orphan_verdict_matches_installed_and_allowlist() {
        let installed = vec!["microsoftvisualc2015".to_string(), "googlechrome".to_string()];
        assert!(orphan_verdict("googlechrome", &installed, Some(400)).is_none());
        assert!(orphan_verdict("microsoft", &installed, Some(400)).is_none()); // allowlist
        assert!(orphan_verdict("npm", &installed, Some(400)).is_none()); // allowlist
        let old = orphan_verdict("leftbehindapp", &installed, Some(400)).expect("orphan");
        assert_eq!(old.0, "high");
        let recent = orphan_verdict("portablething", &installed, Some(3)).expect("orphan");
        assert_eq!(recent.0, "medium");
    }

    #[test]
    fn size_grouping_keeps_only_repeated_sizes_above_minimum() {
        let mk = |name: &str, size: u64| WalkedFile {
            path: PathBuf::from(name),
            size,
            modified: 0,
        };
        let files = vec![mk("a", 100), mk("b", 100), mk("c", 50), mk("d", 50), mk("e", 10)];
        let groups = group_by_size(&files, 20);
        assert_eq!(groups.len(), 2);
        assert!(groups.contains_key(&100));
        assert!(groups.contains_key(&50));
        assert!(!groups.contains_key(&10));
    }

    #[test]
    #[ignore = "reads the real Windows registry — run explicitly on a developer machine"]
    fn installed_apps_read_from_registry() {
        let apps = read_installed_apps();
        assert!(!apps.is_empty(), "expected at least one installed app");
        assert!(apps.iter().all(|a| !a.name.trim().is_empty() && !a.uninstall.trim().is_empty()));
    }

    #[test]
    fn duplicate_scan_finds_hashed_copies_in_temp_folder() {
        let dir = std::env::temp_dir().join(format!("utilityhub-dup-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        fs::write(dir.join("a.txt"), b"duplicate-content-123").expect("write a");
        fs::write(dir.join("b.txt"), b"duplicate-content-123").expect("write b");
        fs::write(dir.join("c.txt"), b"different-content").expect("write c");

        let result = scan_duplicates_blocking(vec![dir.to_string_lossy().to_string()], 0, None)
            .expect("scan succeeds");
        let _ = fs::remove_dir_all(&dir);

        assert_eq!(result.groups.len(), 1, "expected exactly one duplicate group");
        assert_eq!(result.groups[0].files.len(), 2);
        assert_eq!(result.groups[0].size, 21);
    }

    #[test]
    fn recycle_denies_system_paths() {
        assert!(recycle_paths_blocking(&[r"C:\Windows".to_string()]).is_err());
        assert!(recycle_paths_blocking(&[r"C:\Program Files".to_string()]).is_err());
    }

    #[test]
    fn project_junk_scan_finds_generated_dirs_only() {
        let root = std::env::temp_dir().join(format!("utilityhub-junk-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let proj = root.join("demo-app");
        fs::create_dir_all(proj.join("node_modules/pkg")).expect("mkdir");
        fs::create_dir_all(proj.join("src")).expect("mkdir src");
        fs::create_dir_all(proj.join(".git/objects")).expect("mkdir git");
        fs::write(proj.join("node_modules/pkg/index.js"), b"x".repeat(4096)).expect("write junk");
        fs::write(proj.join("src/main.rs"), b"source code must survive").expect("write src");
        fs::write(proj.join(".git/objects/blob"), b"git object must survive").expect("write git");

        let result = scan_project_junk_blocking(&root.to_string_lossy(), None).expect("junk scan succeeds");
        let _ = fs::remove_dir_all(&root);

        assert_eq!(result.entries.len(), 1, "only node_modules should be flagged");
        assert_eq!(result.entries[0].kind, "node_modules");
        assert_eq!(result.entries[0].size, 4096);
    }

    #[test]
    fn execute_rename_round_trips_in_temp_folder() {
        let dir = std::env::temp_dir().join(format!("utilityhub-rename-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("mkdir");
        fs::write(dir.join("old-name.txt"), b"payload").expect("write");

        let plan = vec![RenameItem {
            from_name: "old-name.txt".to_string(),
            to_name: "new-name.txt".to_string(),
        }];
        let result = tauri::async_runtime::block_on(execute_rename(
            dir.to_string_lossy().to_string(),
            plan,
        ))
        .expect("rename command succeeds");

        let renamed_exists = dir.join("new-name.txt").exists();
        let old_gone = !dir.join("old-name.txt").exists();
        let _ = fs::remove_dir_all(&dir);

        assert!(result.error.is_none(), "unexpected rename error: {:?}", result.error);
        assert!(renamed_exists && old_gone);
    }

    #[test]
    fn rename_plan_rejects_collisions_and_duplicates() {
        let existing = vec!["a.txt".to_string(), "b.txt".to_string(), "c.txt".to_string()];
        let collide = vec![RenameItem {
            from_name: "a.txt".to_string(),
            to_name: "b.txt".to_string(),
        }];
        assert!(validate_rename_plan(&existing, &collide).is_err());
        let dup = vec![
            RenameItem { from_name: "a.txt".to_string(), to_name: "x.txt".to_string() },
            RenameItem { from_name: "b.txt".to_string(), to_name: "X.TXT".to_string() },
        ];
        assert!(validate_rename_plan(&existing, &dup).is_err());
        let ok = vec![RenameItem {
            from_name: "a.txt".to_string(),
            to_name: "renamed.txt".to_string(),
        }];
        assert!(validate_rename_plan(&existing, &ok).is_ok());
        let bad_chars = vec![RenameItem {
            from_name: "a.txt".to_string(),
            to_name: "bad/name.txt".to_string(),
        }];
        assert!(validate_rename_plan(&existing, &bad_chars).is_err());
    }
}
