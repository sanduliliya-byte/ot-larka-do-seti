// Reconciliation (SPEC section 6).
//
// reconcile() checks that the operation journal explains every balance change.
// If cash or stock moved behind the journal's back, a difference shows up here.
// Balances are never corrected by rounding and the journal is never rewritten.

import type { GameState, Id, Money } from './types.js';

export type ReconcileReason = 'ok' | 'historical_snapshots_not_supported';

export interface StoreReconcile {
  storeId: Id;
  storeName: string;
  openingCash: Money;
  cashAtStart: Money;
  expectedCash: Money;
  actualCash: Money;
  cashDifference: Money;
  stockDifferences: Record<Id, number>;
  inventoryValueDifferences: Record<Id, Money>;
  zero: boolean;
}

export interface ReconcileResult {
  /** null when the period cannot be checked because snapshots are not stored. */
  reconciled: boolean | null;
  reason: ReconcileReason | null;
  dayFrom: number;
  dayTo: number;
  operationsChecked: number;
  walletAtStart: number;
  expectedWallet: Money;
  actualWallet: Money;
  walletDifference: Money;
  stores: StoreReconcile[];
  allZero: boolean;
}

export interface ReconcileOptions {
  storeId?: Id;
  dayFrom?: number;
  dayTo?: number;
}

export function reconcile(state: GameState, options: ReconcileOptions = {}): ReconcileResult {
  const dayFrom = options.dayFrom ?? 1;
  const dayTo = options.dayTo ?? state.meta.currentGameDay;
  const historical = dayTo < state.meta.currentGameDay;

  const stores = state.stores.filter(
    (s) => options.storeId === undefined || s.id === options.storeId,
  );

  const scoped = state.operations.filter(
    (op) =>
      op.status === 'posted' &&
      (options.storeId === undefined || op.storeId === options.storeId) &&
      op.gameDay >= dayFrom &&
      op.gameDay <= dayTo,
  );

  const result: ReconcileResult = {
    reconciled: historical ? null : true,
    reason: historical ? 'historical_snapshots_not_supported' : 'ok',
    dayFrom,
    dayTo,
    operationsChecked: scoped.length,
    walletAtStart: 0,
    expectedWallet: 0,
    actualWallet: state.meta.playerWallet.currentBalance,
    walletDifference: 0,
    stores: [],
    allZero: true,
  };

  for (const store of stores) {
    const before = state.operations.filter(
      (op) => op.status === 'posted' && op.storeId === store.id && op.gameDay < dayFrom,
    );
    const during = scoped.filter((op) => op.storeId === store.id);

    const cashAtStart =
      store.openingCash + before.reduce((acc, op) => acc + op.cashDelta, 0);
    const expectedCash =
      cashAtStart + during.reduce((acc, op) => acc + op.cashDelta, 0);
    const cashDifference = store.cashBalance - expectedCash;

    const stockDifferences: Record<Id, number> = {};
    const inventoryValueDifferences: Record<Id, Money> = {};

    for (const sp of state.storeProducts) {
      if (sp.storeId !== store.id) continue;

      let qtyDelta = 0;
      let valueDelta = 0;
      for (const op of before) {
        for (const sc of op.stockChanges) {
          if (sc.productId !== sp.productId) continue;
          qtyDelta += sc.quantityDelta;
          valueDelta += sc.inventoryValueAfter - sc.inventoryValueBefore;
        }
      }

      for (const op of during) {
        for (const sc of op.stockChanges) {
          if (sc.productId !== sp.productId) continue;
          qtyDelta += sc.quantityDelta;
          valueDelta += sc.inventoryValueAfter - sc.inventoryValueBefore;
        }
      }
      const finalStock = sp.initialStockQty + qtyDelta;
      const finalValue = sp.initialInventoryValue + valueDelta;

      stockDifferences[sp.productId] = sp.stockQty - finalStock;
      inventoryValueDifferences[sp.productId] = sp.inventoryValue - finalValue;
    }

    const zero =
      cashDifference === 0 &&
      Object.values(stockDifferences).every((d) => d === 0) &&
      Object.values(inventoryValueDifferences).every((d) => d === 0);

    result.stores.push({
      storeId: store.id,
      storeName: store.name,
      openingCash: store.openingCash,
      cashAtStart,
      expectedCash,
      actualCash: store.cashBalance,
      cashDifference,
      stockDifferences,
      inventoryValueDifferences,
      zero,
    });

    if (!zero) result.allZero = false;
  }

  // Owner wallet: initial balance plus every posted owner movement in the window.
  const walletBefore = state.operations.filter(
    (op) =>
      op.status === 'posted' &&
      (op.type === 'withdrawal' || op.type === 'player_deposit') &&
      op.gameDay < dayFrom,
  );
  const walletDuring = scoped.filter(
    (op) => op.type === 'withdrawal' || op.type === 'player_deposit',
  );

  const walletAtStart =
    state.meta.playerWallet.initialBalance +
    walletBefore.reduce((acc, op) => acc + (op.ownerWalletDelta ?? 0), 0);
  const expectedWallet =
    walletAtStart +
    walletDuring.reduce((acc, op) => acc + (op.ownerWalletDelta ?? 0), 0);

  result.walletAtStart = walletAtStart;
  result.expectedWallet = expectedWallet;
  result.walletDifference = state.meta.playerWallet.currentBalance - expectedWallet;

  if (result.walletDifference !== 0) result.allZero = false;

  return result;
}

/** Convenience check used by tests: whole history, every store. */
export function reconcileAll(state: GameState): ReconcileResult {
  return reconcile(state, { dayFrom: 1, dayTo: state.meta.currentGameDay });
}