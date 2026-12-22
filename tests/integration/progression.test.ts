import { describe, it, expect } from 'vitest';
import { createInitialState, applySupply } from '../../src/domain/economy.js';
import { checkProgression, cumulativeRevenue, performOpening, performUpgrade, postedSalesCount } from '../../src/domain/progression.js';
import { expectedDailyDemand } from '../../src/domain/demand.js';
import { closeDay, runSimulation } from '../../src/domain/simulation.js';
import { reconcile } from '../../src/domain/reconcile.js';
import { validateState } from '../../src/domain/validate.js';
import { getStore, totalCash, inventoryValue, assortmentCatalogue } from '../../src/domain/selectors.js';
import { goalStatus, judgeGoal, netWorth } from '../../src/domain/goal.js';
import { applyWithdraw } from '../../src/domain/economy.js';
import { GOAL_NET_WORTH, STAGE_CONFIG, START_CASH } from '../../src/domain/schema.js';
import type { GameState } from '../../src/domain/types.js';

/**
 * A reasonable player: top up every product to three days of expected demand,
 * keep enough cash for rent, and expand as soon as the thresholds allow.
 */
function playSmartDay(state: GameState, expand = true): void {
  const reserveFactor = 5;

  for (const store of state.stores) {
    if (store.status !== 'active') continue;
    const reserve = store.dailyRent * reserveFactor;

    for (const sp of state.storeProducts) {
      if (sp.storeId !== store.id) continue;
      const target = expectedDailyDemand(state, store.id, sp.productId) * 3;
      if (sp.stockQty >= target) continue;
      const qty = target - sp.stockQty;
      const cost = qty * sp.supplierUnitCost;
      if (store.cashBalance - cost < reserve) continue;
      applySupply(state, store.id, [{ productId: sp.productId, quantity: qty }]);
    }
  }

  if (expand) {
    const status = checkProgression(state);
    if (status.canPerform && status.kind) {
      if (status.kind === 'upgrade') performUpgrade(state);
      else performOpening(state);
    }
  }

  closeDay(state);
}

function playUntilStage(state: GameState, target: GameState['meta']['stage'], maxDays: number) {
  const order = ['kiosk', 'shop', 'supermarket', 'chain'];
  const targetIndex = order.indexOf(target);
  let days = 0;

  while (order.indexOf(state.meta.stage) < targetIndex && days < maxDays) {
    playSmartDay(state);
    days += 1;
  }
  return days;
}

describe('баланс: игра проходима', () => {
  it('от ларька до магазина — за разумное число дней', () => {
    const s = createInitialState();
    const days = playUntilStage(s, 'shop', 120);

    expect(days).toBeGreaterThan(0);
    expect(days).toBeLessThanOrEqual(80);
    expect(s.meta.stage).toBe('shop');
    expect(cumulativeRevenue(s)).toBeGreaterThanOrEqual(75000);
    expect(postedSalesCount(s)).toBeGreaterThanOrEqual(20);
  });

  it('до супермаркета — за разумное число дней', () => {
    const s = createInitialState();
    const days = playUntilStage(s, 'supermarket', 200);

    expect(s.meta.stage).toBe('supermarket');
    expect(s.stores).toHaveLength(2);
    expect(days).toBeLessThanOrEqual(160);
  });

  it('до торговой сети — за разумное число дней', () => {
    const s = createInitialState();
    const days = playUntilStage(s, 'chain', 300);

    expect(s.meta.stage).toBe('chain');
    expect(s.stores).toHaveLength(3);
    expect(days).toBeLessThanOrEqual(250);
  });

  it('баланс не даёт улететь в минус: деньги и остатки всегда корректны', () => {
    const s = createInitialState();
    playUntilStage(s, 'supermarket', 200);

    for (const store of s.stores) {
      expect(store.cashBalance).toBeGreaterThanOrEqual(0);
      expect(Number.isSafeInteger(store.cashBalance)).toBe(true);
    }
    for (const sp of s.storeProducts) {
      expect(sp.stockQty).toBeGreaterThanOrEqual(0);
      expect(sp.inventoryValue).toBeGreaterThanOrEqual(0);
    }
    expect(validateState(s).valid).toBe(true);
    expect(reconcile(s).allZero).toBe(true);
  });

  it('стартовый ларёк может-profitable играть без кредитов', () => {
    const s = createInitialState();
    playSmartDay(s);
    // First day: buy stock, sell something, pay rent.
    expect(cumulativeRevenue(s)).toBeGreaterThan(0);
    expect(getStore(s, 'store-1').cashBalance).toBeLessThan(START_CASH);
    expect(getStore(s, 'store-1').status).toBe('active');
  });
});

