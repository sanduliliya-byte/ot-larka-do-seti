import { describe, it, expect } from 'vitest';
import {
  createInitialState, applySupply, applySale, applyWithdraw, applyLiquidation,
  applySetStaff, applyStaffWage, applyUnderageFine, staffWageOf,
} from '../../src/domain/economy.js';
import { closeDay, planDay, runStoreHour, soldUnitsToday } from '../../src/domain/simulation.js';
import { performUpgrade } from '../../src/domain/progression.js';
import {
  applyReputationDay, refreshCustomerBases, trafficFactorOf,
} from '../../src/domain/demand.js';
import { canHireStaff, staffInfo, staffDailyWages, runStaffRestock } from '../../src/domain/staff.js';
import { normalizeLoadedState } from '../../src/domain/validate.js';
import { getStore, storeCatalogue } from '../../src/domain/selectors.js';
import {
  CHILD_HOURS, CUSTOMER_MIX, DEFAULT_UNDERAGE_CLOSE_DAYS, REPUTATION,
  STAFF_CONFIG, UNDERAGE_FINE,
} from '../../src/domain/schema.js';
import type { CustomerKind, GameState, Operation } from '../../src/domain/types.js';

const SID = 'store-1';

function stockUp(state: GameState, qty = 500): void {
  for (const sp of state.storeProducts) {
    applySupply(state, sp.storeId, [{ productId: sp.productId, quantity: qty }]);
  }
}

/** Move excess cash out of the till into the owner's wallet, leaving `amount`. */
function leaveCash(state: GameState, amount: number): void {
  const store = getStore(state, SID);
  const excess = store.cashBalance - amount;
  if (excess > 0) applyWithdraw(state, SID, excess);
}

/** Restock only the age-gated items, so a long run stays affordable. */
function restockAdult(state: GameState, qty = 100): void {
  for (const product of storeCatalogue(state, SID)) {
    if (product.adult) {
      applySupply(state, SID, [{ productId: product.id, quantity: qty }]);
    }
  }
}

/** Top up only the products that are running low, so shelves stay full affordably. */
function refillLow(state: GameState, threshold = 20, target = 60): void {
  for (const sp of state.storeProducts) {
    if (sp.stockQty < threshold) {
      applySupply(state, SID, [{ productId: sp.productId, quantity: target - sp.stockQty }]);
    }
  }
}

/** Liquidate every remaining unit so a test can start from empty shelves cleanly. */
function emptyShelves(state: GameState): void {
  for (const sp of state.storeProducts) {
    if (sp.stockQty > 0) {
      applyLiquidation(state, SID, [{ productId: sp.productId, quantity: sp.stockQty }]);
    }
  }
}

/**
 * Move the game to the `shop` stage through the real transition (revenue >= 75 000,
 * sales >= 20, cash >= 18 000). At the shop the assortment gains the age-gated
 * items when the run is 18+.
 */
function toShopStage(adultContent = true): GameState {
  const s = createInitialState(adultContent);

  for (let batch = 0; batch < 4; batch += 1) {
    for (const sp of s.storeProducts) {
      applySupply(s, sp.storeId, [{ productId: sp.productId, quantity: 100 }]);
    }
    for (const sp of s.storeProducts) {
      for (let i = 0; i < 50; i += 1) {
        applySale(s, sp.storeId, [{ productId: sp.productId, quantity: 1 }]);
      }
    }
  }
  emptyShelves(s);
  performUpgrade(s);
  expect(s.meta.stage).toBe('shop');
  return s;
}

function fineOperations(state: GameState): Operation[] {
  return state.operations.filter(
    (op) => op.type === 'expense' && op.meta && 'fine' in op.meta && op.status === 'posted',
  );
}

