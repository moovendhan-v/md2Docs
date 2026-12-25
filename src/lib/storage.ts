/* Where drafts and templates are kept: IndexedDB, which holds far more than
   localStorage's few megabytes. A save that fails is shown to the user, never
   dropped quietly. */
import { create } from "zustand";

const DB = "md2docs";
const STORE = "kv";

export const useSaveError = create<{ failed: Record<string, string>; dismiss: () => void }>((set) => ({
  failed: {},
  dismiss: () => set({ failed: {} }),
}));
const report = (key: string, what: string) => useSaveError.setState((s) => ({ failed: { ...s.failed, [key]: what } }));
const clear = (key: string) => {
  if (!(key in useSaveError.getState().failed)) return;
  useSaveError.setState((s) => {
    const failed = { ...s.failed };
    delete failed[key];
    return { failed };
  });
};

let opened: Promise<IDBDatabase | null> | null = null;
/* null where IndexedDB isn't allowed; localStorage is used instead. */
const database = () =>
  (opened ||= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  }));

function run<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result as T);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export async function loadItem(key: string): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const db = await database();
    if (!db) return localStorage.getItem(key);
    const value = await run<string | undefined>(db, "readonly", (s) => s.get(key));
    if (value !== undefined) return value;
    // saved by an earlier version: move it over, and only then drop the old copy
    const old = localStorage.getItem(key);
    if (old !== null && (await saveItem(key, old, "your saved work"))) localStorage.removeItem(key);
    return old;
  } catch (err) {
    report(key, "your saved work could not be read");
    throw err;
  }
}

export async function saveItem(key: string, value: string, what: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const db = await database();
    if (!db) localStorage.setItem(key, value);
    else await run(db, "readwrite", (s) => s.put(value, key));
    clear(key);
    return true;
  } catch (err) {
    console.error(err);
    report(key, `${what} could not be saved`);
    return false;
  }
}

export async function removeItem(key: string) {
  const db = await database();
  localStorage.removeItem(key);
  if (db) await run(db, "readwrite", (s) => s.delete(key));
}
