// Game store: the single bridge between Vue components and the domain layer.
//
// Rules this store follows:
//   - it never reimplements economics; every mutation calls a domain function
//   - every mutation is persisted, and the save status is exposed to the UI
//   - `lastError` surfaces domain rejections instead of swallowing them, so the
//     player always sees why an action did not happen
//
// The clock lives here rather than in the domain: the domain knows what an hour of
// trading does, but only the store knows that an hour is 60 real seconds.

import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import type {
  AutomationEvent, AutomationRule, CustomerKind, CustomerVisit, GameState, Id, Money,
  Operation, StaffRole, StaffTier,
} from '../domain/types.js';
import type { DayReport } from '../domain/simulation.js';
import {
  createInitialState, applySupply, applyWithdraw, applyPlayerDeposit,
  applyLiquidation, applySetSecurity, applySetStaff,
} from '../domain/economy.js';
import {
  canHireStaff, staffDailyWages, staffInfo, staffTierOptions, type StaffTierOption,
} from '../domain/staff.js';
import { trafficFactorOf } from '../domain/demand.js';
import { checkProgression, performOpening, performUpgrade } from '../domain/progression.js';
import {
  closeDay, forecastDay, hourTrafficProfile, planDay, runStoreHour, type DayPlan,
} from '../domain/simulation.js';
import { goalDescription, goalStatus, judgeGoal, netWorth } from '../domain/goal.js';
import {
  adaptationSummary, expectedDailyDemand, refreshCustomerBases, resetAdaptationFor,
  resetAllAdaptation,
} from '../domain/demand.js';
import {
  createRule, deleteRule, dueRules, evaluateRule, runAutomation, updateRule,
} from '../domain/automation.js';
import { dailySeries, ownerMoney, summarize } from '../domain/finance.js';
import { reconcile } from '../domain/reconcile.js';
import { normalizeLoadedState, validateState } from '../domain/validate.js';
import { randomSeed } from '../domain/rng.js';
import {
  findStoreProduct, fullCatalogue, getStore, inventoryValue, isLiquidation,
  postedOperations, storeCatalogue, totalCash, totalStockQty,
} from '../domain/selectors.js';
import { HOURS_PER_DAY, STAGE_CONFIG, STAGE_ORDER } from '../domain/schema.js';
import { GameRepository } from '../storage/repository.js';
import { useSettingsStore } from './settings.js';

export type ScreenId =
  | 'dashboard' | 'inventory' | 'operations' | 'finance'
  | 'automation' | 'staff' | 'adaptation' | 'progression' | 'reconcile'
  | 'goal' | 'tutorial' | 'settings';