describe('репутация магазина и поток покупателей', () => {
  it('trafficFactorOf растёт линейно от 0.35 при нуле до 1 при сотне', () => {
    const s = createInitialState();
    const store = getStore(s, SID);

    store.reputation = REPUTATION.max;
    expect(trafficFactorOf(store)).toBeCloseTo(1, 6);

    store.reputation = REPUTATION.min;
    expect(trafficFactorOf(store)).toBeCloseTo(REPUTATION.minTrafficFactor, 6);

    store.reputation = 50;
    const expected = REPUTATION.minTrafficFactor + (1 - REPUTATION.minTrafficFactor) * 0.5;
    expect(trafficFactorOf(store)).toBeCloseTo(expected, 6);
  });

  it('ушедший без покупки покупатель отнимает репутацию, чистый день её возвращает', () => {
    const s = createInitialState();
    const store = getStore(s, SID);
    store.reputation = 90;

    applyReputationDay(s, SID, { customers: 20, turnedAway: 5 });
    expect(store.reputation).toBe(90 - 5 * REPUTATION.lossPerTurnedAway);

    applyReputationDay(s, SID, { customers: 20, turnedAway: 0 });
    expect(store.reputation).toBe(85 + REPUTATION.gainPerCleanDay);
  });

  it('продавец ускоряет восстановление репутации, а потолок — 100', () => {
    const s = createInitialState();
    const store = getStore(s, SID);
    store.reputation = 80;
    store.staff.seller = true;

    applyReputationDay(s, SID, { customers: 10, turnedAway: 0 });
    expect(store.reputation).toBe(80 + REPUTATION.gainPerCleanDay + REPUTATION.gainPerSellerBonus);

    store.reputation = 99;
    applyReputationDay(s, SID, { customers: 10, turnedAway: 0 });
    expect(store.reputation).toBe(REPUTATION.max);
  });

  it('при низкой репутации в план дня попадает меньше покупателей', () => {
    const good = toShopStage();
    const bad = structuredClone(good);
    stockUp(good, 200);
    stockUp(bad, 200);

    getStore(good, SID).reputation = REPUTATION.max;
    getStore(bad, SID).reputation = REPUTATION.min;

    const goodPlan = planDay(good, SID);
    const badPlan = planDay(bad, SID);

    expect(goodPlan.customers).toBeGreaterThan(0);
    expect(badPlan.customers).toBeLessThan(goodPlan.customers);
  });

  it('день с пустыми полками роняет репутацию и уменьшает базу потока', () => {
    const s = toShopStage();
    const store = getStore(s, SID);
    refreshCustomerBases(s);
    const baseBefore = store.dailyCustomerBase;
    expect(baseBefore).toBeGreaterThan(0);

    for (let day = 0; day < 5; day += 1) closeDay(s);

    expect(store.reputation).toBeLessThan(REPUTATION.start);
    expect(store.dailyCustomerBase).toBeLessThan(baseBefore);
  });

  it('чистые дни при полных полках восстанавливают репутацию', () => {
    // A kiosk keeps its shelves full on the starting capital, so the day is clean.
    const s = createInitialState();
    const store = getStore(s, SID);
    store.reputation = 70;
    stockUp(s, 100);

    for (let day = 0; day < 7; day += 1) {
      refillLow(s);
      const { reports } = closeDay(s);
      expect(reports[0].turnedAwayCustomers).toBe(0);
    }

    expect(store.reputation).toBe(70 + 7 * REPUTATION.gainPerCleanDay);
  });
});

describe('покупатели в плане дня', () => {
  it('толпа совпадает по размеру с числом покупателей и состоит из известных типов', () => {
    const s = toShopStage();
    stockUp(s, 200);
    const plan = planDay(s, SID);

    const allowed = new Set<CustomerKind>(CUSTOMER_MIX.map((entry) => entry.kind));
    expect(plan.crowd.length).toBe(plan.customers);
    expect(plan.customers).toBeGreaterThan(0);
    for (const kind of plan.crowd) {
      expect(allowed.has(kind)).toBe(true);
    }
  });

  it('дети не приходят ночью', () => {
    const s = toShopStage();
    stockUp(s, 200);
    const plan = planDay(s, SID);

    let offset = 0;
    for (let hour = 0; hour < plan.customersByHour.length; hour += 1) {
      const count = plan.customersByHour[hour];
      const slice = plan.crowd.slice(offset, offset + count);
      offset += count;

      const isDaytime = hour >= CHILD_HOURS.from && hour < CHILD_HOURS.to;
      if (!isDaytime) {
        expect(slice).not.toContain('child');
      }
    }
  });
});

