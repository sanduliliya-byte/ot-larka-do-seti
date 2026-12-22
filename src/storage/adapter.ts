// Storage contract. The game state is one document; the journal lives inside it.
// Implementations must be transactional: a partial write would break reconciliation.

import type { GameState } from '../domain/types.js';

export const DB_NAME = 'kiosk-to-chain';
export const DB_VERSION = 1;
export const STORE_NAME = 'game';
export const MAIN_KEY = 'main';

export interface StorageAdapter {
  /** Load the saved game, or null when nothing has been saved yet. */
  load(): Promise<GameState | null>;
  /** Persist the whole state atomically. */
  save(state: GameState): Promise<void>;
  /** Drop the saved game. Used by "start over". */
  clear(): Promise<void>;
  /** True once a save exists. */
  exists(): Promise<boolean>;
}