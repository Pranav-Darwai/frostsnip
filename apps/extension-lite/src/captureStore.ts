/**
 * Hands the latest capture from the service worker to the editor page.
 * IndexedDB instead of chrome.storage.session, whose 10 MB quota is smaller than
 * a full-resolution screenshot on a high-DPI display.
 */
const DB_NAME = "frostsnip";
const STORE = "captures";
const KEY = "latest";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = op(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function saveCapture(dataUrl: string): Promise<void> {
  await run("readwrite", (store) => store.put(dataUrl, KEY));
}

export async function loadCapture(): Promise<string | null> {
  const value = await run<unknown>("readonly", (store) => store.get(KEY));
  return typeof value === "string" ? value : null;
}
