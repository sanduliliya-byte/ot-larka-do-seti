// Save/load wrapper that keeps the UI honest about persistence.
//
// Every command goes through `commit`, which persists and reports whether the save
// actually succeeded, so the player can see when progress is NOT being stored.

import type { GameState } from '../domain/types.js';
import type { StorageAdapter } from './adapter.js';
import { createAdapter, MemoryAdapter } from './indexeddb.js';

export interface SaveStatus {
  status: 'idle' | 'saving' | 'saved' | 'error' | 'memory-only';
  savedAt: string | null;
  error: string | null;
}

export class GameRepository {
  private adapter: StorageAdapter;
  private status: SaveStatus = { status: 'idle', savedAt: null, error: null };
  private memoryOnly = false;
  private pending: Promise<void> = Promise.resolve();

  constructor(adapter?: StorageAdapter) {
    this.adapter = adapter ?? new MemoryAdapter();
  }

  static async create(): Promise<GameRepository> {
    const repo = new GameRepository();
    repo.adapter = await createAdapter();
    repo.memoryOnly = repo.adapter instanceof MemoryAdapter;
    if (repo.memoryOnly) {
      repo.status = {
        status: 'memory-only',
        savedAt: null,
        error: 'IndexedDB недоступен: прогресс не переживёт перезагрузку страницы',
      };
    }
    return repo;
  }

  getStatus(): SaveStatus {
    return { ...this.status };
  }

  isMemoryOnly(): boolean {
    return this.memoryOnly;
  }

  /** Whether a save exists, so the title screen can offer "Продолжить". */
  async exists(): Promise<boolean> {
    try {
      return await this.adapter.exists();
    } catch {
      return false;
    }
  }

  async load(): Promise<GameState | null> {
    try {
      const state = await this.adapter.load();
      return state;
    } catch (error) {
      this.status = {
        status: 'error',
        savedAt: this.status.savedAt,
        error: error instanceof Error ? error.message : 'Не удалось загрузить сохранение',
      };
      return null;
    }
  }

  /**
   * Persist a state change. Writes are serialised so a burst of commands cannot
   * interleave and store an older snapshot over a newer one.
   */
  commit(state: GameState): Promise<void> {
    this.pending = this.pending.then(async () => {
      this.status = { ...this.status, status: 'saving' };
      try {
        await this.adapter.save(state);
        this.status = {
          status: this.memoryOnly ? 'memory-only' : 'saved',
          savedAt: new Date().toISOString(),
          error: this.memoryOnly ? this.status.error : null,
        };
      } catch (error) {
        this.status = {
          status: 'error',
          savedAt: this.status.savedAt,
          error: error instanceof Error ? error.message : 'Не удалось сохранить прогресс',
        };
      }
    });
    return this.pending;
  }

  async clear(): Promise<void> {
    await this.adapter.clear();
    this.status = { status: 'idle', savedAt: null, error: null };
  }
}