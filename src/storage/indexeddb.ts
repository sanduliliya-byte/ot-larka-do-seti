// IndexedDB implementation of the storage contract.
//
// The whole GameState is stored as a single record. That is deliberate: saving is
// all-or-nothing, so a crash mid-write can never leave the journal and the balances
// out of step. The journal is append-only and grows, which is exactly the case a
// single-document write handles well at this scale.

import type { GameState } from '../domain/types.js';
import type { StorageAdapter } from './adapter.js';
import { DB_NAME, DB_VERSION, MAIN_KEY, STORE_NAME } from './adapter.js';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class IndexedDbAdapter implements StorageAdapter {
  async load(): Promise<GameState | null> {
    const db = await openDatabase();
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(MAIN_KEY);

      const record = await new Promise<{ key: string; state: GameState } | undefined>(
        (resolve, reject) => {
          request.onsuccess = () => resolve(request.result as { key: string; state: GameState } | undefined);
          request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed'));
        },
      );

      return record ? record.state : null;
    } finally {
      db.close();
    }
  }

  /**
   * The state arrives as a Vue reactive proxy, which structured clone cannot
   * handle. Serialising to JSON first gives IndexedDB a plain, detached object
   * and also strips any proxies nested inside arrays.
   */
  async save(state: GameState): Promise<void> {
    const plain = JSON.parse(JSON.stringify(state)) as GameState;
    const db = await openDatabase();
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({
        key: MAIN_KEY,
        state: plain,
        savedAt: new Date().toISOString(),
      });
      await txDone(tx);
    } finally {
      db.close();
    }
  }

  async clear(): Promise<void> {
    const db = await openDatabase();
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(MAIN_KEY);
      await txDone(tx);
    } finally {
      db.close();
    }
  }

  async exists(): Promise<boolean> {
    const state = await this.load();
    return state !== null;
  }
}

/**
 * Fallback for environments without IndexedDB (private mode, old browsers, tests).
 * Same contract, so the app does not need to care which one it got.
 */
export class MemoryAdapter implements StorageAdapter {
  private data: GameState | null = null;

  async load(): Promise<GameState | null> {
    // Same JSON round-trip as IndexedDB: callers may pass a reactive proxy.
    return this.data ? (JSON.parse(JSON.stringify(this.data)) as GameState) : null;
  }

  async save(state: GameState): Promise<void> {
    this.data = JSON.parse(JSON.stringify(state)) as GameState;
  }

  async clear(): Promise<void> {
    this.data = null;
  }

  async exists(): Promise<boolean> {
    return this.data !== null;
  }
}

/** Pick IndexedDB when it works, otherwise fall back to memory. */
export async function createAdapter(): Promise<StorageAdapter> {
  try {
    if (typeof indexedDB === 'undefined') return new MemoryAdapter();
    const adapter = new IndexedDbAdapter();
    // Probe once: opening can throw in restricted contexts.
    await adapter.exists();
    return adapter;
  } catch {
    return new MemoryAdapter();
  }
}