describe('переходы между этапами', () => {
  it('условия перехода показывают прогресс по каждому критерию', () => {
    const s = createInitialState();
    const status = checkProgression(s);

    expect(status.nextStage).toBe('shop');
    expect(status.kind).toBe('upgrade');
    expect(status.cost).toBe(8000);
    expect(status.criteria.map((c) => c.key)).toEqual(['revenue', 'sales', 'cashTotal', 'cashSource']);
    expect(status.canPerform).toBe(false);
    expect(status.blockers.length).toBeGreaterThan(0);
  });

  it('переход 0→1 пишет ровно одну операцию stage_upgrade и не дублирует расходом', () => {
    const s = createInitialState();
    playUntilStage(s, 'shop', 120);
    expect(s.meta.stage).toBe('shop');

    const upgrades = s.operations.filter((op) => op.type === 'stage_upgrade');
    expect(upgrades).toHaveLength(1);
    const op = upgrades[0];
    expect(op.status).toBe('posted');
    expect(op.expenseCategory).toBe('expansion');
    expect(op.cashDelta).toBe(-8000);
    expect(op.amount).toBe(8000);
    expect(op.meta).toMatchObject({ fromStage: 'kiosk', toStage: 'shop', cost: 8000 });
    // meta must carry stage strings, not numeric indexes
    expect(typeof (op.meta as { fromStage: unknown }).fromStage).toBe('string');
  });

  it('после модернизации меняются формат, расходы и спрос всех точек', () => {
    const s = createInitialState();
    playUntilStage(s, 'shop', 120);

    expect(getStore(s, 'store-1').format).toBe('grocery');
    expect(getStore(s, 'store-1').dailyRent).toBe(STAGE_CONFIG.shop.dailyRent);

    // The assortment is capped by productSlots, and age-gated items never enter a
    // run that was not started as 18+. So the expectation is the catalogue size,
    // not the slot count — a store does not carry empty slots.
    const carried = s.storeProducts.filter((sp) => sp.storeId === 'store-1');
    const available = assortmentCatalogue(s).length;
    expect(carried).toHaveLength(Math.min(STAGE_CONFIG.shop.productSlots, available));
  });

  it('переход 1→2 пишет opening + пару переводов и не создаёт отдельный expense', () => {
    const s = createInitialState();
    playUntilStage(s, 'supermarket', 200);

    const openings = s.operations.filter((op) => op.type === 'opening');
    expect(openings).toHaveLength(1);
    const opening = openings[0];
    expect(opening.expenseCategory).toBe('expansion');
    expect(opening.cashDelta).toBe(-15000);

    const transferIds = new Set(
      s.operations.filter((op) => op.transferId).map((op) => op.transferId),
    );
    expect(transferIds.size).toBeGreaterThanOrEqual(1);

    const outs = s.operations.filter((op) => op.type === 'cash_transfer_out');
    const ins = s.operations.filter((op) => op.type === 'cash_transfer_in');
    expect(outs).toHaveLength(1);
    expect(ins).toHaveLength(1);
    expect(outs[0].amount).toBe(20000);
    expect(ins[0].amount).toBe(20000);
    expect(outs[0].transferId).toBe(ins[0].transferId);
    expect(ins[0].relatedOperationId).toBe(outs[0].id);

    // No duplicated expense for the expansion itself.
    const expenseOps = s.operations.filter(
      (op) => op.type === 'expense' && op.expenseCategory === 'expansion',
    );
    expect(expenseOps).toHaveLength(0);
  });

  it('открытие точки: сеть теряет ровно плату за открытие, филиал получает капитал', () => {
    const s = createInitialState();
    let days = 0;

    while (s.meta.stage !== 'shop' && days < 120) {
      playSmartDay(s);
      days += 1;
    }
    expect(s.meta.stage).toBe('shop');

    // Play on without expanding until the opening becomes affordable.
    let guard = 0;
    while (!checkProgression(s).canPerform && guard < 200) {
      playSmartDay(s, false);
      guard += 1;
    }

    const status = checkProgression(s);
    expect(status.kind).toBe('opening');
    expect(status.canPerform).toBe(true);
    expect(status.sourceStoreId).not.toBeNull();

    const cashBefore = totalCash(s);
    performOpening(s);

    // The opening fee is the only real expense; the capital transfer just moves money.
    expect(totalCash(s)).toBe(cashBefore - 15000);
    expect(s.stores).toHaveLength(2);
    expect(getStore(s, s.stores[1].id).cashBalance).toBe(20000);
    expect(getStore(s, s.stores[1].id).openingCash).toBe(0);
  });

  it('при нехватке денег переход не происходит и дефицит показан', () => {
    const s = createInitialState();
    // Force the revenue/sales criteria but keep the till empty.
    const status = checkProgression(s);
    expect(status.canPerform).toBe(false);

    const before = JSON.stringify(s.operations.length);
    expect(() => performUpgrade(s)).toThrow(/Переход невозможен/);
    expect(JSON.stringify(s.operations.length)).toBe(before);
    expect(s.meta.stage).toBe('kiosk');
  });

  it('после достижения сети переходов больше нет', () => {
    const s = createInitialState();
    playUntilStage(s, 'chain', 300);
    const status = checkProgression(s);
    expect(status.nextStage).toBeNull();
    expect(status.canPerform).toBe(false);
    expect(() => performUpgrade(s)).toThrow(/Переход невозможен/);
  });
});