/** 'menu' is the title screen shown before a run starts; 'game' is the play view. */
export type AppScreen = 'menu' | 'game';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export const useGameStore = defineStore('game', () => {
  // The domain mutates GameState in place, so it must stay a reactive proxy:
  // a shallowRef would let commands change the data while the UI keeps showing
  // the old numbers. Deep reactivity is what keeps projections in sync.
  const state = ref<GameState>(createInitialState());
  const ready = ref(false);
  const lastError = ref<string | null>(null);
  const toasts = ref<Toast[]>([]);
  const saveStatus = ref<GameRepository['getStatus'] extends () => infer S ? S : never>({
    status: 'idle', savedAt: null, error: null,
  });

  const appScreen = ref<AppScreen>('menu');
  const activeScreen = ref<ScreenId>('dashboard');
  const selectedStoreId = ref<Id | null>(null);

  /** True when a save exists, so the menu can offer "Продолжить". */
  const hasSave = ref(false);
  /** Last day report, kept for the "day closed" summary card. */
  const lastReport = ref<DayReport | null>(null);

  let repo: GameRepository | null = null;
  let toastSeq = 0;
  let clockTimer: ReturnType<typeof setInterval> | null = null;

  /**
   * The day's plan, cached per game day.
   *
   * A plan is derived from the demand models, which only change when a day closes,
   * so caching it for the duration of a day is safe and saves rebuilding 24 hours'
   * worth of weights on every tick.
   */
  let planCache: { gameDay: number; plans: Map<Id, DayPlan> } | null = null;

  // --- lifecycle ---

  async function init(): Promise<void> {
    repo = await GameRepository.create();
    saveStatus.value = repo.getStatus();
    hasSave.value = await repo.exists();

    const saved = await repo.load();
    if (saved) {
      state.value = normalizeLoadedState(saved);
      selectedStoreId.value = state.value.stores[0]?.id ?? null;
    } else {
      state.value = createInitialState();
      selectedStoreId.value = state.value.stores[0]?.id ?? null;
    }
    ready.value = true;
  }

  /** Start a fresh run from the title screen. */
  async function newGame(adultContent = false): Promise<void> {
    const settings = useSettingsStore();
    state.value = createInitialState(adultContent);
    state.value.meta.underageCloseDays = settings.underageCloseDays;
    state.value.meta.footfallScale = settings.trafficScale;
    // A fresh seed per run, so two runs do not play out the same day by day.
    state.value.meta.simulationSeed = randomSeed();
    selectedStoreId.value = state.value.stores[0]?.id ?? null;
    planCache = null;
    lastVisits.value = null;
    lastReport.value = null;
    appScreen.value = 'game';
    activeScreen.value = 'dashboard';
    if (repo) {
      await repo.clear();
      await repo.commit(state.value);
      saveStatus.value = repo.getStatus();
      hasSave.value = true;
    }
    syncClock();
  }

  /** Load the saved run and enter the play view. */
  async function continueGame(): Promise<boolean> {
    if (!repo) return false;
    const saved = await repo.load();
    if (!saved) {
      pushToast('Сохранение не найдено', 'warning');
      return false;
    }
    const settings = useSettingsStore();
    state.value = normalizeLoadedState(saved);
    // The street setting belongs to the browser, so a loaded run follows it.
    state.value.meta.footfallScale = settings.trafficScale;
    refreshCustomerBases(state.value);
    selectedStoreId.value = state.value.stores[0]?.id ?? null;
    planCache = null;
    lastVisits.value = null;
    appScreen.value = 'game';
    activeScreen.value = 'dashboard';
    pushToast(`Продолжаем с дня ${state.value.meta.currentGameDay}`, 'info');
    syncClock();
    return true;
  }

  /**
   * Show the title screen. The clock stops and the in-game tab resets to the
   * dashboard, so the menu always opens on the menu itself, never on a sub-screen
   * (such as the tutorial) that happened to be open before.
   */
  function openMenu(): void {
    pauseClock();
    activeScreen.value = 'dashboard';
    appScreen.value = 'menu';
  }

  /** Show a screen from the title menu (tutorial, settings). */
  function openMenuScreen(screen: ScreenId): void {
    pauseClock();
    activeScreen.value = screen;
    appScreen.value = 'menu';
  }

  /**
   * Enter the play view on a given screen. Used by the tutorial's "let's play"
   * button, which must switch from the menu to the game rather than merely change
   * the menu's own screen.
   */
  function enterGame(screen: ScreenId = 'dashboard'): void {
    activeScreen.value = screen;
    appScreen.value = 'game';
    syncClock();
  }

  async function commit(): Promise<void> {
    if (!repo) return;
    await repo.commit(state.value);
    saveStatus.value = repo.getStatus();
  }

  /**
   * Run a domain command, persist, and report failures to the player.
   * `fn` may return an Operation (whose rejection note becomes the error message)
   * or anything else, in which case only a thrown error is reported.
   */
  async function act(label: string, fn: () => unknown): Promise<boolean> {
    lastError.value = null;
    try {
      const result = fn();
      await commit();
      if (label) pushToast(label, 'success');

      if (result && typeof result === 'object' && 'status' in result) {
        const op = result as Operation;
        if (op.status === 'rejected') throw new Error(op.note ?? 'Операция отклонена');
      }
      return true;
    } catch (error) {
      lastError.value = error instanceof Error ? error.message : 'Неизвестная ошибка';
      pushToast(lastError.value, 'error');
      return false;
    }
  }

  function pushToast(message: string, kind: Toast['kind']): void {
    toastSeq += 1;
    toasts.value.push({ id: toastSeq, kind, message });
    if (toasts.value.length > 4) toasts.value.shift();
  }

  function dismissToast(id: number): void {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  // --- projections ---

  const currentStore = computed(() => {
    if (selectedStoreId.value) {
      const found = state.value.stores.find((s) => s.id === selectedStoreId.value);
      if (found) return found;
    }
    return state.value.stores[0] ?? null;
  });

  const stage = computed(() => state.value.meta.stage);
  const stageConfig = computed(() => STAGE_CONFIG[state.value.meta.stage]);
  const stageIndex = computed(() => STAGE_ORDER.indexOf(state.value.meta.stage));
  const gameDay = computed(() => state.value.meta.currentGameDay);
  const gameHour = computed(() => state.value.meta.currentHour);
  const networkCash = computed(() => totalCash(state.value));
  const networkInventory = computed(() => inventoryValue(state.value));
  const networkStock = computed(() => totalStockQty(state.value));
  const worth = computed(() => netWorth(state.value));

  const wallet = computed(() => ownerMoney(state.value));
  const progression = computed(() => checkProgression(state.value, currentStore.value?.id));
  const forecast = computed(() => forecastDay(state.value));
  const validation = computed(() => validateState(state.value));
  const reconciliation = computed(() => reconcile(state.value));
  const goal = computed(() => goalStatus(state.value));
  const goalText = computed(() => goalDescription());

  const financeToday = computed(() => summarize(state.value, { dayFrom: gameDay.value - 1, dayTo: gameDay.value }));
  const financeAll = computed(() => summarize(state.value));
  const series = computed(() => dailySeries(state.value));

  /** Finance for an arbitrary period. Aggregation stays in the domain layer. */
  function financeRange(dayFrom: number, dayTo: number) {
    return summarize(state.value, { dayFrom, dayTo });
  }
  const adaptation = computed(() =>
    currentStore.value ? adaptationSummary(state.value, currentStore.value.id) : [],
  );
  const readyRules = computed(() => dueRules(state.value));
  const ruleLimit = computed(() => stageConfig.value.maxAutoRulesPerStore);

  const catalogue = computed(() => fullCatalogue());
  const lockedCatalogue = computed(() =>
    fullCatalogue().filter(
      (p) => STAGE_ORDER.indexOf(p.availableFromStage) > stageIndex.value,
    ),
  );

  /** Expected footfall per hour for the selected store, 0..23. */
  const traffic = computed(() =>
    currentStore.value ? hourTrafficProfile(state.value, currentStore.value.id) : [],
  );

  /** Theft parameters for the selected store, so the UI can explain the numbers. */
  const theftInfo = computed(() => {
    const cfg = stageConfig.value;
    const store = currentStore.value;
    const base = cfg.theftRate;
    const prevented = store?.hasSecurity ? cfg.securityReduction : 0;
    return {
      baseRate: base,
      preventedRate: prevented,
      effectiveRate: base * (1 - prevented),
      hasSecurity: store?.hasSecurity ?? false,
      wage: cfg.securityCost,
      available: cfg.securityCost > 0,
    };
  });

  /**
   * Customer mood for the selected store. `factor` is the share of the crowd that
   * still shows up: 1 at full reputation, 0.35 at rock bottom.
   */
  const reputationInfo = computed(() => {
    const store = currentStore.value;
    const value = store ? store.reputation : 100;
    return {
      value,
      factor: store ? trafficFactorOf(store) : 1,
      /** 0..100 percent of the full crowd. */
      percent: Math.round((store ? trafficFactorOf(store) : 1) * 100),
    };
  });

  /**
   * The people walking in during the current hour: the day's crowd list sliced at
   * this hour's offset. Rebuilt from the same plan the simulation uses, so the scene
   * shows exactly the kinds of shoppers who are actually buying right now.
   */
  const hourCrowd = computed<CustomerKind[]>(() => {
    const target = currentStore.value;
    if (!target || target.status !== 'active') return [];
    const plan = ensurePlans().get(target.id);
    if (!plan) return [];
    let offset = 0;
    for (let h = 0; h < gameHour.value; h += 1) offset += plan.customersByHour[h] ?? 0;
    const count = plan.customersByHour[gameHour.value] ?? 0;
    return plan.crowd.slice(offset, offset + count);
  });

  /**
   * Visitors of the last hour that has already traded, with how each visit ended.
   * The scene draws these, so every shopper carries the face of their real outcome:
   * bought everything, bought part of it, found nothing, or just walked past.
   */
  const lastVisits = ref<{
    storeId: Id;
    day: number;
    hour: number;
    visits: CustomerVisit[];
  } | null>(null);

  /** The last hour's visitors, but only for the store that is on screen now. */
  const hourVisits = computed<CustomerVisit[] | null>(() => {
    const data = lastVisits.value;
    const target = currentStore.value;
    if (!data || !target || data.storeId !== target.id) return null;
    return data.visits;
  });

  /** Staff at the selected store, with ratings and the wages they actually cost. */
  const staffList = computed(() =>
    currentStore.value ? staffInfo(state.value, currentStore.value.id) : [],
  );

  /** Hiring bands for the dialog, per role. */
  function tierOptions(role: StaffRole): StaffTierOption[] {
    return staffTierOptions(state.value, role);
  }

  const staffWages = computed(() =>
    currentStore.value ? staffDailyWages(state.value, currentStore.value.id) : 0,
  );
  const hiringAvailable = computed(() => canHireStaff(state.value));

  /** Stock already sold today, per product. Rebuilt from the journal, not cached. */
  const soldToday = computed(() => {
    const map = new Map<Id, number>();
    const day = state.value.meta.currentGameDay;
    for (const op of state.value.operations) {
      if (op.gameDay !== day || op.type !== 'sale' || op.status !== 'posted') continue;
      for (const item of op.items) {
        map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
      }
    }
    return map;
  });

  function assortment(storeId: Id) {
    return storeCatalogue(state.value, storeId).map((product) => {
      const sp = findStoreProduct(state.value, storeId, product.id)!;
      const expected = expectedDailyDemand(state.value, storeId, product.id);
      return {
        product,
        sp,
        expected,
        /** Cover in days at the current expected demand. */
        daysOfCover: expected > 0 ? Math.round((sp.stockQty / expected) * 10) / 10 : null,
        margin: sp.salePrice - sp.supplierUnitCost,
        marginPercent: sp.salePrice > 0
          ? Math.round(((sp.salePrice - sp.supplierUnitCost) / sp.salePrice) * 100)
          : 0,
        stockValue: sp.inventoryValue,
        low: sp.stockQty <= expected,
      };
    });
  }

  function storeOperations(storeId?: Id): Operation[] {
    return postedOperations(state.value, storeId).slice().reverse();
  }

  function storeAllOperations(storeId?: Id): Operation[] {
    return state.value.operations
      .filter((op) => storeId === undefined || op.storeId === storeId)
      .slice()
      .reverse();
  }

  function automationEvents(storeId?: Id): AutomationEvent[] {
    return state.value.automationEvents
      .filter((e) => storeId === undefined || e.storeId === storeId)
      .slice()
      .reverse();
  }

  function rulesFor(storeId?: Id): AutomationRule[] {
    return state.value.automationRules.filter((r) => storeId === undefined || r.storeId === storeId);
  }

  function ruleEvaluation(rule: AutomationRule) {
    return evaluateRule(state.value, rule);
  }

  // --- the clock ---

  function ensurePlans(): Map<Id, DayPlan> {
    const day = state.value.meta.currentGameDay;
    if (!planCache || planCache.gameDay !== day) {
      const plans = new Map<Id, DayPlan>();
      for (const store of state.value.stores) plans.set(store.id, planDay(state.value, store.id));
      planCache = { gameDay: day, plans };
    }
    return planCache.plans;
  }

  function clearPlanCache(): void {
    planCache = null;
  }

  /**
   * Advance the clock by one in-game hour.
   *
   * At the end of hour 23 the whole day is closed: demand is recorded, automation
   * fires, bills are charged and the season is judged if its deadline has passed.
   */
  async function tickHour(): Promise<void> {
    if (appScreen.value !== 'game') return;

    const plans = ensurePlans();
    const hour = state.value.meta.currentHour;
    const sold = soldToday.value;
    let revenue = 0;
    let theftValue = 0;
    let finePaid = 0;
    let finedStoreName = '';

    for (const store of state.value.stores) {
      const plan = plans.get(store.id);
      if (!plan) continue;
      const result = runStoreHour(state.value, store.id, hour, plan, sold);
      if (store.id === currentStore.value?.id && result.visits.length > 0) {
        lastVisits.value = {
          storeId: store.id,
          day: state.value.meta.currentGameDay,
          hour,
          visits: result.visits,
        };
      }
      revenue += result.revenue;
      theftValue += result.theftValue;
      if (result.closedByFine) {
        finePaid += result.finePaid;
        finedStoreName = store.name;
      }
    }

    if (finePaid > 0 || finedStoreName) {
      pushToast(
        `Штраф за продажу несовершеннолетнему: ${finePaid} ₽. ` +
          `«${finedStoreName}» закрыт на ${state.value.meta.underageCloseDays} дн.`,
        'error',
      );
    }

    state.value.meta.updatedAt = new Date().toISOString();

    if (hour + 1 < HOURS_PER_DAY) {
      state.value.meta.currentHour = hour + 1;
      await commit();
      return;
    }

    // Hour 23 is done: every hour has already traded, so the day closes with no
    // hours left to run. Passing the count avoids selling the same day twice.
    await closeCurrentDay(true, HOURS_PER_DAY);
  }

  /**
   * Close the day immediately. Used by the timer at the end of hour 23 and by the
   * "закрыть день" button, which lets the player end the day early.
   *
   * `fromHour` is the first hour still to trade: hours before it were already run by
   * the hourly timer and must not be sold again.
   */
  async function closeCurrentDay(fromClock = false, fromHour?: number): Promise<boolean> {
    lastError.value = null;
    try {
      const startHour = fromHour ?? state.value.meta.currentHour;
      const dayBefore = state.value.meta.currentGameDay;
      const { reports, visits } = closeDay(state.value, { fromHour: startHour });
      clearPlanCache();

      // Remember the visitors of the last traded hour, so the scene keeps showing
      // real faces instead of an empty street once the day is closed.
      const target = currentStore.value;
      const mine = visits.filter((entry) => entry.storeId === target?.id);
      const lastHour = mine[mine.length - 1];
      if (lastHour) {
        lastVisits.value = {
          storeId: lastHour.storeId,
          day: dayBefore,
          hour: lastHour.hour,
          visits: lastHour.visits,
        };
      }

      const total = reports.reduce(
        (acc, r) =>
          acc +
          r.electricityPaid +
          r.rentPaid +
          r.securityPaid +
          r.staffWages +
          r.finePaid,
        0,
      );
      const revenue = reports.reduce((acc, r) => acc + r.revenue, 0);
      const theft = reports.reduce((acc, r) => acc + r.theftValue, 0);
      const fine = reports.reduce((acc, r) => acc + r.finePaid, 0);
      const suspended = reports.filter((r) => r.suspended);
      const fined = reports.filter((r) => r.closedByFine);

      lastReport.value = reports[0] ?? null;

      if (fined.length > 0) {
        pushToast(
          `Штраф за продажу несовершеннолетнему: списано ${fine} ₽, ` +
            `«${fined[0].storeName}» закрыт на ${state.value.meta.underageCloseDays} дн.`,
          'error',
        );
      } else if (suspended.length > 0) {
        pushToast(
          `Магазин «${suspended[0].storeName}» приостановлен: не хватило на аренду`,
          'warning',
        );
      } else if (revenue > 0) {
        pushToast(
          `День закрыт. Выручка ${revenue} ₽` +
            (theft > 0 ? `, кражи на ${theft} ₽` : '') +
            (total > 0 ? `, расходы ${total} ₽` : ''),
          'success',
        );
      } else if (!fromClock) {
        pushToast('День закрыт без продаж: проверьте наличие товара', 'info');
      }

      const verdict = judgeGoal(state.value);
      if (verdict) {
        pushToast(verdict.message, verdict.outcome === 'win' ? 'success' : 'error');
      }

      await commit();
      return true;
    } catch (error) {
      lastError.value = error instanceof Error ? error.message : 'Ошибка закрытия дня';
      pushToast(lastError.value, 'error');
      return false;
    }
  }

  function pauseClock(): void {
    if (clockTimer !== null) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  /**
   * (Re)start the hourly clock from the current settings.
   *
   * Restarting on every settings change is simpler and cheaper than trying to patch
   * an existing interval; an hour is tens of seconds, so a restart is invisible.
   */
  function syncClock(): void {
    pauseClock();
    const settings = useSettingsStore();
    if (appScreen.value !== 'game' || !settings.running) return;

    clockTimer = setInterval(() => {
      void tickHour();
    }, settings.hourMs);
  }

  const clockRunning = computed(() => clockTimer !== null);

  // --- commands ---

  async function supply(storeId: Id, productId: Id, quantity: number): Promise<boolean> {
    return act('', () => {
      const op = applySupply(state.value, storeId, [{ productId, quantity }], { source: 'player' });
      if (op.status === 'rejected') throw new Error(op.note ?? 'Поставка отклонена');
      runAutomation(state.value);
      return op;
    });
  }

  async function supplyMany(storeId: Id, lines: Array<{ productId: Id; quantity: number }>): Promise<boolean> {
    return act('', () => {
      const op = applySupply(state.value, storeId, lines, { source: 'player' });
      if (op.status === 'rejected') throw new Error(op.note ?? 'Поставка отклонена');
      runAutomation(state.value);
      return op;
    });
  }

  async function liquidate(storeId: Id, productId: Id, quantity: number): Promise<boolean> {
    return act('Распродажа остатков проведена', () => {
      const op = applyLiquidation(state.value, storeId, [{ productId, quantity }]);
      if (op.status === 'rejected') throw new Error(op.note ?? 'Распродажа отклонена');
      return op;
    });
  }

  async function withdraw(amount: Money): Promise<boolean> {
    const store = currentStore.value;
    if (!store) return false;
    return act('', () => {
      const op = applyWithdraw(state.value, store.id, amount);
      if (op.status === 'rejected') throw new Error(op.note ?? 'Снятие отклонено');
      return op;
    });
  }

  async function deposit(amount: Money): Promise<boolean> {
    const store = currentStore.value;
    if (!store) return false;
    return act('', () => {
      const op = applyPlayerDeposit(state.value, store.id, amount);
      if (op.status === 'rejected') throw new Error(op.note ?? 'Пополнение отклонено');
      return op;
    });
  }

  /** Kept as the public name for "end the day now". */
  async function nextDay(): Promise<boolean> {
    return closeCurrentDay(false, state.value.meta.currentHour);
  }

  async function setSecurity(hired: boolean): Promise<boolean> {
    const store = currentStore.value;
    if (!store) return false;
    return act(
      hired ? 'Охрана нанята' : 'Охрана уволена',
      () => applySetSecurity(state.value, store.id, hired),
    );
  }

  /** Hire (with a band) or dismiss a staff member at the selected store. */
  async function setStaff(role: StaffRole, tier: StaffTier | null): Promise<boolean> {
    const store = currentStore.value;
    if (!store) return false;
    return act('', () => {
      const op = applySetStaff(state.value, store.id, role, tier);
      if (op.status === 'rejected') throw new Error(op.note ?? 'Наём отклонён');
      pushToast(op.note ?? (tier ? 'Сотрудник нанят' : 'Сотрудник уволен'), 'success');
      return op;
    });
  }

  async function addRule(input: {
    storeId: Id; productId: Id;
    triggerBelowOrEqualQty: number; targetStockQty: number;
    maxOrderQty?: Money; cooldownDays?: number;
  }): Promise<boolean> {
    return act('Правило автоматизации создано', () => createRule(state.value, input));
  }

  async function patchRule(ruleId: Id, patch: Parameters<typeof updateRule>[2]): Promise<boolean> {
    return act('Правило обновлено', () => updateRule(state.value, ruleId, patch));
  }

  async function removeRule(ruleId: Id): Promise<boolean> {
    return act('Правило удалено', () => deleteRule(state.value, ruleId));
  }

  async function runRulesNow(): Promise<number> {
    lastError.value = null;
    try {
      const events = runAutomation(state.value);
      await commit();
      if (events.length === 0) {
        pushToast('Ни одно правило не готово сработать прямо сейчас', 'info');
      } else {
        for (const e of events.slice(0, 3)) {
          pushToast(e.message, e.status === 'ordered' ? 'success' : 'warning');
        }
      }
      return events.length;
    } catch (error) {
      lastError.value = error instanceof Error ? error.message : 'Ошибка автоматизации';
      pushToast(lastError.value, 'error');
      return 0;
    }
  }

  async function upgradeStage(): Promise<boolean> {
    return act('Этап повышен', () => performUpgrade(state.value));
  }

  async function openBranch(): Promise<boolean> {
    return act('Новая точка открыта', () => performOpening(state.value));
  }

  async function resetAdaptation(storeId: Id, productId: Id): Promise<boolean> {
    return act('Адаптация сброшена для товара', () => resetAdaptationFor(state.value, storeId, productId));
  }

  async function resetAllAdaptationAction(): Promise<boolean> {
    return act('Все параметры адаптации сброшены к 1.0', () => resetAllAdaptation(state.value));
  }

  async function resetGame(): Promise<void> {
    lastError.value = null;
    pauseClock();
    const adultContent = state.value.meta.adultContent;
    state.value = createInitialState(adultContent);
    state.value.meta.underageCloseDays = useSettingsStore().underageCloseDays;
    selectedStoreId.value = state.value.stores[0].id;
    clearPlanCache();
    lastReport.value = null;
    if (repo) {
      await repo.clear();
      await repo.commit(state.value);
      saveStatus.value = repo.getStatus();
    }
    appScreen.value = 'game';
    activeScreen.value = 'dashboard';
    pushToast('Игра начата заново', 'info');
    syncClock();
  }

  function selectStore(storeId: Id): void {
    selectedStoreId.value = storeId;
  }

  function goTo(screen: ScreenId): void {
    activeScreen.value = screen;
  }

  // Keep the clock in step with the settings and with which screen is on top.
  const settings = useSettingsStore();
  watch(
    () => [settings.hourMs, settings.paused, appScreen.value] as const,
    () => syncClock(),
  );

  // The closure term lives in the save, so a settings change is copied into it.
  watch(
    () => settings.underageCloseDays,
    (days) => {
      if (state.value.meta.underageCloseDays === days) return;
      state.value.meta.underageCloseDays = days;
      void commit();
    },
  );

  // The footfall knob changes how many people walk in, so the crowd size has to be
  // recomputed right away — otherwise the scene keeps showing the old street until
  // the day closes.
  watch(
    () => settings.trafficScale,
    (scale) => {
      if (state.value.meta.footfallScale === scale) return;
      state.value.meta.footfallScale = scale;
      refreshCustomerBases(state.value);
      planCache = null;
      void commit();
    },
  );

  return {
    // state
    state, ready, lastError, toasts, saveStatus,
    appScreen, activeScreen, selectedStoreId,
    hasSave, lastReport,
    // projections
    currentStore, stage, stageConfig, stageIndex, gameDay, gameHour,
    networkCash, networkInventory, networkStock, worth,
    wallet, progression, forecast, validation, reconciliation,
    financeToday, financeAll, financeRange, series, adaptation, readyRules, ruleLimit,
    catalogue, lockedCatalogue, traffic, theftInfo, soldToday, goal, goalText,
    reputationInfo, hourCrowd, hourVisits, staffList, tierOptions, staffWages, hiringAvailable,
    // methods
    init, commit, assortment, storeOperations, storeAllOperations,
    automationEvents, rulesFor, ruleEvaluation,
    supply, supplyMany, liquidate, withdraw, deposit,
    nextDay, closeCurrentDay, tickHour, syncClock, pauseClock, clockRunning,
    newGame, continueGame, openMenu, openMenuScreen, enterGame, setSecurity, setStaff,
    addRule, patchRule, removeRule, runRulesNow,
    upgradeStage, openBranch,
    resetAdaptation, resetAllAdaptationAction, resetGame,
    selectStore, goTo, dismissToast, pushToast, getStore, isLiquidation,
  };
});