describe('штраф за продажу ребёнку (режим 18+)', () => {
  it('applyUnderageFine списывает штраф, закрывает магазин и пишет расход-штраф', () => {
    const s = toShopStage();
    const store = getStore(s, SID);
    s.meta.underageCloseDays = 5;
    const cashBefore = store.cashBalance;
    expect(cashBefore).toBeGreaterThanOrEqual(UNDERAGE_FINE);

    const op = applyUnderageFine(s, SID, 'Пиво');

    expect(op.type).toBe('expense');
    expect(op.expenseCategory).toBe('fine');
    expect(op.meta && 'fine' in op.meta).toBe(true);
    expect(store.cashBalance).toBe(cashBefore - UNDERAGE_FINE);
    expect(store.status).toBe('closed');
    expect(store.closedUntilDay).toBe(s.meta.currentGameDay + 5);
  });

  it('штраф не уводит кассу в минус: списывается столько, сколько есть', () => {
    const s = toShopStage();
    const store = getStore(s, SID);
    leaveCash(s, 1000);
    expect(store.cashBalance).toBe(1000);

    const op = applyUnderageFine(s, SID, 'Сигареты');

    expect(store.cashBalance).toBe(0);
    expect(op.cashDelta).toBe(-1000);
  });

  it('в режиме 18+ без продавца случается штраф и закрытие', () => {
    const s = toShopStage(true);
    stockUp(s, 60);

    let fines: Operation[] = [];
    for (let day = 0; day < 120 && fines.length === 0; day += 1) {
      restockAdult(s, 50);
      closeDay(s);
      fines = fineOperations(s);
    }

    expect(fines.length).toBeGreaterThan(0);
    expect(fines[0].expenseCategory).toBe('fine');
  });

  it('нанятый продавец полностью исключает штрафы за продажу детям', () => {
    const s = toShopStage(true);
    applySetStaff(s, SID, 'seller', true);
    stockUp(s, 60);

    for (let day = 0; day < 60; day += 1) {
      restockAdult(s, 50);
      closeDay(s);
    }

    expect(fineOperations(s)).toHaveLength(0);
  });

  it('без режима 18+ алкоголя и табака нет в ассортименте и штрафов не бывает', () => {
    const s = toShopStage(false);
    stockUp(s, 60);

    const adult = storeCatalogue(s, SID).filter((p) => p.adult);
    expect(adult).toHaveLength(0);

    for (let day = 0; day < 60; day += 1) closeDay(s);

    expect(fineOperations(s)).toHaveLength(0);
  });

  it('в дни штрафного закрытия аренда и электричество не списываются, потом магазин открывается', () => {
    const s = toShopStage(true);
    stockUp(s, 60);
    s.meta.underageCloseDays = 3;
    const closeDays = s.meta.underageCloseDays;

    let fineDay = -1;
    for (let day = 0; day < 120 && fineDay === -1; day += 1) {
      restockAdult(s, 50);
      const gameDay = s.meta.currentGameDay;
      const { reports } = closeDay(s);
      const report = reports.find((r) => r.storeId === SID)!;
      if (report.closedByFine) fineDay = gameDay;
    }
    expect(fineDay).toBeGreaterThan(0);

    const store = getStore(s, SID);
    expect(store.status).toBe('closed');
    expect(store.closedUntilDay).toBe(fineDay + closeDays);

    // The days inside the closure term are skipped without any rent or utilities.
    for (let d = 1; d <= closeDays; d += 1) {
      expect(store.status).toBe('closed');
      restockAdult(s, 50);
      closeDay(s);
    }

    // The term is over: the shop reopens.
    expect(store.status).toBe('active');
    expect(store.closedUntilDay).toBeUndefined();

    // No rent or electricity was charged on the fine day or during the closure.
    const closedDays = new Set<number>();
    for (let d = 0; d <= closeDays; d += 1) closedDays.add(fineDay + d);
    for (const op of s.operations) {
      if (op.type !== 'expense' || op.status !== 'posted') continue;
      if (op.expenseCategory !== 'rent' && op.expenseCategory !== 'utilities') continue;
      expect(closedDays.has(op.gameDay)).toBe(false);
    }

    // And the reopened shop pays rent again on the next day.
    restockAdult(s, 50);
    const reopenDay = s.meta.currentGameDay;
    closeDay(s);
    const rentAfter = s.operations.some(
      (op) =>
        op.type === 'expense' &&
        op.status === 'posted' &&
        op.expenseCategory === 'rent' &&
        op.gameDay === reopenDay,
    );
    expect(rentAfter).toBe(true);
  });
});