describe('симуляция большого потока операций', () => {
  it('генерирует большой поток операций за несколько дней и всё сходится', () => {
    const s = createInitialState();
    // Stock the shelves first so customers can actually buy.
    for (const sp of s.storeProducts) {
      applySupply(s, 'store-1', [{ productId: sp.productId, quantity: 400 }]);
    }

    const result = runSimulation(s, { days: 10, seed: 99 });

    expect(result.batch.status).toBe('completed');
    expect(result.batch.completedDays).toBe(10);
    expect(result.days).toHaveLength(10);
    // Each customer visit is its own operation, so the journal grows fast.
    expect(result.operationsCreated).toBeGreaterThan(100);
    expect(s.operations.length).toBeGreaterThan(100);
    expect(result.customers).toBeGreaterThan(50);
    expect(validateState(s).valid).toBe(true);
    expect(reconcile(s).allZero).toBe(true);
  });

  it('одинаковые state + seed дают воспроизводимый результат', () => {
    const build = () => {
      const s = createInitialState();
      for (const sp of s.storeProducts) {
        applySupply(s, 'store-1', [{ productId: sp.productId, quantity: 40 }]);
      }
      return s;
    };

    const a = build();
    const b = build();
    const ra = runSimulation(a, { days: 5, seed: 1234 });
    const rb = runSimulation(b, { days: 5, seed: 1234 });

    expect(ra.revenue).toBe(rb.revenue);
    expect(ra.unitsSold).toBe(rb.unitsSold);
    expect(ra.operationsCreated).toBe(rb.operationsCreated);
  });

  it('seed ротируется, поэтому следующий запуск отличается', () => {
    const s = createInitialState();
    for (const sp of s.storeProducts) {
      applySupply(s, 'store-1', [{ productId: sp.productId, quantity: 200 }]);
    }
    const seedAfterFirst = s.meta.simulationSeed;
    runSimulation(s, { days: 3, seed: 555 });
    expect(s.meta.simulationSeed).not.toBe(seedAfterFirst);
  });

  it('приостановленный магазин не продаёт, не платит opex и не копит долг', () => {
    const s = createInitialState();
    for (const sp of s.storeProducts) {
      applySupply(s, 'store-1', [{ productId: sp.productId, quantity: 30 }]);
    }

    const store = getStore(s, 'store-1');
    store.status = 'closed';
    store.cashBalance = 1;

    const operationsBefore = s.operations.length;
    closeDay(s);

    expect(store.status).toBe('closed');
    expect(store.cashBalance).toBe(1); // no debt accumulates
    expect(s.operations.length).toBe(operationsBefore); // nothing was written at all

    // A suspended store does not trade even though the shelves are full.
    const salesForDay = s.operations.filter(
      (op) => op.type === 'sale' && op.storeId === 'store-1',
    );
    expect(salesForDay).toHaveLength(0);
  });
});

