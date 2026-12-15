/**
 * Opt-in on-device drafts backed by IndexedDB.
 *
 * Privacy contract: drafts are OFF by default (per-tool toggle in the UI,
 * persisted as a preference in localStorage). A draft is only ever written
 * while its toggle is on, is never uploaded, and is deleted when the toggle
 * goes off or the user discards it. Available-store failures (private mode,
 * old webview) degrade silently to "no drafts" — tools must keep working.
 */

export interface DraftFile {
  name: string;
  type: string;
  lastModified: number;
  blob: Blob;
}

export interface DraftRecord {
  toolId: string;
  savedAt: number;
  text?: string;
  files?: DraftFile[];
}

const DB_NAME = "utilityhub";
const STORE = "drafts";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = (async (): Promise<IDBDatabase | null> => {
      if (typeof indexedDB === "undefined") return null;
      return new Promise<IDBDatabase | null>((resolve) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) {
            req.result.createObjectStore(STORE, { keyPath: "toolId" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      });
    })();
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        const req = run(db.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      }),
  );
}

export async function saveDraft(record: DraftRecord): Promise<boolean> {
  const result = await tx("readwrite", (store) => store.put(record) as IDBRequest<string>);
  return result !== null;
}

export async function loadDraft(toolId: string): Promise<DraftRecord | null> {
  const record = await tx<DraftRecord>("readonly", (store) => store.get(toolId) as IDBRequest<DraftRecord>);
  if (!record || typeof record !== "object") return null;
  if (!record.files && !record.text) return null;
  return record;
}

export async function clearDraft(toolId: string): Promise<void> {
  await tx("readwrite", (store) => store.delete(toolId) as IDBRequest<undefined>);
}

export function draftFilesToFiles(files: DraftFile[]): File[] {
  return files.map((f) => new File([f.blob], f.name, { type: f.type, lastModified: f.lastModified }));
}

export function filesToDraftFiles(files: File[]): DraftFile[] {
  return files.map((file) => ({
    name: file.name,
    type: file.type,
    lastModified: file.lastModified,
    blob: file,
  }));
}
