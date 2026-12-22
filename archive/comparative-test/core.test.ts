import { describe, it, expect } from 'vitest';
import {
  createInitialState, applySupply, applySale, applyWithdraw,
  applyPlayerDeposit, applyOpex,
} from '../src/domain/economy.js';
import { reconcile } from '../src/domain/reconcile.js';
import { mulberry32 } from '../src/domain/rng.js';
import { START_CASH } from '../src/domain/schema.js';

const SID = 'store-1';

function assertAllMoneySafe(state: ReturnType<typeof createInitialState>) {
  expect(Number.isSafeInteger(state.stores[0].cashBalance)).toBe(true);
  expect(Number.isSafeInteger(state.playerWallet.currentBalance)).toBe(true);
  expect(Number.isSafeInteger(state.playerWallet.totalWithdrawn)).toBe(true);
  expect(Number.isSafeInteger(state.playerWallet.totalDeposited)).toBe(true);
  for (const sp of state.storeProducts) {
    expect(Number.isSafeInteger(sp.inventoryValue)).toBe(true);
  }
  for (const op of state.operations) {
    expect(Number.isSafeInteger(op.cashBefore)).toBe(true);
    expect(Number.isSafeInteger(op.cashAfter)).toBe(true);
    expect(Number.isSafeInteger(op.cashDelta)).toBe(true);
    expect(Number.isSafeInteger(op.amount)).toBe(true);
    expect(Number.isSafeInteger(op.revenue)).toBe(true);
    expect(Number.isSafeInteger(op.cogs)).toBe(true);
    expect(Number.isSafeInteger(op.grossProfit)).toBe(true);
  }
}