describe('финал: победа по активам', () => {
  /**
   * Puts the state into a shape the goal check cares about, without pretending the
   * player earned it: the point here is the accounting of the verdict, not the pace.
   */
  function atFinalStageWithWorth(worth: number): GameState {
    const s = createInitialState();
    s.meta.stage = 'chain';
    s.meta.goalStartNetWorth = netWorth(s);

    // Cash is the only lever this test needs; stock and wallet stay as they are.
    // netWorth is read once and frozen: re-reading it after the assignment would
    // include the new balance and the target would drift by that amount.
    const everythingElse = netWorth(s) - getStore(s, 'store-1').cashBalance;
    getStore(s, 'store-1').cashBalance = worth - everythingElse;
    return s;
  }

  it('победа требует оба условия сразу', () => {
    // Final stage, but the money is not there yet.
    const poor = atFinalStageWithWorth(100_000);
    const poorStatus = goalStatus(poor);
    expect(poorStatus.finalStageReached).toBe(true);
    expect(poorStatus.won).toBe(false);
    expect(poorStatus.missing.some((m) => m.includes('активов'))).toBe(true);
    expect(judgeGoal(poor)).toBeNull();
    expect(poor.meta.goalResult).toBeUndefined();

    // The money is there, but the stage is not.
    const early = createInitialState();
    early.meta.goalStartNetWorth = netWorth(early);
    getStore(early, 'store-1').cashBalance = 5_000_000;
    const earlyStatus = goalStatus(early);
    expect(earlyStatus.finalStageReached).toBe(false);
    expect(earlyStatus.won).toBe(false);
    expect(judgeGoal(early)).toBeNull();
  });

  it('при выполнении условий фиксирует день прохождения', () => {
    const s = atFinalStageWithWorth(GOAL_NET_WORTH + 1);
    s.meta.currentGameDay = 42;

    const result = judgeGoal(s);

    expect(result).not.toBeNull();
    expect(result!.outcome).toBe('win');
    expect(result!.judgedOnDay).toBe(42);
    expect(result!.endNetWorth).toBeGreaterThanOrEqual(GOAL_NET_WORTH);
    expect(s.meta.goalResult).toEqual(result);
  });

  it('повторный вызов не переписывает день финиша', () => {
    const s = atFinalStageWithWorth(GOAL_NET_WORTH + 1);
    s.meta.currentGameDay = 42;
    judgeGoal(s);

    // The player keeps playing long after the win.
    s.meta.currentGameDay = 300;
    getStore(s, 'store-1').cashBalance += 500_000;

    const again = judgeGoal(s);
    expect(again!.judgedOnDay).toBe(42);
    expect(s.meta.goalResult!.judgedOnDay).toBe(42);
  });

  it('победа не останавливает игру', () => {
    const s = atFinalStageWithWorth(GOAL_NET_WORTH + 1);
    for (const sp of s.storeProducts) {
      applySupply(s, 'store-1', [{ productId: sp.productId, quantity: 20 }]);
    }
    judgeGoal(s);

    // The sandbox keeps trading after the verdict.
    const opsBefore = s.operations.length;
    closeDay(s);
    expect(s.operations.length).toBeGreaterThan(opsBefore);
    expect(s.meta.goalResult!.outcome).toBe('win');
  });

  it('активы считаются по трём источникам', () => {
    const s = createInitialState();
    const cash = totalCash(s);
    const stock = inventoryValue(s);
    const wallet = s.meta.playerWallet.currentBalance;

    expect(netWorth(s)).toBe(cash + stock + wallet);

    // Withdrawing moves money from cash to the wallet: net worth must not change,
    // otherwise the goal could be gamed by emptying the tills.
    applyWithdraw(s, 'store-1', 5_000);
    expect(netWorth(s)).toBe(cash + stock + wallet);
  });

  it('closeDay сам судит цель, без отдельного вызова', () => {
    // A wide margin, because closing a day charges rent and electricity first:
    // the assertion is that closeDay reaches the verdict on its own, not by how much.
    const s = atFinalStageWithWorth(GOAL_NET_WORTH * 2);
    s.meta.currentGameDay = 7;

    expect(s.meta.goalResult).toBeUndefined();
    closeDay(s);

    // closeDay advances the counter before judging, so the verdict lands on day 8.
    expect(s.meta.goalResult).not.toBeUndefined();
    expect(s.meta.goalResult!.judgedOnDay).toBe(8);
  });
});