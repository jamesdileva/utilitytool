/**
 * The ONLY module allowed to save/download files or talk to Tauri.
 * Tools produce a Blob + filename and call saveBlob(); this decides
 * browser-anchor vs. native Tauri save-dialog + fs write.
 */

type TauriWindow = Window & {
  __TAURI_INTERNALS__?: unknown;
  __TAURI__?: unknown;
};

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

/** True inside the Tauri desktop shell (vs plain browser). */
export function isDesktopApp(): boolean {
  return isTauri();
}

function isTauri(): boolean {
  const w = window as TauriWindow;
  return Boolean(w.__TAURI_INTERNALS__ || w.__TAURI__);
}

export async function saveBlob(blob: Blob, filename: string): Promise<void> {
  if (isTauri()) {
    const [{ save }, { writeFile }] = await Promise.all([
      import("@tauri-apps/plugin-dialog"),
      import("@tauri-apps/plugin-fs"),
    ]);
    const path = await save({ defaultPath: filename });
    if (!path) return; // user cancelled
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return;
  }

  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    // Revoke on a tick so the click has a chance to start the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export async function saveText(text: string, filename: string, type = "text/plain;charset=utf-8"): Promise<void> {
  await saveBlob(new Blob([text], { type }), filename);
}

/** Copy text to the clipboard; falls back to a temp textarea (some webviews restrict the async clipboard API). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