describe('comparative test — core economics', () => {
  it('1. createInitialState — reconcile gives all zero', () => {
    const s = createInitialState();
    expect(s.stores[0].cashBalance).toBe(START_CASH);
    const r = reconcile(s, SID);
    expect(r.allZero).toBe(true);
    expect(r.cashDifference).toBe(0);
    expect(r.walletDifference).toBe(0);
  });

  it('2. applySupply increases stock and decreases cash', () => {
    const s = createInitialState();
    const op = applySupply(s, SID, [{ productId: 'bread', quantity: 10, supplierUnitCost: 15 }]);
    expect(op.status).toBe('posted');
    expect(s.storeProducts.find((p) => p.productId === 'bread')!.stockQty).toBe(10);
    expect(s.stores[0].cashBalance).toBe(START_CASH - 150);
  });

  it('3. applySupply increases inventoryValue by exact batch cost', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10, supplierUnitCost: 15 }]);
    applySupply(s, SID, [{ productId: 'bread', quantity: 5, supplierUnitCost: 20 }]);
    const sp = s.storeProducts.find((p) => p.productId === 'bread')!;
    expect(sp.inventoryValue).toBe(10 * 15 + 5 * 20);
  });

  it('4. applySupply rejected on insufficient funds', () => {
    const s = createInitialState();
    const before = s.stores[0].cashBalance;
    const op = applySupply(s, SID, [{ productId: 'cheese', quantity: 1000, supplierUnitCost: 120 }]);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_funds');
    expect(s.stores[0].cashBalance).toBe(before);
    expect(s.storeProducts.find((p) => p.productId === 'cheese')!.stockQty).toBe(0);
  });

  it('5. applySale decreases stock and increases cash', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10, supplierUnitCost: 15 }]);
    const before = s.stores[0].cashBalance;
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 4, unitPrice: 25 }]);
    expect(op.status).toBe('posted');
    expect(s.storeProducts.find((p) => p.productId === 'bread')!.stockQty).toBe(6);
    expect(s.stores[0].cashBalance).toBe(before + 100);
  });

  it('6. applySale — proportional COGS when q < stockBefore', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10, supplierUnitCost: 15 }]);
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 3, unitPrice: 25 }]);
    const expectedCogs = Math.round((150 * 3) / 10);
    expect(op.cogs).toBe(expectedCogs);
    expect(op.items[0].lineCost).toBe(expectedCogs);
  });

  it('7. applySale — full write-off when q === stockBefore', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 7, supplierUnitCost: 15 }]);
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 7, unitPrice: 25 }]);
    expect(op.cogs).toBe(105);
    const sp = s.storeProducts.find((p) => p.productId === 'bread')!;
    expect(sp.inventoryValue).toBe(0);
    expect(sp.stockQty).toBe(0);
  });

  it('8. applySale — inventoryValue === 0 after series of sales to zero', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 11, supplierUnitCost: 17 }]);
    for (let i = 0; i < 10; i++) {
      applySale(s, SID, [{ productId: 'bread', quantity: 1, unitPrice: 30 }]);
    }
    applySale(s, SID, [{ productId: 'bread', quantity: 1, unitPrice: 30 }]);
    const sp = s.storeProducts.find((p) => p.productId === 'bread')!;
    expect(sp.stockQty).toBe(0);
    expect(sp.inventoryValue).toBe(0);
  });

  it('9. applySale — basket aggregation of same product', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10, supplierUnitCost: 15 }]);
    const op = applySale(s, SID, [
      { productId: 'bread', quantity: 2, unitPrice: 25 },
      { productId: 'bread', quantity: 3, unitPrice: 25 },
    ]);
    expect(op.items.length).toBe(1);
    expect(op.items[0].quantity).toBe(5);
    expect(op.cogs).toBe(Math.round((150 * 5) / 10));
  });

  it('10. applySale — multi-product basket: cogs = sum lineCost, revenue = sum lineRevenue', () => {
    const s = createInitialState();
    applySupply(s, SID, [
      { productId: 'bread', quantity: 10, supplierUnitCost: 15 },
      { productId: 'milk', quantity: 10, supplierUnitCost: 30 },
    ]);
    const op = applySale(s, SID, [
      { productId: 'bread', quantity: 4, unitPrice: 25 },
      { productId: 'milk', quantity: 5, unitPrice: 50 },
    ]);
    const sumLineCost = op.items.reduce((a, it) => a + (it.lineCost ?? 0), 0);
    const sumLineRev = op.items.reduce((a, it) => a + (it.lineRevenue ?? 0), 0);
    expect(op.cogs).toBe(sumLineCost);
    expect(op.revenue).toBe(sumLineRev);
  });

  it('11. applySale rejected on insufficient stock', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 3, supplierUnitCost: 15 }]);
    const before = s.stores[0].cashBalance;
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 5, unitPrice: 25 }]);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_stock');
    expect(s.stores[0].cashBalance).toBe(before);
    expect(s.storeProducts.find((p) => p.productId === 'bread')!.stockQty).toBe(3);
  });

  it('12. applyWithdraw — cash−, wallet+, totalWithdrawn+, reconcile = allZero', () => {
    const s = createInitialState();
    applyWithdraw(s, SID, 5000);
    expect(s.stores[0].cashBalance).toBe(START_CASH - 5000);
    expect(s.playerWallet.currentBalance).toBe(5000);
    expect(s.playerWallet.totalWithdrawn).toBe(5000);
    expect(reconcile(s, SID).allZero).toBe(true);
  });

  it('13. applyPlayerDeposit — cash+, wallet−; rejected on insufficient_player_funds', () => {
    const s = createInitialState();
    const rej = applyPlayerDeposit(s, SID, 100);
    expect(rej.status).toBe('rejected');
    expect(rej.rejectionReason).toBe('insufficient_player_funds');
    applyWithdraw(s, SID, 1000);
    const dep = applyPlayerDeposit(s, SID, 500);
    expect(dep.status).toBe('posted');
    expect(s.playerWallet.currentBalance).toBe(500);
    expect(s.playerWallet.totalDeposited).toBe(500);
    expect(reconcile(s, SID).allZero).toBe(true);
  });

  it('14. applyOpex — cash−; rejected on insufficient funds', () => {
    const s = createInitialState();
    const before = s.stores[0].cashBalance;
    const op = applyOpex(s, SID);
    expect(op.status).toBe('posted');
    expect(op.expenseCategory).toBe('rent');
    expect(s.stores[0].cashBalance).toBe(before - 10);
    applyWithdraw(s, SID, s.stores[0].cashBalance);
    const rej = applyOpex(s, SID);
    expect(rej.status).toBe('rejected');
  });

  it('15. seeded simulation 200+ operations → reconcile.allZero; all money integers', () => {
    const s = createInitialState();
    const rng = mulberry32(42);
    const productIds = ['bread', 'milk', 'sugar', 'tea', 'eggs', 'cheese', 'cookies', 'soap'];
    const pick = () => productIds[Math.floor(rng() * productIds.length)];
    const ri = (a: number, b: number) => Math.floor(rng() * (b - a + 1)) + a;

    for (let i = 0; i < 250; i++) {
      const kind = Math.floor(rng() * 5);
      if (kind === 0) {
        applySupply(s, SID, [{ productId: pick(), quantity: ri(1, 10), supplierUnitCost: ri(10, 100) }]);
      } else if (kind === 1) {
        applySale(s, SID, [{ productId: pick(), quantity: ri(1, 5), unitPrice: ri(20, 120) }]);
      } else if (kind === 2) {
        applyWithdraw(s, SID, ri(0, 100));
      } else if (kind === 3) {
        applyPlayerDeposit(s, SID, ri(0, 100));
      } else {
        applyOpex(s, SID);
      }
    }

    const r = reconcile(s, SID);
    expect(r.allZero).toBe(true);
    expect(r.cashDifference).toBe(0);
    expect(r.walletDifference).toBe(0);
    Object.values(r.stockDifferences).forEach((d) => expect(d).toBe(0));
    Object.values(r.inventoryValueDifferences).forEach((d) => expect(d).toBe(0));
    assertAllMoneySafe(s);
  });
});