import { describe, it, expect } from 'vitest';
import {
  createInitialState, applySupply, applySale, applyWithdraw,
  applyPlayerDeposit, applyRent, applyLiquidation,
} from '../../src/domain/economy.js';
import { reconcile } from '../../src/domain/reconcile.js';
import { validateState } from '../../src/domain/validate.js';
import { summarize } from '../../src/domain/finance.js';
import { cumulativeRevenue, postedSalesCount } from '../../src/domain/progression.js';
import { START_CASH } from '../../src/domain/schema.js';
import { findStoreProduct, getStore } from '../../src/domain/selectors.js';

const SID = 'store-1';

function moneySafe(state: ReturnType<typeof createInitialState>): void {
  for (const store of state.stores) {
    expect(Number.isSafeInteger(store.cashBalance)).toBe(true);
    expect(Number.isSafeInteger(store.dailyRent)).toBe(true);
  }
  const w = state.meta.playerWallet;
  expect(Number.isSafeInteger(w.currentBalance)).toBe(true);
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

describe('экономика: базовые движения', () => {
  it('состояние сразу сходится и валидно', () => {
    const s = createInitialState();
    expect(s.stores[0].cashBalance).toBe(START_CASH);
    expect(reconcile(s).allZero).toBe(true);
    expect(validateState(s).valid).toBe(true);
    moneySafe(s);
  });

  it('поставка увеличивает запас и уменьшает деньги на точную стоимость партии', () => {
    const s = createInitialState();
    const op = applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    expect(op.status).toBe('posted');
    expect(op.cashDelta).toBe(-150);
    expect(getStore(s, SID).cashBalance).toBe(START_CASH - 150);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(10);
    expect(findStoreProduct(s, SID, 'bread')!.inventoryValue).toBe(150);
  });

  it('берёт цену поставщика из StoreProduct, а не от вызывающего', () => {
    const s = createInitialState();
    const sp = findStoreProduct(s, SID, 'bread')!;
    const op = applySupply(s, SID, [{ productId: 'bread', quantity: 4 }]);
    expect(op.amount).toBe(4 * sp.supplierUnitCost);
  });

  it('две партии по разным ценам копятся в балансовой стоимости', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const sp = findStoreProduct(s, SID, 'bread')!;
    const secondCost = sp.supplierUnitCost;
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    expect(sp.inventoryValue).toBe(15 * 10 + secondCost * 5);
    expect(sp.stockQty).toBe(15);
  });

  it('при нехватке денег поставка отклоняется целиком и ничего не меняет', () => {
    const s = createInitialState();
    const before = getStore(s, SID).cashBalance;
    const op = applySupply(s, SID, [{ productId: 'cheese', quantity: 1000 }]);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_funds');
    expect(getStore(s, SID).cashBalance).toBe(before);
    expect(findStoreProduct(s, SID, 'cheese')!.stockQty).toBe(0);
    expect(op.stockChanges).toEqual([]);
    expect(op.note).toContain('Не хватило');
  });

  it('продажа уменьшает запас и увеличивает деньги', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const before = getStore(s, SID).cashBalance;
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 4 }]);
    expect(op.status).toBe('posted');
    expect(op.cashDelta).toBe(4 * 25);
    expect(getStore(s, SID).cashBalance).toBe(before + 100);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(6);
  });

  it('пропорциональный COGS при частичной продаже', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 3 }]);
    expect(op.cogs).toBe(Math.round((150 * 3) / 10));
    expect(op.items[0].lineCost).toBe(op.cogs);
  });

  it('последняя продажа списывает остаток полностью, без дрейфа', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 11 }]);
    for (let i = 0; i < 10; i += 1) applySale(s, SID, [{ productId: 'bread', quantity: 1 }]);
    const sp = findStoreProduct(s, SID, 'bread')!;
    expect(sp.inventoryValue).toBe(15);
    expect(sp.stockQty).toBe(1);

    const op = applySale(s, SID, [{ productId: 'bread', quantity: 1 }]);
    expect(sp.stockQty).toBe(0);
    expect(sp.inventoryValue).toBe(0);
    expect(op.cogs).toBe(15);
  });

  it('корзина агрегирует повторяющийся товар', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const op = applySale(s, SID, [
      { productId: 'bread', quantity: 2 },
      { productId: 'bread', quantity: 3 },
    ]);
    expect(op.items).toHaveLength(1);
    expect(op.items[0].quantity).toBe(5);
    expect(op.cogs).toBe(Math.round((150 * 5) / 10));
  });

  it('многопозиционная корзина: Σ lineCost = cogs, Σ lineRevenue = revenue', () => {
    const s = createInitialState();
    applySupply(s, SID, [
      { productId: 'bread', quantity: 10 },
      { productId: 'milk', quantity: 10 },
    ]);
    const op = applySale(s, SID, [
      { productId: 'bread', quantity: 4 },
      { productId: 'milk', quantity: 5 },
    ]);
    expect(op.cogs).toBe(op.items.reduce((a, it) => a + (it.lineCost ?? 0), 0));
    expect(op.revenue).toBe(op.items.reduce((a, it) => a + (it.lineRevenue ?? 0), 0));
    expect(op.grossProfit).toBe(op.revenue - op.cogs);
  });

  it('нельзя продать больше, чем есть: ручная продажа отклоняется целиком', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 3 }]);
    const beforeCash = getStore(s, SID).cashBalance;
    const op = applySale(s, SID, [
      { productId: 'bread', quantity: 2 },
      { productId: 'milk', quantity: 5 },
    ]);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_stock');
    expect(getStore(s, SID).cashBalance).toBe(beforeCash);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(3);
    expect(findStoreProduct(s, SID, 'milk')!.stockQty).toBe(0);
  });

  it('частичная продажа в симуляции продаёт доступное и пишет неудовлетворённый спрос', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 3 }]);
    const op = applySale(s, SID, [{ productId: 'bread', quantity: 5 }], {
      allowPartial: true,
      source: 'simulation',
    });
    expect(op.status).toBe('posted');
    expect(op.items[0].quantity).toBe(3);
    expect(op.meta).toMatchObject({ unmet: [{ productId: 'bread', requested: 5, sold: 3 }] });
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(0);
  });

  it('частичная продажа при пустом складе пишется как отклонение, а не как тишина', () => {
    const s = createInitialState();
    const before = s.operations.length;
    applySale(s, SID, [{ productId: 'bread', quantity: 5 }], {
      allowPartial: true,
      source: 'simulation',
    });
    // The player must still see why nothing sold.
    expect(s.operations.length).toBe(before + 1);
    expect(s.operations[0].status).toBe('rejected');
    expect(s.operations[0].rejectionReason).toBe('insufficient_stock');
    expect(getStore(s, SID).cashBalance).toBe(START_CASH);
  });
});

