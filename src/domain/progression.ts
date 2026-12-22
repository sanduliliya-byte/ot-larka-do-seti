// Stage progression (SPEC section 3).
//
// Each expansion is an explicit, confirmed action that writes real operations:
//   0 -> 1  `stage_upgrade` on the existing store (kiosk becomes a grocery)
//   1 -> 2  `opening` + `cash_transfer_out` + `cash_transfer_in` (new branch)
//   2 -> 3  same shape as 1 -> 2, third branch
//
// `stage_upgrade` and `opening` are themselves the expense: no duplicate `expense`
// operation is written for them.

import type { BusinessStage, GameState, Id, Money, Operation, Store, StoreFormat } from './types.js';
import { applyCashTransfer } from './economy.js';
import { refreshCustomerBases, syncDemandModels } from './demand.js';
import { getStore, fullCatalogue, isLiquidation, totalCash } from './selectors.js';
import {
  PRODUCT_CATALOGUE, REPUTATION, STAGE_CONFIG, STAGE_ORDER, nextStage,
  progressionFor, productSeed,
} from './schema.js';

export interface ProgressCriterion {
  key: string;
  label: string;
  current: number;
  required: number;
  met: boolean;
  hint: string;
}

export interface ProgressionStatus {
  currentStage: BusinessStage;
  nextStage: BusinessStage | null;
  label: string;
  description: string | null;
  kind: 'upgrade' | 'opening' | null;
  cost: Money;
  transferAmount: Money;
  sourceStoreId: Id | null;
  criteria: ProgressCriterion[];
  canPerform: boolean;
  blockers: string[];
  unlocks: string[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function stageIndex(stage: BusinessStage): number {
  return STAGE_ORDER.indexOf(stage);
}

function writeOperation(state: GameState, op: Omit<Operation, 'id' | 'sequence' | 'createdAt' | 'gameDay'>): Operation {
  const sequence = state.nextSequence;
  state.nextSequence += 1;
  const full: Operation = {
    ...op,
    id: `op-${sequence}`,
    sequence,
    createdAt: nowIso(),
    gameDay: state.meta.currentGameDay,
  };
  state.operations.push(full);
  return full;
}

/**
 * Revenue from real customers only. Stock dumps are excluded on purpose: they are
 * loss-making and must not be a way to farm the expansion thresholds.
 */
export function cumulativeRevenue(state: GameState): number {
  return state.operations
    .filter((op) => op.status === 'posted' && op.type === 'sale' && !isLiquidation(op))
    .reduce((acc, op) => acc + op.revenue, 0);
}

export function postedSalesCount(state: GameState): number {
  return state.operations.filter(
    (op) => op.status === 'posted' && op.type === 'sale' && !isLiquidation(op),
  ).length;
}

/** Store that can fund the next expansion by default: the one holding the most cash. */
export function defaultSourceStore(state: GameState): Store {
  return [...state.stores].sort((a, b) => b.cashBalance - a.cashBalance)[0];
}

export function checkProgression(state: GameState, sourceStoreId?: Id): ProgressionStatus {
  const stage = state.meta.stage;
  const rule = progressionFor(stage);
  const to = nextStage(stage);

  if (!rule || !to) {
    return {
      currentStage: stage,
      nextStage: null,
      label: 'Максимальный этап',
      description: 'Торговая сеть — предельный формат в первой версии.',
      kind: null,
      cost: 0,
      transferAmount: 0,
      sourceStoreId: null,
      criteria: [],
      canPerform: false,
      blockers: [],
      unlocks: [],
    };
  }

  const source = sourceStoreId ? getStore(state, sourceStoreId) : defaultSourceStore(state);
  const revenue = cumulativeRevenue(state);
  const sales = postedSalesCount(state);
  const cashTotal = totalCash(state);

  const cost = rule.kind === 'upgrade' ? rule.costUpgrade : rule.costOpening + rule.openingCapital;

  const criteria: ProgressCriterion[] = [
    {
      key: 'revenue',
      label: 'Выручка за всё время',
      current: revenue,
      required: rule.minRevenue,
      met: revenue >= rule.minRevenue,
      hint: 'Сумма выручки по всем проведённым продажам сети',
    },
    {
      key: 'sales',
      label: 'Число продаж',
      current: sales,
      required: rule.minSalesCount,
      met: sales >= rule.minSalesCount,
      hint: 'Количество проведённых операций продажи',
    },
    {
      key: 'cashTotal',
      label: 'Деньги сети',
      current: cashTotal,
      required: rule.minCashTotal,
      met: cashTotal >= rule.minCashTotal,
      hint: 'Сумма остатков на счетах всех магазинов',
    },
    {
      key: 'cashSource',
      label: `Деньги в «${source.name}»`,
      current: source.cashBalance,
      required: rule.minCashSource,
      met: source.cashBalance >= rule.minCashSource,
      hint: 'На счёте точки, которая платит за расширение, должно остаться эта сумма',
    },
  ];

  const blockers: string[] = [];
  for (const c of criteria) {
    if (!c.met) blockers.push(`${c.label}: ${c.current} из ${c.required}`);
  }
  if (source.cashBalance < cost) {
    blockers.push(
      `Не хватает на оплату: нужно ${cost} ₽, в «${source.name}» ${source.cashBalance} ₽`,
    );
  }

  const fromCfg = STAGE_CONFIG[stage];
  const toCfg = STAGE_CONFIG[to];
  const unlocks: string[] = [
    `Спрос ×${toCfg.demandScale} (было ×${fromCfg.demandScale})`,
    `Аренда: ${toCfg.dailyRent} ₽/день (было ${fromCfg.dailyRent} ₽)`,
    `Электричество: от ${toCfg.electricityBase} ₽/день (было от ${fromCfg.electricityBase} ₽)`,
    `Правил автоматизации на магазин: ${toCfg.maxAutoRulesPerStore}`,
  ];

  if (toCfg.theftRate > 0) {
    unlocks.push(
      `Возможны кражи: до ${Math.round(toCfg.theftRate * 100)}% товаров` +
        (toCfg.securityCost > 0
          ? `, охрана ${toCfg.securityCost} ₽/день снижает их на ${Math.round(toCfg.securityReduction * 100)}%`
          : ''),
    );
  }

  const newProducts = fullCatalogue().filter(
    (p) =>
      stageIndex(p.availableFromStage) === stageIndex(to) &&
      (!p.adult || state.meta.adultContent === true),
  );
  if (newProducts.length > 0) {
    unlocks.push(`Новые товары: ${newProducts.map((p) => p.name).join(', ')}`);
  }
  if (rule.kind === 'opening') {
    unlocks.push(
      `Открывается точка «${toCfg.label}» с оборотным капиталом ${rule.openingCapital} ₽`,
    );
  }

  return {
    currentStage: stage,
    nextStage: to,
    label: rule.label,
    description: rule.description,
    kind: rule.kind,
    cost,
    transferAmount: rule.kind === 'opening' ? rule.openingCapital : 0,
    sourceStoreId: source.id,
    criteria,
    canPerform: blockers.length === 0,
    blockers,
    unlocks,
  };
}

/** Give a store every catalogue item unlocked at the current stage. */
function unlockStageProducts(state: GameState, storeId: Id): number {
  const maxIndex = stageIndex(state.meta.stage);
  const now = nowIso();
  let added = 0;

  for (const seed of PRODUCT_CATALOGUE) {
    if (stageIndex(seed.availableFromStage) > maxIndex) continue;
    // A run started without adult content never gains alcohol or tobacco.
    if (seed.adult === true && state.meta.adultContent !== true) continue;
    if (state.storeProducts.some((sp) => sp.storeId === storeId && sp.productId === seed.id)) continue;

    state.storeProducts.push({
      id: `sp-${storeId}-${seed.id}`,
      storeId,
      productId: seed.id,
      initialStockQty: 0,
      stockQty: 0,
      initialInventoryValue: 0,
      inventoryValue: 0,
      salePrice: seed.salePrice,
      supplierUnitCost: seed.supplierUnitCost,
      updatedAt: now,
    });
    added += 1;
  }
  return added;
}

/** Push the new stage's bills to every store and refresh the crowd size. */
function applyStageToStores(state: GameState): void {
  const cfg = STAGE_CONFIG[state.meta.stage];
  for (const store of state.stores) {
    store.dailyRent = cfg.dailyRent;
    store.electricityBase = cfg.electricityBase;
    store.electricityPerUnit = cfg.electricityPerUnit;
    // A guard hired for the old format keeps working, at the new format's wage.
  }
  refreshCustomerBases(state);
}

function createBranch(state: GameState, format: StoreFormat, name: string): Store {
  const cfg = STAGE_CONFIG[state.meta.stage];
  const store: Store = {
    id: `store-${state.stores.length + 1}`,
    name,
    format,
    status: 'active',
    createdAt: nowIso(),
    openingCash: 0,
    cashBalance: 0,
    dailyCustomerBase: 0,
    dailyRent: cfg.dailyRent,
    electricityBase: cfg.electricityBase,
    electricityPerUnit: cfg.electricityPerUnit,
    hasSecurity: false,
    reputation: REPUTATION.start,
    staff: { seller: false, buyer: false },
  };
  state.stores.push(store);
  return store;
}

/** 0 -> 1: the kiosk is modernised into a grocery store. One `stage_upgrade` op. */
export function performUpgrade(state: GameState, sourceStoreId?: Id): Operation {
  const status = checkProgression(state, sourceStoreId);
  if (!status.canPerform) {
    throw new Error(`Переход невозможен: ${status.blockers.join('; ')}`);
  }
  const rule = progressionFor(state.meta.stage)!;
  const fromId = sourceStoreId ?? status.sourceStoreId!;
  const from = getStore(state, fromId);
  const to = status.nextStage!;

  const cashBefore = from.cashBalance;
  const cost = rule.costUpgrade;
  from.cashBalance = cashBefore - cost;

  state.meta.stage = to;
  from.format = STAGE_CONFIG[to].format;
  unlockStageProducts(state, from.id);
  applyStageToStores(state);
  syncDemandModels(state);

  const op = writeOperation(state, {
    storeId: from.id,
    type: 'stage_upgrade',
    status: 'posted',
    source: 'player',
    items: [],
    stockChanges: [],
    cashBefore,
    cashDelta: -cost,
    cashAfter: from.cashBalance,
    amount: cost,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    expenseCategory: 'expansion',
    meta: { fromStage: status.currentStage, toStage: to, cost },
    note: `Модернизация: ${STAGE_CONFIG[status.currentStage].label} → ${STAGE_CONFIG[to].label}`,
  });
  state.meta.updatedAt = nowIso();
  return op;
}

/**
 * 1 -> 2 and 2 -> 3: open a branch. Three operations written together:
 * `opening` (the real expense), `cash_transfer_out`, `cash_transfer_in`.
 * Net effect on the network: cash drops by `costOpening`, the branch gains capital.
 */
export function performOpening(state: GameState, sourceStoreId?: Id): Operation[] {
  const status = checkProgression(state, sourceStoreId);
  if (!status.canPerform) {
    throw new Error(`Переход невозможен: ${status.blockers.join('; ')}`);
  }
  const rule = progressionFor(state.meta.stage)!;
  const to = status.nextStage!;
  const fromId = sourceStoreId ?? status.sourceStoreId!;
  const from = getStore(state, fromId);
  const cfg = STAGE_CONFIG[to];

  const branch = createBranch(state, cfg.format, `${cfg.label} №${state.stores.length + 1}`);

  // 1. The opening fee: a real expense on the paying store.
  const cashBefore = from.cashBalance;
  from.cashBalance = cashBefore - rule.costOpening;
  const openingOp = writeOperation(state, {
    storeId: from.id,
    type: 'opening',
    status: 'posted',
    source: 'player',
    items: [],
    stockChanges: [],
    cashBefore,
    cashDelta: -rule.costOpening,
    cashAfter: from.cashBalance,
    amount: rule.costOpening,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    expenseCategory: 'expansion',
    meta: {
      newStoreId: branch.id,
      cost: rule.costOpening,
      format: cfg.format,
      openingCapital: rule.openingCapital,
    },
    note: `Открытие точки «${branch.name}»`,
  });

  // 2-3. Working capital moves as a linked pair.
  applyCashTransfer(state, from.id, branch.id, rule.openingCapital);

  state.meta.stage = to;
  unlockStageProducts(state, branch.id);
  unlockStageProducts(state, from.id);
  applyStageToStores(state);
  syncDemandModels(state);
  state.meta.updatedAt = nowIso();

  return [openingOp];
}

/** Products a store carries, with their catalogue seeds resolved. */
export function storeAssortment(state: GameState, storeId: Id) {
  return state.storeProducts
    .filter((sp) => sp.storeId === storeId)
    .map((sp) => ({ storeProduct: sp, seed: productSeed(sp.productId)! }))
    .filter((row) => !!row.seed);
}