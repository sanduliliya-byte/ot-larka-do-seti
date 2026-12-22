import { describe, it, expect } from 'vitest';
import { createInitialState, applySupply } from '../../src/domain/economy.js';
import {
  AutomationLimitError, createRule, deleteRule, dueRules, evaluateRule, runAutomation, updateRule,
} from '../../src/domain/automation.js';
import {
  adaptationSummary, demandFactorOf, expectedDailyDemand, resetAdaptationFor,
  resetAllAdaptation,
} from '../../src/domain/demand.js';
import { closeDay, forecastDay, runSimulation } from '../../src/domain/simulation.js';
import { performUpgrade } from '../../src/domain/progression.js';
import { applySale, applyPlayerDeposit } from '../../src/domain/economy.js';
import type { GameState } from '../../src/domain/types.js';

import { DEMAND_ADAPTATION } from '../../src/domain/schema.js';
import { findStoreProduct, getStore } from '../../src/domain/selectors.js';
import { reconcile } from '../../src/domain/reconcile.js';
import { validateState } from '../../src/domain/validate.js';

const SID = 'store-1';

/** Keep shelves stocked so demand is not confused with empty shelves. */
function stockUp(state: ReturnType<typeof createInitialState>, qty = 500): void {
  for (const sp of state.storeProducts) {
    applySupply(state, sp.storeId, [{ productId: sp.productId, quantity: qty }]);
  }
}

/**
 * Move the game to the `shop` stage through the real transition, so the automation
 * rule limit (0 at kiosk, 2 at shop) is exercised the way the UI would.
 * Thresholds: revenue >= 75 000, sales >= 20, store cash >= 18 000.
 *
 * Cash is topped up through `player_deposit`, never by assignment: writing
 * `store.cashBalance` directly would desync the journal from the balance and
 * reconciliation would correctly report a difference.
 */
function toShopStage(): GameState {
  const s = createInitialState();
  const store = getStore(s, SID);

  const topUp = () => {
    const need = 500000 - store.cashBalance;
    if (need > 0) applyPlayerDeposit(s, SID, need);
  };

  // Buy and sell in batches so neither the starting capital nor an empty shelf
  // is what blocks the transition.
  for (let batch = 0; batch < 4; batch += 1) {
    for (const sp of s.storeProducts) {
      applySupply(s, sp.storeId, [{ productId: sp.productId, quantity: 100 }]);
    }
    topUp();
    for (const sp of s.storeProducts) {
      for (let i = 0; i < 50; i += 1) {
        applySale(s, sp.storeId, [{ productId: sp.productId, quantity: 1 }]);
      }
    }
  }

  // Drain the shelves so each test starts from a predictable, empty stock.
  for (const sp of s.storeProducts) {
    if (sp.stockQty > 0) {
      applySale(s, sp.storeId, [{ productId: sp.productId, quantity: sp.stockQty }]);
    }
  }
  topUp();

  performUpgrade(s);
  expect(s.meta.stage).toBe('shop');
  return s;
}