describe('сотрудники', () => {
  it('на этапе ларька нанимать некого: всё делает хозяин', () => {
    const s = createInitialState();

    expect(canHireStaff(s)).toBe(false);
    expect(staffDailyWages(s, SID)).toBe(0);
    for (const info of staffInfo(s, SID)) {
      expect(info.available).toBe(false);
      expect(info.hired).toBe(false);
    }
    expect(() => applySetStaff(s, SID, 'seller', true)).toThrow();
  });

  it('на этапе магазина наём доступен, списывает разовый взнос и не повторяется', () => {
    const s = toShopStage();
    const store = getStore(s, SID);
    expect(canHireStaff(s)).toBe(true);

    const cashBefore = store.cashBalance;
    expect(cashBefore).toBeGreaterThan(STAFF_CONFIG.seller.hireCost);
    const op = applySetStaff(s, SID, 'seller', true);

    expect(op.status).toBe('posted');
    expect(op.cashDelta).toBe(-STAFF_CONFIG.seller.hireCost);
    expect(store.cashBalance).toBe(cashBefore - STAFF_CONFIG.seller.hireCost);
    expect(store.staff.seller).toBe(true);
    expect(() => applySetStaff(s, SID, 'seller', true)).toThrow();

    const fire = applySetStaff(s, SID, 'seller', false);
    expect(fire.status).toBe('posted');
    expect(fire.cashDelta).toBe(0);
    expect(store.staff.seller).toBe(false);
  });

  it('без денег нанять нельзя: операция отклоняется', () => {
    const s = toShopStage();
    const store = getStore(s, SID);
    leaveCash(s, 100);
    expect(store.cashBalance).toBe(100);

    const op = applySetStaff(s, SID, 'buyer', true);

    expect(op.status).toBe('rejected');
    expect(op.rejectionReason).toBe('insufficient_funds');
    expect(store.staff.buyer).toBe(false);
  });

  it('зарплаты зависят от этапа и пишутся отдельным расходом', () => {
    const s = toShopStage();
    const store = getStore(s, SID);

    applySetStaff(s, SID, 'seller', true);
    applySetStaff(s, SID, 'buyer', true);

    expect(staffWageOf(s, SID, 'seller')).toBe(STAFF_CONFIG.seller.wage.shop);
    expect(staffWageOf(s, SID, 'buyer')).toBe(STAFF_CONFIG.buyer.wage.shop);
    expect(staffDailyWages(s, SID)).toBe(
      STAFF_CONFIG.seller.wage.shop + STAFF_CONFIG.buyer.wage.shop,
    );

    const cashBefore = store.cashBalance;
    const op = applyStaffWage(s, SID, 'seller');

    expect(op).not.toBeNull();
    expect(op!.expenseCategory).toBe('wages');
    expect(op!.meta && 'staff' in op!.meta).toBe(true);
    expect(store.cashBalance).toBe(cashBefore - STAFF_CONFIG.seller.wage.shop);

    s.meta.stage = 'supermarket';
    expect(staffWageOf(s, SID, 'seller')).toBe(STAFF_CONFIG.seller.wage.supermarket);
    s.meta.stage = 'chain';
    expect(staffWageOf(s, SID, 'buyer')).toBe(STAFF_CONFIG.buyer.wage.chain);
  });

  it('зарплата списывается в конце дня и попадает в отчёт', () => {
    const s = toShopStage();
    applySetStaff(s, SID, 'seller', true);

    const { reports } = closeDay(s);
    const report = reports.find((r) => r.storeId === SID)!;

    expect(report.staffWages).toBe(STAFF_CONFIG.seller.wage.shop);
  });

  it('товаровед вечером докупает товар с остатком ниже двух дней спроса', () => {
    const s = toShopStage();
    applySetStaff(s, SID, 'buyer', true);

    const store = getStore(s, SID);
    emptyShelves(s);
    const cashBefore = store.cashBalance;
    const events = runStaffRestock(s, SID);

    expect(events.length).toBeGreaterThan(0);
    expect(events.some((e) => e.status === 'ordered')).toBe(true);
    for (const event of events) {
      expect(event.ruleId).toBe('staff-buyer');
    }

    const restocked = s.storeProducts.filter((sp) => sp.stockQty > 0);
    expect(restocked.length).toBeGreaterThan(0);
    expect(store.cashBalance).toBeLessThan(cashBefore);
  });

  it('без товароведа runStaffRestock ничего не делает', () => {
    const s = toShopStage();
    emptyShelves(s);

    expect(runStaffRestock(s, SID)).toHaveLength(0);
  });
});