describe('экономика: деньги владельца', () => {
  it('снятие уменьшает кассу и растит кошелёк, не уменьшая прибыль', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    applySale(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const profitBefore = s.operations.reduce((a, op) => a + op.grossProfit, 0);

    const op = applyWithdraw(s, SID, 5000);
    expect(op.status).toBe('posted');
    expect(getStore(s, SID).cashBalance).toBe(START_CASH - 150 + 250 - 5000);
    expect(s.meta.playerWallet.currentBalance).toBe(5000);
    expect(s.meta.playerWallet.totalWithdrawn).toBe(5000);
    expect(s.operations.reduce((a, op2) => a + op2.grossProfit, 0)).toBe(profitBefore);
    expect(reconcile(s).allZero).toBe(true);
  });

  it('пополнение доступно в любое время и зеркально снятию', () => {
    const s = createInitialState();
    applyWithdraw(s, SID, 1000);
    const dep = applyPlayerDeposit(s, SID, 400);
    expect(dep.status).toBe('posted');
    expect(s.meta.playerWallet.currentBalance).toBe(600);
    expect(s.meta.playerWallet.totalDeposited).toBe(400);
    expect(dep.ownerWalletDelta).toBe(-400);
    expect(reconcile(s).allZero).toBe(true);
  });

  it('пополнение отклоняется при нехватке личных денег', () => {
    const s = createInitialState();
    const op = applyPlayerDeposit(s, SID, 100);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_player_funds');
    expect(getStore(s, SID).cashBalance).toBe(START_CASH);
  });

  it('отклонение не нулёвого снятия не ломает кошелёк', () => {
    const s = createInitialState();
    const op = applyWithdraw(s, SID, START_CASH + 1);
    expect(op.status).toBe('rejected');
    expect(s.meta.playerWallet.currentBalance).toBe(0);
    expect(reconcile(s).allZero).toBe(true);
  });
});