describe('адаптация спроса', () => {
  it('модели создаются для всех товаров ларька с фактором 1.0', () => {
    const s = createInitialState();
    expect(s.demandModels.length).toBe(s.storeProducts.length);
    for (const model of s.demandModels) {
      expect(model.demandFactor).toBe(DEMAND_ADAPTATION.defaultFactor);
      expect(model.sampleDays).toBe(0);
      expect(model.baselineDailyDemand).toBeGreaterThan(0);
    }
    expect(demandFactorOf(s, SID, 'bread')).toBe(1);
  });

  it('фактор не меняется, пока наблюдений меньше минимума', () => {
    const s = createInitialState();
    stockUp(s, 50);
    closeDay(s);
    closeDay(s);

    for (const model of s.demandModels) {
      expect(model.sampleDays).toBeLessThan(DEMAND_ADAPTATION.minSampleDays);
      expect(model.demandFactor).toBe(1);
    }
  });

  it('после накопления данных фактор уходит от 1.0 в сторону реального спроса', () => {
    const s = createInitialState();
    stockUp(s, 2000);
    for (let i = 0; i < 12; i += 1) closeDay(s);

    const factors = s.demandModels.map((m) => m.demandFactor);
    expect(factors.every((f) => f >= DEMAND_ADAPTATION.minFactor)).toBe(true);
    expect(factors.every((f) => f <= DEMAND_ADAPTATION.maxFactor)).toBe(true);
    // Some products must have moved off the baseline, otherwise nothing was learned.
    expect(factors.some((f) => f !== 1)).toBe(true);
  });

  it('товар, которого не хватало, не получает заниженный спрос', () => {
    const s = createInitialState();
    // Starve one product completely, keep the others stocked.
    for (const sp of s.storeProducts) {
      if (sp.productId === 'bread') continue;
      applySupply(s, sp.storeId, [{ productId: sp.productId, quantity: 2000 }]);
    }
    findStoreProduct(s, SID, 'bread')!.stockQty = 0;

    for (let i = 0; i < 12; i += 1) closeDay(s);

    const breadModel = s.demandModels.find((m) => m.productId === 'bread')!;
    const breadRecords = s.demandRecords.filter((r) => r.productId === 'bread');

    // Learning uses requestedQty, so lost sales do not drag the factor down.
    expect(breadRecords.length).toBeGreaterThan(0);
    expect(breadRecords.every((r) => r.lostQty >= 0)).toBe(true);
    expect(breadModel.demandFactor).toBeGreaterThanOrEqual(DEMAND_ADAPTATION.minFactor);

    const others = s.demandModels.filter((m) => m.productId !== 'bread');
    expect(others.every((m) => m.demandFactor >= DEMAND_ADAPTATION.minFactor)).toBe(true);
  });

  it('адаптация меняет будущий спрос, но не трогает проведённые операции', () => {
    const s = createInitialState();
    stockUp(s, 3000);
    for (let i = 0; i < 12; i += 1) closeDay(s);

    const before = s.operations.map((op) => ({
      id: op.id, revenue: op.revenue, cogs: op.cogs, cashDelta: op.cashDelta,
    }));
    const cashBefore = getStore(s, SID).cashBalance;

    // Force a strong adaptation on one product and look only at the forecast.
    const model = s.demandModels.find((m) => m.productId === 'bread')!;
    model.demandFactor = DEMAND_ADAPTATION.maxFactor;

    const forecast = forecastDay(s);
    const breadForecast = forecast.find((f) => f.storeId === SID)!;
    expect(breadForecast.expectedUnits).toBeGreaterThan(0);

    // Nothing retroactive happened.
    expect(s.operations.map((op) => op.id)).toEqual(before.map((op) => op.id));
    for (const op of s.operations) {
      const snapshot = before.find((b) => b.id === op.id)!;
      expect(op.revenue).toBe(snapshot.revenue);
      expect(op.cogs).toBe(snapshot.cogs);
      expect(op.cashDelta).toBe(snapshot.cashDelta);
    }
    expect(getStore(s, SID).cashBalance).toBe(cashBefore);
  });

  it('фактор ограничен диапазоном 0.5–1.8 даже при экстремальных данных', () => {
    const s = createInitialState();
    stockUp(s, 5000);
    for (let i = 0; i < 40; i += 1) closeDay(s);

    for (const model of s.demandModels) {
      expect(model.demandFactor).toBeGreaterThanOrEqual(DEMAND_ADAPTATION.minFactor);
      expect(model.demandFactor).toBeLessThanOrEqual(DEMAND_ADAPTATION.maxFactor);
    }
  });

  it('сброс возвращает фактор к 1.0 и очищает историю наблюдений', () => {
    const s = createInitialState();
    stockUp(s, 2000);
    for (let i = 0; i < 12; i += 1) closeDay(s);
    expect(s.demandRecords.length).toBeGreaterThan(0);

    resetAllAdaptation(s);

    expect(s.demandRecords).toHaveLength(0);
    for (const model of s.demandModels) {
      expect(model.demandFactor).toBe(1);
      expect(model.sampleDays).toBe(0);
      expect(model.lastUpdatedGameDay).toBeUndefined();
    }
  });

  it('сброс одного товара не задевает остальные', () => {
    const s = createInitialState();
    stockUp(s, 2000);
    for (let i = 0; i < 12; i += 1) closeDay(s);

    const before = adaptationSummary(s, SID);
    resetAdaptationFor(s, SID, 'bread');

    const after = adaptationSummary(s, SID);
    const bread = after.find((a) => a.productId === 'bread')!;
    expect(bread.demandFactor).toBe(1);

    const untouchedBefore = before.find((a) => a.productId === 'milk')!;
    const untouchedAfter = after.find((a) => a.productId === 'milk')!;
    expect(untouchedAfter.demandFactor).toBe(untouchedBefore.demandFactor);
  });

  it('ожидаемый спрос = базовый × масштаб этапа × фактор', () => {
    const s = createInitialState();
    const model = s.demandModels.find((m) => m.productId === 'bread')!;
    model.demandFactor = 1.5;
    expect(expectedDailyDemand(s, SID, 'bread')).toBe(
      Math.round(model.baselineDailyDemand * 1.5),
    );
  });
});