describe('почасовая торговля и закрытие дня', () => {
  it('closeDay({ fromHour }) не продаёт часы повторно и совпадает с полным закрытием', () => {
    const full = toShopStage();
    const split = structuredClone(full);

    // The journal already holds the trades that led to the shop stage, so the
    // comparison is made on what each path adds, not on the whole day's ledger.
    const baseOps = full.operations.length;
    const baseCash = getStore(full, SID).cashBalance;

    const plan = planDay(split, SID);
    const sold = new Map<string, number>();
    const splitHour = 12;

    for (let hour = 0; hour < splitHour; hour += 1) {
      runStoreHour(split, SID, hour, plan, sold);
    }
    // What the timer path already traded is recovered from the journal.
    const recovered = soldUnitsToday(split, SID, split.meta.currentGameDay);
    expect(recovered.size).toBeGreaterThan(0);

    closeDay(full);
    closeDay(split, { fromHour: splitHour });

    const fullStore = getStore(full, SID);
    const splitStore = getStore(split, SID);

    expect(splitStore.cashBalance).toBe(fullStore.cashBalance);
    expect(split.operations.length).toBe(full.operations.length);
    for (const sp of split.storeProducts) {
      const twin = full.storeProducts.find((x) => x.productId === sp.productId)!;
      expect(sp.stockQty).toBe(twin.stockQty);
    }

    // Every operation the two paths wrote must be the same, in the same order.
    const fullAdded = full.operations.slice(baseOps);
    const splitAdded = split.operations.slice(baseOps);
    expect(splitAdded.length).toBe(fullAdded.length);
    for (let i = 0; i < fullAdded.length; i += 1) {
      expect(splitAdded[i].type).toBe(fullAdded[i].type);
      expect(splitAdded[i].revenue).toBe(fullAdded[i].revenue);
      expect(splitAdded[i].cashDelta).toBe(fullAdded[i].cashDelta);
    }

    // And the split path really did not sell the morning hours a second time.
    const fullRevenue = fullAdded
      .filter((op) => op.type === 'sale' && op.status === 'posted')
      .reduce((acc, op) => acc + op.revenue, 0);
    const splitRevenue = splitAdded
      .filter((op) => op.type === 'sale' && op.status === 'posted')
      .reduce((acc, op) => acc + op.revenue, 0);
    expect(splitRevenue).toBe(fullRevenue);
    expect(baseCash).toBe(fullStore.cashBalance - fullAdded.reduce((acc, op) => acc + op.cashDelta, 0));
  });
});

describe('загрузка старых сохранений', () => {
  it('normalizeLoadedState дозаполняет новые поля и чинит выходящие за границы значения', () => {
    const s = toShopStage();

    // Simulate a save written before reputation, staff and closures existed.
    const legacy = structuredClone(s) as unknown as Record<string, unknown>;
    const legacyMeta = (legacy.meta as Record<string, unknown>);
    delete legacyMeta.underageCloseDays;
    const legacyStore = (legacy.stores as Record<string, unknown>[])[0];
    delete legacyStore.reputation;
    delete legacyStore.closedUntilDay;
    delete legacyStore.staff;

    const restored = normalizeLoadedState(legacy as unknown as GameState);
    const restoredStore = getStore(restored, SID);

    expect(restored.meta.underageCloseDays).toBe(DEFAULT_UNDERAGE_CLOSE_DAYS);
    expect(restoredStore.reputation).toBe(REPUTATION.start);
    expect(restoredStore.staff).toEqual({ seller: false, buyer: false });
    expect(restoredStore.closedUntilDay).toBeUndefined();
  });

  it('normalizeLoadedState зажимает репутацию в 0..100 и чистит мусор в полях', () => {
    const s = createInitialState();
    const store = getStore(s, SID);
    store.reputation = 250;
    (store as unknown as Record<string, unknown>).closedUntilDay = 'завтра';
    (store as unknown as Record<string, unknown>).staff = { seller: 1 };

    normalizeLoadedState(s);

    expect(store.reputation).toBe(REPUTATION.max);
    expect(store.closedUntilDay).toBeUndefined();
    expect(store.staff).toEqual({ seller: false, buyer: false });
  });
});
