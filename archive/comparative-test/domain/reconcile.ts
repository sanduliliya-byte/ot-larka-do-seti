import type { GameState, Id, Money } from './types.js';

export interface ReconcileResult {
  cashDifference: Money;
  stockDifferences: Record<Id, number>;
  inventoryValueDifferences: Record<Id, Money>;
  walletDifference: Money;
  allZero: boolean;
}

export function reconcile(state: GameState, storeId: Id): ReconcileResult {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);

  const posted = state.operations.filter((op) => op.storeId === storeId && op.status === 'posted');

  const cashDeltaSum = posted.reduce((acc, op) => acc + op.cashDelta, 0);
  const expectedCash = store.openingCash + cashDeltaSum;
  const cashDifference = store.cashBalance - expectedCash;

  const stockDifferences: Record<Id, number> = {};
  const inventoryValueDifferences: Record<Id, Money> = {};

  const storeProducts = state.storeProducts.filter((sp) => sp.storeId === storeId);
  for (const sp of storeProducts) {
    let qtyDeltaSum = 0;
    let valDeltaSum = 0;
    for (const op of posted) {
      for (const sc of op.stockChanges) {
        if (sc.productId === sp.productId) {
          qtyDeltaSum += sc.quantityDelta;
          valDeltaSum += sc.inventoryValueAfter - sc.inventoryValueBefore;
        }
      }
    }
    const expectedStock = sp.initialStockQty + qtyDeltaSum;
    const expectedValue = sp.initialInventoryValue + valDeltaSum;
    stockDifferences[sp.productId] = sp.stockQty - expectedStock;
    inventoryValueDifferences[sp.productId] = sp.inventoryValue - expectedValue;
  }

  let walletDeltaSum = 0;
  for (const op of posted) {
    if (op.type === 'withdrawal' && typeof op.ownerWalletDelta === 'number') {
      walletDeltaSum += op.ownerWalletDelta;
    }
    if (op.type === 'player_deposit' && typeof op.ownerWalletDelta === 'number') {
      walletDeltaSum += op.ownerWalletDelta;
    }
  }
  const expectedWallet = state.playerWallet.initialBalance + walletDeltaSum;
  const walletDifference = state.playerWallet.currentBalance - expectedWallet;

  const allZero =
    cashDifference === 0 &&
    walletDifference === 0 &&
    Object.values(stockDifferences).every((d) => d === 0) &&
    Object.values(inventoryValueDifferences).every((d) => d === 0);

  return { cashDifference, stockDifferences, inventoryValueDifferences, walletDifference, allZero };
}