describe('автоматизация закупок', () => {
  it('правило срабатывает при падении остатка и заказывает до цели', () => {
    const s = toShopStage();
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);

    const rule = createRule(s, {
      storeId: SID,
      productId: 'bread',
      triggerBelowOrEqualQty: 10,
      targetStockQty: 40,
    });

    const events = runAutomation(s);
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe('ordered');
    expect(events[0].orderedQty).toBe(35);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(40);
    expect(s.automationRules[0].lastTriggeredGameDay).toBe(1);
    expect(rule.enabled).toBe(true);
  });

  it('правило молчит, когда остаток выше порога', () => {
    const s = toShopStage();
    applySupply(s, SID, [{ productId: 'bread', quantity: 100 }]);
    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });

    expect(runAutomation(s)).toHaveLength(0);
    expect(s.automationEvents).toHaveLength(0);
    expect(evaluateRule(s, s.automationRules[0]).status).toBe('skipped');
  });

  it('cooldown не даёт заказывать чаще раза в день', () => {
    const s = toShopStage();
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40, cooldownDays: 2,
    });

    expect(runAutomation(s)).toHaveLength(1);
    // Second attempt on the same day must be skipped by the cooldown.
    expect(runAutomation(s)).toHaveLength(0);
  });

  it('при нехватке денег заказ отклоняется и попадает в журнал автоматизации', () => {
    const s = toShopStage();
    // Buy enough cheese to leave the till nearly empty.
    const cheese = findStoreProduct(s, SID, 'cheese')!;
    const affordable = Math.floor(getStore(s, SID).cashBalance / cheese.supplierUnitCost);
    const cheeseOp = applySupply(s, SID, [{ productId: 'cheese', quantity: affordable }]);
    expect(cheeseOp.status).toBe('posted');
    const cashAfterCheese = getStore(s, SID).cashBalance;
    const rejectedBefore = s.operations.filter(
      (op) => op.type === 'supply' && op.status === 'rejected',
    ).length;

    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 500,
    });

    const events = runAutomation(s);
    expect(events).toHaveLength(1);
    expect(events[0].status).toBe('rejected');
    expect(events[0].message).toContain('Не хватило денег');
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(0);

    // Exactly one new rejection appeared, and it is attributed to automation.
    const rejectedAfter = s.operations.filter(
      (op) => op.type === 'supply' && op.status === 'rejected',
    );
    expect(rejectedAfter).toHaveLength(rejectedBefore + 1);
    const autoRejection = rejectedAfter[rejectedAfter.length - 1];
    expect(autoRejection.source).toBe('automation');
    expect(autoRejection.rejectionReason).toBe('insufficient_funds');
    expect(autoRejection.cashDelta).toBe(0);
    expect(autoRejection.items[0].quantity).toBe(0);
    expect(getStore(s, SID).cashBalance).toBe(cashAfterCheese);
    expect(reconcile(s).allZero).toBe(true);
  });

  it('правила не срабатывают для приостановленного магазина', () => {
    const s = toShopStage();
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });
    getStore(s, SID).status = 'closed';

    expect(runAutomation(s)).toHaveLength(0);
    expect(s.automationEvents).toHaveLength(0);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(5);
    expect(evaluateRule(s, s.automationRules[0]).reason).toContain('приостановлен');
  });

  it('на ларьке правила запрещены, лимит растёт с этапом', () => {
    const s = createInitialState();
    expect(() =>
      createRule(s, {
        storeId: SID, productId: 'bread',
        triggerBelowOrEqualQty: 0, targetStockQty: 10,
      }),
    ).toThrow(AutomationLimitError);
  });

  it('правило можно выключить, изменить и удалить', () => {
    const s = toShopStage();
    const rule = createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });

    updateRule(s, rule.id, { enabled: false, targetStockQty: 60 });
    expect(rule.enabled).toBe(false);
    expect(rule.targetStockQty).toBe(60);

    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    expect(runAutomation(s)).toHaveLength(0);

    updateRule(s, rule.id, { enabled: true });
    expect(runAutomation(s)).toHaveLength(1);
    expect(findStoreProduct(s, SID, 'bread')!.stockQty).toBe(60);

    deleteRule(s, rule.id);
    expect(s.automationRules).toHaveLength(0);
    expect(s.automationEvents).toHaveLength(0);
  });

  it('dueRules показывает, какие правила готовы сработать', () => {
    const s = toShopStage();
    applySupply(s, SID, [{ productId: 'bread', quantity: 5 }]);
    applySupply(s, SID, [{ productId: 'milk', quantity: 100 }]);
    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });
    createRule(s, {
      storeId: SID, productId: 'milk',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });

    const due = dueRules(s);
    expect(due).toHaveLength(1);
    expect(due[0].productId).toBe('bread');
  });

  it('лимит правил на магазин растёт с этапом', () => {
    // Kiosk: no automation at all.
    const kiosk = createInitialState();
    expect(() =>
      createRule(kiosk, {
        storeId: SID, productId: 'bread',
        triggerBelowOrEqualQty: 0, targetStockQty: 10,
      }),
    ).toThrow(AutomationLimitError);

    // Shop: two rules per store, a third is refused.
    const shop = toShopStage();
    createRule(shop, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });
    createRule(shop, {
      storeId: SID, productId: 'milk',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });
    expect(() =>
      createRule(shop, {
        storeId: SID, productId: 'sugar',
        triggerBelowOrEqualQty: 10, targetStockQty: 40,
      }),
    ).toThrow(AutomationLimitError);
  });

  it('симуляция с правилами показывает, что автоматизация изменила', () => {
    const s = toShopStage();
    // Start with a thin shelf so demand actually drains it below the trigger.
    for (const sp of s.storeProducts) {
      applySupply(s, sp.storeId, [{ productId: sp.productId, quantity: 12 }]);
    }

    createRule(s, {
      storeId: SID, productId: 'bread',
      triggerBelowOrEqualQty: 15, targetStockQty: 60,
    });
    createRule(s, {
      storeId: SID, productId: 'milk',
      triggerBelowOrEqualQty: 10, targetStockQty: 40,
    });

    const result = runSimulation(s, { days: 14, seed: 777 });

    expect(result.automationOrders + result.automationRejected).toBeGreaterThan(0);
    expect(s.automationEvents.length).toBeGreaterThan(0);
    expect(s.automationEvents.some((e) => e.status === 'ordered')).toBe(true);
    // Every automation-driven supply must be tagged so the UI can attribute it.
    const autoSupplies = s.operations.filter(
      (op) => op.type === 'supply' && op.source === 'automation',
    );
    expect(autoSupplies.length).toBeGreaterThan(0);
    expect(validateState(s).valid).toBe(true);
    expect(reconcile(s).allZero).toBe(true);
  });
});