describe('экономика: расходы и переводы', () => {
  it('opex списывается и переводит магазин в приостановку при нехватке', () => {
    const s = createInitialState();
    const op = applyRent(s, SID);
    expect(op.status).toBe('posted');
    expect(op.expenseCategory).toBe('rent');
    expect(getStore(s, SID).cashBalance).toBe(START_CASH - 10);
    expect(getStore(s, SID).status).toBe('active');

    // Drain the till down to a single ruble, then try to charge rent.
    applyWithdraw(s, SID, getStore(s, SID).cashBalance - 1);
    const rejected = applyRent(s, SID);
    expect(rejected.status).toBe('rejected');
    expect(rejected.rejectionReason).toBe('rent_unpaid');
    expect(getStore(s, SID).status).toBe('closed');
    expect(getStore(s, SID).cashBalance).toBe(1);
  });

  it('пополнение возвращает приостановленный магазин в работу', () => {
    const s = createInitialState();
    applyWithdraw(s, SID, getStore(s, SID).cashBalance - 1);
    applyRent(s, SID);
    expect(getStore(s, SID).status).toBe('closed');

    applyWithdraw(s, SID, 1);
    applyPlayerDeposit(s, SID, 500);
    const op = applyRent(s, SID);
    expect(op.status).toBe('posted');
    expect(getStore(s, SID).status).toBe('active');
  });
});

describe('экономика: выход из тупика', () => {
  it('распродажа остатков — единственный выход, когда касса и кошелёк пусты', () => {
    const s = createInitialState();

    // Spend every ruble on stock: nothing is left for rent.
    const bread = findStoreProduct(s, SID, 'bread')!;
    const affordable = Math.floor(getStore(s, SID).cashBalance / bread.supplierUnitCost);
    applySupply(s, SID, [{ productId: 'bread', quantity: affordable }]);

    expect(getStore(s, SID).cashBalance).toBeLessThan(10);
    expect(s.meta.playerWallet.currentBalance).toBe(0);

    // Rent fails: the store is suspended, and no debt accumulates.
    const rent = applyRent(s, SID);
    expect(rent.status).toBe('rejected');
    expect(rent.rejectionReason).toBe('rent_unpaid');
    expect(getStore(s, SID).status).toBe('closed');
    expect(getStore(s, SID).cashBalance).toBeGreaterThanOrEqual(0);

    // Dead end: the owner has nothing to deposit either.
    expect(applyPlayerDeposit(s, SID, 1).status).toBe('rejected');

    // Liquidation is the only way out, and it is deliberately loss-making.
    const liq = applyLiquidation(s, SID, [{ productId: 'bread', quantity: affordable }]);
    expect(liq.status).toBe('posted');
    expect(liq.revenue).toBe(affordable * Math.round(bread.supplierUnitCost * 0.5));
    expect(liq.grossProfit).toBeLessThan(0);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(0);
    expect(getStore(s, SID).cashBalance).toBeGreaterThan(0);

    // With cash back in the till the store reopens.
    const opex = applyRent(s, SID);
    expect(opex.status).toBe('posted');
    expect(getStore(s, SID).status).toBe('active');
    expect(reconcile(s).allZero).toBe(true);
    expect(validateState(s).valid).toBe(true);
  });

  it('распродажа отклоняется, если товара не хватает', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    const op = applyLiquidation(s, SID, [{ productId: 'bread', quantity: 50 }]);
    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_stock');
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(5);
  });

  it('распродажа не считается для порогов развития', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 100 }]);
    applyLiquidation(s, SID, [{ productId: 'bread', quantity: 100 }]);

    expect(cumulativeRevenue(s)).toBe(0);
    expect(postedSalesCount(s)).toBe(0);
    // ...but the money is real and shows up in the finance summary separately.
    const f = summarize(s);
    expect(f.liquidationRevenue).toBe(100 * Math.round(15 * 0.5));
    expect(f.coreRevenue).toBe(0);
    expect(reconcile(s).allZero).toBe(true);
  });
});

describe('валидация', () => {
  it('ловит изменённый в обход журнала баланс', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    applySale(s, SID, [{ productId: 'bread', quantity: 4 }]);

    // Sabotage: move cash behind the journal's back.
    getStore(s, SID).cashBalance += 777;

    const r = reconcile(s);
    expect(r.allZero).toBe(false);
    expect(r.stores[0].cashDifference).toBe(777);
    expect(r.stores[0].zero).toBe(false);
  });

  it('ловит подделанную себестоимость в журнале', () => {
    const s = createInitialState();
    applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
    const sale = applySale(s, SID, [{ productId: 'bread', quantity: 4 }]);
    sale.cogs += 1;
    const v = validateState(s);
    expect(v.valid).toBe(false);
    expect(v.issues.some((i) => i.code === 'cogs_mismatch')).toBe(true);
  });

  it('после длинной серии операций журнал остаётся валидным и сходится', () => {
    const s = createInitialState();
    for (let i = 0; i < 40; i += 1) {
      applySupply(s, SID, [{ productId: 'bread', quantity: 10 }]);
      applySale(s, SID, [{ productId: 'bread', quantity: 7 }]);
      applySale(s, SID, [{ productId: 'bread', quantity: 3 }]);
    }
    expect(validateState(s).valid).toBe(true);
    expect(reconcile(s).allZero).toBe(true);
    moneySafe(s);
  });
});