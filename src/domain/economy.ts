// Economic commands. Every money/stock movement goes through here and is recorded
// as an append-only Operation in the same call. Posted operations are never mutated.

import type {
  ExpenseCategory, GameState, Id, Money, Operation, OperationItem, OperationMeta,
  OperationSource, OperationType, RejectionReason, StaffRole, StaffTier, StockChange, Store,
  StoreProduct,
} from './types.js';
import {
  DEFAULT_UNDERAGE_CLOSE_DAYS,
  FOOTFALL_PER_UNIT,
  LIQUIDATION_DISCOUNT,
  REPUTATION,
  SCHEMA_VERSION,
  STAFF_CONFIG,
  STAFF_OVERPAY_PER_STAR,
  STAFF_PERFECT_RATING,
  STAFF_TIERS,
  STAGE_CONFIG,
  START_CASH,
  UNDERAGE_FINE,
  electricityCost,
  productSeed,
  type StaffTierConfig,
} from './schema.js';
import { mulberry32, randInt } from './rng.js';
import { findStoreProduct, fullCatalogue, getStore, getProduct, totalStockQty } from './selectors.js';
import { refreshCustomerBases, syncDemandModels } from './demand.js';

export interface SupplyLine {
  productId: Id;
  quantity: number;
}

export interface SaleLine {
  productId: Id;
  quantity: number;
}

export interface CommandOptions {
  source?: OperationSource;
  auto?: boolean;
  ruleId?: Id;
  batchId?: Id;
  note?: string;
  /** Simulation sales sell whatever is available; manual sales are all-or-nothing. */
  allowPartial?: boolean;
}

export interface DaySaleOutcome {
  operation: Operation | null;
  sold: Array<{ productId: Id; requested: number; sold: number; lost: number }>;
  customers: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function isMoney(v: unknown): v is Money {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function assertMoney(v: number, field: string): void {
  if (!isMoney(v)) throw new Error(`Money invariant violated in ${field}: ${v}`);
}

function nextOperation(state: GameState): { id: Id; sequence: number } {
  const sequence = state.nextSequence;
  state.nextSequence += 1;
  return { id: `op-${sequence}`, sequence };
}

function nextId(state: GameState, prefix: string): Id {
  const id = `${prefix}-${state.nextSequence}`;
  state.nextSequence += 1;
  return id;
}

interface OperationSeed {
  storeId: Id;
  type: OperationType;
  status: 'posted' | 'rejected';
  source: OperationSource;
  items?: OperationItem[];
  stockChanges?: StockChange[];
  cashBefore: Money;
  cashDelta: Money;
  cashAfter: Money;
  amount: Money;
  revenue?: Money;
  cogs?: Money;
  grossProfit?: Money;
  expenseCategory?: ExpenseCategory;
  ownerWalletDelta?: Money;
  relatedOperationId?: Id;
  transferId?: Id;
  batchId?: Id;
  rejectionReason?: RejectionReason;
  meta?: OperationMeta;
  note?: string;
}

function record(state: GameState, seed: OperationSeed): Operation {
  const { id, sequence } = nextOperation(state);
  const op: Operation = {
    id,
    sequence,
    createdAt: nowIso(),
    gameDay: state.meta.currentGameDay,
    storeId: seed.storeId,
    type: seed.type,
    status: seed.status,
    source: seed.source,
    items: seed.items ?? [],
    stockChanges: seed.stockChanges ?? [],
    cashBefore: seed.cashBefore,
    cashDelta: seed.cashDelta,
    cashAfter: seed.cashAfter,
    amount: seed.amount,
    revenue: seed.revenue ?? 0,
    cogs: seed.cogs ?? 0,
    grossProfit: seed.grossProfit ?? 0,
    expenseCategory: seed.expenseCategory,
    ownerWalletDelta: seed.ownerWalletDelta,
    relatedOperationId: seed.relatedOperationId,
    transferId: seed.transferId,
    batchId: seed.batchId,
    rejectionReason: seed.rejectionReason,
    meta: seed.meta,
    note: seed.note,
  };
  state.operations.push(op);
  return op;
}

function seedPrice(productId: Id): { salePrice: Money; supplierUnitCost: Money } {
  const seed = productSeed(productId);
  if (!seed) throw new Error(`unknown product: ${productId}`);
  return { salePrice: seed.salePrice, supplierUnitCost: seed.supplierUnitCost };
}

/**
 * Build a fresh run.
 *
 * `adultContent` is asked once, on the title screen, and decides whether alcohol and
 * tobacco are part of the catalogue at all. It is stored in the save so a reload does
 * not silently change the shelf.
 */
export function createInitialState(adultContent = false): GameState {
  const now = nowIso();
  const storeId: Id = 'store-1';
  const cfg = STAGE_CONFIG.kiosk;

  const store: Store = {
    id: storeId,
    name: 'Ларёк №1',
    format: cfg.format,
    status: 'active',
    createdAt: now,
    openingCash: START_CASH,
    cashBalance: START_CASH,
    dailyCustomerBase: 0,
    dailyRent: cfg.dailyRent,
    electricityBase: cfg.electricityBase,
    electricityPerUnit: cfg.electricityPerUnit,
    hasSecurity: false,
    reputation: REPUTATION.start,
    staff: { seller: null, buyer: null },
  };

  const products = fullCatalogue();

  // Only kiosk-unlocked items are carried at the start; later stages extend the shelf.
  // Age-gated items are dropped here, so they never enter the assortment at all.
  const startProducts = products.filter(
    (p) => p.availableFromStage === 'kiosk' && (!p.adult || adultContent),
  );

  const storeProducts: StoreProduct[] = startProducts.map((p) => {
    const { salePrice, supplierUnitCost } = seedPrice(p.id);
    return {
      id: `sp-${storeId}-${p.id}`,
      storeId,
      productId: p.id,
      initialStockQty: 0,
      stockQty: 0,
      initialInventoryValue: 0,
      inventoryValue: 0,
      salePrice,
      supplierUnitCost,
      updatedAt: now,
    };
  });

  const state: GameState = {
    meta: {
      id: 'main',
      schemaVersion: SCHEMA_VERSION,
      currentGameDay: 1,
      currentHour: 8,
      stage: 'kiosk',
      playerWallet: {
        initialBalance: 0,
        currentBalance: 0,
        totalWithdrawn: 0,
        totalDeposited: 0,
      },
      simulationSeed: 42,
      createdAt: now,
      updatedAt: now,
      adultContent,
      goalStartNetWorth: START_CASH,
      underageCloseDays: DEFAULT_UNDERAGE_CLOSE_DAYS,
      footfallScale: FOOTFALL_PER_UNIT,
    },
    stores: [store],
    products,
    storeProducts,
    operations: [],
    automationRules: [],
    automationEvents: [],
    demandModels: [],
    demandRecords: [],
    nextSequence: 1,
  };

  // Demand models and the crowd size are derived, so seed them right away.
  syncDemandModels(state);
  refreshCustomerBases(state);

  return state;
}

/** Add a catalogue item to a store's assortment (called when a stage unlocks it). */
export function unlockProductForStore(state: GameState, storeId: Id, productId: Id): StoreProduct | null {
  if (findStoreProduct(state, storeId, productId)) return null;
  const { salePrice, supplierUnitCost } = seedPrice(productId);
  const now = nowIso();
  const sp: StoreProduct = {
    id: `sp-${storeId}-${productId}`,
    storeId,
    productId,
    initialStockQty: 0,
    stockQty: 0,
    initialInventoryValue: 0,
    inventoryValue: 0,
    salePrice,
    supplierUnitCost,
    updatedAt: now,
  };
  state.storeProducts.push(sp);
  return sp;
}

/**
 * Purchase a batch. Stock and book value go up by the exact batch cost, cash goes
 * down. If the store cannot pay, the whole order is rejected and nothing moves.
 */
export function applySupply(
  state: GameState,
  storeId: Id,
  lines: SupplyLine[],
  options: CommandOptions = {},
): Operation {
  const store = getStore(state, storeId);
  const source = options.source ?? 'player';

  const normalized = normalizeLines(lines);
  // A player-facing message: this one is reachable from the UI, unlike the
  // invariant checks below, which only fire on a programming mistake.
  if (normalized.length === 0) throw new Error('В закупке нет ни одной позиции');

  let totalCost = 0;
  const resolved: Array<{ productId: Id; quantity: number; unitCost: Money; name: string }> = [];
  for (const line of normalized) {
    const sp = findStoreProduct(state, storeId, line.productId);
    if (!sp) throw new Error(`storeProduct not found: ${storeId}/${line.productId}`);
    const product = getProduct(state, line.productId);
    if (line.quantity <= 0) throw new Error(`quantity must be positive: ${line.productId}`);
    totalCost += line.quantity * sp.supplierUnitCost;
    resolved.push({
      productId: line.productId,
      quantity: line.quantity,
      unitCost: sp.supplierUnitCost,
      name: product.name,
    });
  }
  assertMoney(totalCost, 'supply.totalCost');

  const cashBefore = store.cashBalance;

  if (cashBefore < totalCost) {
    const deficit = totalCost - cashBefore;
    return record(state, {
      storeId,
      type: 'supply',
      status: 'rejected',
      source,
      items: resolved.map((r) => ({
        productId: r.productId,
        productNameSnapshot: r.name,
        quantity: 0,
        requestedQuantity: r.quantity,
        unitCost: r.unitCost,
      })),
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount: totalCost,
      rejectionReason: 'insufficient_funds',
      meta: { auto: options.auto ?? false, ruleId: options.ruleId },
      batchId: options.batchId,
      note: `Не хватило ${deficit} ₽: заказ на ${totalCost} ₽, в кассе ${cashBefore} ₽`,
    });
  }

  const stockChanges: StockChange[] = [];
  const items: OperationItem[] = [];

  for (const r of resolved) {
    const sp = findStoreProduct(state, storeId, r.productId)!;
    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;
    const addedValue = r.quantity * r.unitCost;
    assertMoney(addedValue, `supply.${r.productId}.addedValue`);

    sp.stockQty = beforeQty + r.quantity;
    sp.inventoryValue = beforeValue + addedValue;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: r.productId,
      quantityBefore: beforeQty,
      quantityDelta: r.quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });
    items.push({
      productId: r.productId,
      productNameSnapshot: r.name,
      quantity: r.quantity,
      unitCost: r.unitCost,
      lineCost: addedValue,
    });
  }

  store.cashBalance = cashBefore - totalCost;
  assertMoney(store.cashBalance, 'supply.cashAfter');

  return record(state, {
    storeId,
    type: 'supply',
    status: 'posted',
    source,
    items,
    stockChanges,
    cashBefore,
    cashDelta: -totalCost,
    cashAfter: store.cashBalance,
    amount: totalCost,
    meta: { auto: options.auto ?? false, ruleId: options.ruleId },
    batchId: options.batchId,
    note: options.note,
  });
}

/**
 * Sell a basket. COGS is proportional to the current book value of each line, and
 * the last unit of a product writes off exactly what is left, so no drift accumulates.
 */
export function applySale(
  state: GameState,
  storeId: Id,
  lines: SaleLine[],
  options: CommandOptions = {},
): Operation {
  const store = getStore(state, storeId);
  const source = options.source ?? 'player';
  const allowPartial = options.allowPartial ?? false;

  const basket = normalizeLines(lines).filter((l) => l.quantity > 0);
  if (basket.length === 0) throw new Error('В продаже нет ни одной позиции');

  const cashBefore = store.cashBalance;

  // All-or-nothing check first (manual sales).
  if (!allowPartial) {
    for (const line of basket) {
      const sp = findStoreProduct(state, storeId, line.productId);
      if (!sp) throw new Error(`storeProduct not found: ${storeId}/${line.productId}`);
      if (sp.stockQty < line.quantity) {
        const product = getProduct(state, line.productId);
        return record(state, {
          storeId,
          type: 'sale',
          status: 'rejected',
          source,
          items: basket.map((b) => ({
            productId: b.productId,
            productNameSnapshot: getProduct(state, b.productId).name,
            quantity: 0,
            requestedQuantity: b.quantity,
          })),
          cashBefore,
          cashDelta: 0,
          cashAfter: cashBefore,
          amount: 0,
          rejectionReason: 'insufficient_stock',
          meta: {},
          batchId: options.batchId,
          note: `Недостаточно товара «${product.name}»: запрошено ${line.quantity}, в наличии ${sp.stockQty}`,
        });
      }
    }
  }

  const stockChanges: StockChange[] = [];
  const items: OperationItem[] = [];
  const unmet: Array<{ productId: Id; requested: number; sold: number }> = [];
  let revenue = 0;
  let cogs = 0;

  for (const line of basket) {
    const sp = findStoreProduct(state, storeId, line.productId)!;
    const product = getProduct(state, line.productId);
    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;
    const quantity = allowPartial ? Math.min(line.quantity, beforeQty) : line.quantity;

    if (quantity <= 0) {
      unmet.push({ productId: line.productId, requested: line.quantity, sold: 0 });
      continue;
    }

    const lineCost: Money =
      quantity === beforeQty ? beforeValue : Math.round((beforeValue * quantity) / beforeQty);
    const lineRevenue = quantity * sp.salePrice;
    assertMoney(lineCost, `sale.${line.productId}.lineCost`);
    assertMoney(lineRevenue, `sale.${line.productId}.lineRevenue`);

    sp.stockQty = beforeQty - quantity;
    sp.inventoryValue = beforeValue - lineCost;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: line.productId,
      quantityBefore: beforeQty,
      quantityDelta: -quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });
    items.push({
      productId: line.productId,
      productNameSnapshot: product.name,
      quantity,
      requestedQuantity: line.quantity,
      unitPrice: sp.salePrice,
      unitCost: beforeQty > 0 ? Math.round(beforeValue / beforeQty) : 0,
      lineRevenue,
      lineCost,
      lineProfit: lineRevenue - lineCost,
    });

    revenue += lineRevenue;
    cogs += lineCost;

    if (line.quantity > quantity) {
      unmet.push({ productId: line.productId, requested: line.quantity, sold: quantity });
    }
  }

  assertMoney(revenue, 'sale.revenue');
  assertMoney(cogs, 'sale.cogs');

  // Partial mode with nothing available produces no operation at all.
  if (items.length === 0) return emptySale(state, storeId, source, basket, options);

  store.cashBalance = cashBefore + revenue;
  assertMoney(store.cashBalance, 'sale.cashAfter');

  return record(state, {
    storeId,
    type: 'sale',
    status: 'posted',
    source,
    items,
    stockChanges,
    cashBefore,
    cashDelta: revenue,
    cashAfter: store.cashBalance,
    amount: revenue,
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    meta: unmet.length > 0 ? { unmet } : {},
    batchId: options.batchId,
    note: options.note,
  });
}

function emptySale(
  state: GameState,
  storeId: Id,
  source: OperationSource,
  basket: Array<{ productId: Id; quantity: number }>,
  options: CommandOptions,
): Operation {
  const cashBefore = getStore(state, storeId).cashBalance;
  return record(state, {
    storeId,
    type: 'sale',
    status: 'rejected',
    source,
    items: basket.map((b) => ({
      productId: b.productId,
      productNameSnapshot: getProduct(state, b.productId).name,
      quantity: 0,
      requestedQuantity: b.quantity,
    })),
    cashBefore,
    cashDelta: 0,
    cashAfter: cashBefore,
    amount: 0,
    rejectionReason: 'insufficient_stock',
    meta: {
      unmet: basket.map((b) => ({ productId: b.productId, requested: b.quantity, sold: 0 })),
    },
    batchId: options.batchId,
    note: 'Нечего продавать: на складе пусто',
  });
}

/**
 * Dump stock back to the supplier for a fraction of its cost.
 *
 * Always available, including in a suspended store. Without it a dead end is final:
 * an empty till cannot pay rent, and an owner with no personal money cannot either.
 * The sale is deliberately loss-making, so this is a rescue, not a strategy.
 */
export function applyLiquidation(
  state: GameState,
  storeId: Id,
  lines: SaleLine[],
): Operation {
  const store = getStore(state, storeId);
  const basket = normalizeLines(lines).filter((l) => l.quantity > 0);
  if (basket.length === 0) throw new Error('Распродавать нечего: на полках нет товара');

  const cashBefore = store.cashBalance;

  for (const line of basket) {
    const sp = findStoreProduct(state, storeId, line.productId);
    if (!sp) throw new Error(`storeProduct not found: ${storeId}/${line.productId}`);
    if (sp.stockQty < line.quantity) {
      const product = getProduct(state, line.productId);
      return record(state, {
        storeId,
        type: 'sale',
        status: 'rejected',
        source: 'player',
        items: basket.map((b) => ({
          productId: b.productId,
          productNameSnapshot: getProduct(state, b.productId).name,
          quantity: 0,
          requestedQuantity: b.quantity,
        })),
        cashBefore,
        cashDelta: 0,
        cashAfter: cashBefore,
        amount: 0,
        rejectionReason: 'insufficient_stock',
        meta: { liquidation: true },
        note: `Недостаточно «${product.name}» для распродажи: в наличии ${sp.stockQty}`,
      });
    }
  }

  const stockChanges: StockChange[] = [];
  const items: OperationItem[] = [];
  let revenue = 0;
  let cogs = 0;

  for (const line of basket) {
    const sp = findStoreProduct(state, storeId, line.productId)!;
    const product = getProduct(state, line.productId);
    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;
    const quantity = line.quantity;
    const unitPrice = Math.round(sp.supplierUnitCost * LIQUIDATION_DISCOUNT);

    const lineCost: Money =
      quantity === beforeQty ? beforeValue : Math.round((beforeValue * quantity) / beforeQty);
    const lineRevenue = quantity * unitPrice;

    sp.stockQty = beforeQty - quantity;
    sp.inventoryValue = beforeValue - lineCost;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: line.productId,
      quantityBefore: beforeQty,
      quantityDelta: -quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });
    items.push({
      productId: line.productId,
      productNameSnapshot: product.name,
      quantity,
      unitPrice,
      unitCost: beforeQty > 0 ? Math.round(beforeValue / beforeQty) : 0,
      lineRevenue,
      lineCost,
      lineProfit: lineRevenue - lineCost,
    });

    revenue += lineRevenue;
    cogs += lineCost;
  }

  store.cashBalance = cashBefore + revenue;

  return record(state, {
    storeId,
    type: 'sale',
    status: 'posted',
    source: 'player',
    items,
    stockChanges,
    cashBefore,
    cashDelta: revenue,
    cashAfter: store.cashBalance,
    amount: revenue,
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    meta: { liquidation: true },
    note: `Распродажа остатков поставщику: ${revenue} ₽ при списании ${cogs} ₽`,
  });
}

/** Owner takes money out. Not a business expense, does not reduce profit. */
export function applyWithdraw(state: GameState, storeId: Id, amount: Money): Operation {
  const store = getStore(state, storeId);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('withdraw amount must be a positive integer');
  }
  const cashBefore = store.cashBalance;

  if (cashBefore < amount) {
    return record(state, {
      storeId,
      type: 'withdrawal',
      status: 'rejected',
      source: 'player',
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount,
      rejectionReason: 'insufficient_funds',
      meta: { amount },
      note: `В кассе только ${cashBefore} ₽`,
    });
  }

  store.cashBalance = cashBefore - amount;
  state.meta.playerWallet.currentBalance += amount;
  state.meta.playerWallet.totalWithdrawn += amount;

  return record(state, {
    storeId,
    type: 'withdrawal',
    status: 'posted',
    source: 'player',
    cashBefore,
    cashDelta: -amount,
    cashAfter: store.cashBalance,
    amount,
    ownerWalletDelta: amount,
    meta: { amount },
  });
}

/** Owner puts personal money into the store. Not revenue, does not affect profit. */
export function applyPlayerDeposit(state: GameState, storeId: Id, amount: Money): Operation {
  const store = getStore(state, storeId);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('deposit amount must be a positive integer');
  }
  const cashBefore = store.cashBalance;
  const wallet = state.meta.playerWallet;

  if (wallet.currentBalance < amount) {
    return record(state, {
      storeId,
      type: 'player_deposit',
      status: 'rejected',
      source: 'player',
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount,
      rejectionReason: 'insufficient_player_funds',
      meta: { amount },
      note: `Личных денег только ${wallet.currentBalance} ₽`,
    });
  }

  store.cashBalance = cashBefore + amount;
  wallet.currentBalance -= amount;
  wallet.totalDeposited += amount;

  return record(state, {
    storeId,
    type: 'player_deposit',
    status: 'posted',
    source: 'player',
    cashBefore,
    cashDelta: amount,
    cashAfter: store.cashBalance,
    amount,
    ownerWalletDelta: -amount,
    meta: { amount },
  });
}

/**
 * Rent, charged first and the only thing that can suspend a store. When the till
 * cannot pay, the charge is rejected with `rent_unpaid` and the store closes: no
 * debt accumulates, no sales, no further opex.
 */
export function applyRent(state: GameState, storeId: Id): Operation {
  const store = getStore(state, storeId);
  const amount = store.dailyRent;
  const cashBefore = store.cashBalance;

  if (cashBefore < amount) {
    const op = record(state, {
      storeId,
      type: 'expense',
      status: 'rejected',
      source: 'system',
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount,
      expenseCategory: 'rent',
      rejectionReason: 'rent_unpaid',
      meta: { amount },
      note: `Не хватило на аренду: нужно ${amount} ₽, в кассе ${cashBefore} ₽`,
    });
    store.status = 'closed';
    return op;
  }

  store.cashBalance = cashBefore - amount;
  store.status = 'active';

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -amount,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'rent',
    meta: { amount },
  });
}

/**
 * Electricity for the day: a fixed base plus a per-unit charge for everything on
 * the shelves. Unlike rent, running out of money here is not fatal — the charge is
 * still recorded, the store simply ends up short.
 */
export function applyElectricity(state: GameState, storeId: Id): Operation | null {
  const store = getStore(state, storeId);
  const units = totalStockQty(state, storeId);
  const amount = electricityCost(store.electricityBase, store.electricityPerUnit, units);

  // An empty store with a zero base has nothing to bill.
  if (amount <= 0) return null;

  const cashBefore = store.cashBalance;
  const paid = Math.min(cashBefore, amount);

  store.cashBalance = cashBefore - paid;

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -paid,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'utilities',
    meta: { amount },
    note:
      paid < amount
        ? `Оплата части счёта: ${paid} ₽ из ${amount} ₽ (${units} ед. на полке)`
        : `Электричество: ${amount} ₽ за ${units} ед. на полке`,
  });
}

/**
 * Guard wage. Paid daily while hired; a kiosk cannot afford one and says so.
 * The wage is a cost, the benefit is a smaller theft share.
 */
export function applySecurityWage(state: GameState, storeId: Id): Operation | null {
  const store = getStore(state, storeId);
  if (!store.hasSecurity) return null;

  const cfg = STAGE_CONFIG[state.meta.stage];
  const amount = cfg.securityCost;
  if (amount <= 0) return null;

  const cashBefore = store.cashBalance;
  const paid = Math.min(cashBefore, amount);

  store.cashBalance = cashBefore - paid;

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -paid,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'wages',
    meta: { amount },
    note: `Охрана: ${amount} ₽/день${paid < amount ? ' (оплачена частично)' : ''}`,
  });
}

/** Hire or fire the guard. Costs nothing to switch; the wage is charged daily. */
export function applySetSecurity(state: GameState, storeId: Id, hired: boolean): Operation {
  const store = getStore(state, storeId);
  const cfg = STAGE_CONFIG[state.meta.stage];

  if (cfg.securityCost <= 0) {
    throw new Error('Охрана недоступна: в этом формате кражи не бывают');
  }
  if (store.hasSecurity === hired) {
    throw new Error(hired ? 'Охрана уже нанята' : 'Охрана не нанята');
  }

  store.hasSecurity = hired;

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'player',
    cashBefore: store.cashBalance,
    cashDelta: 0,
    cashAfter: store.cashBalance,
    amount: 0,
    expenseCategory: 'wages',
    meta: { amount: 0 },
    note: hired
      ? `Охрана нанята: ${cfg.securityCost} ₽/день, кражи снижаются на ${Math.round(cfg.securityReduction * 100)}%`
      : 'Охрана уволена',
  });
}

/**
 * Fine for selling alcohol or tobacco to a child. The charge takes whatever is in the
 * till (up to UNDERAGE_FINE) and shuts the store for `underageCloseDays` days, counted
 * from the next day. The rejected/partial part is not a debt: the closure is the
 * punishment, the money is just as brutal as the till allows.
 */
export function applyUnderageFine(
  state: GameState,
  storeId: Id,
  productNameSnapshot: string,
): Operation {
  const store = getStore(state, storeId);
  const amount = UNDERAGE_FINE;
  const cashBefore = store.cashBalance;
  const paid = Math.min(cashBefore, amount);
  const closeDays = Math.max(1, Math.floor(state.meta.underageCloseDays || DEFAULT_UNDERAGE_CLOSE_DAYS));

  store.cashBalance = cashBefore - paid;
  store.status = 'closed';
  store.closedUntilDay = state.meta.currentGameDay + closeDays;

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -paid,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'fine',
    meta: { amount, fine: 'underage_sale' },
    note:
      `Штраф за продажу несовершеннолетнему: «${productNameSnapshot}». ` +
      `Списано ${paid} ₽ из ${amount} ₽, магазин закрыт на ${closeDays} дн.`,
  });
}

/** Staff wage at the current stage, 0 when the role is not hired or not payable. */
/**
 * Rating of a new hire, drawn from the band. Seeded from the day and the seat, so
 * the same hire in the same state always produces the same person, but two seats
 * and two days produce different ones.
 */
function drawStaffRating(
  state: GameState,
  storeId: Id,
  role: StaffRole,
  band: StaffTierConfig,
): number {
  let hash = state.meta.currentGameDay * 2654435761;
  for (const ch of storeId + role) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const rng = mulberry32(hash >>> 0);
  return randInt(rng, band.ratingMin, band.ratingMax);
}

/**
 * Daily wage of one seat: the stage rate times the hired band's factor. Derived, so
 * upgrading the stage raises the whole payroll without re-hiring anybody.
 */
export function staffWageOf(state: GameState, storeId: Id, role: StaffRole): Money {
  const member = getStore(state, storeId).staff[role];
  if (!member) return 0;
  return Math.round(STAFF_CONFIG[role].wage[state.meta.stage] * STAFF_TIERS[member.tier].wageFactor);
}

/**
 * Money a supplier was overpaid for an order: the buyer's missing stars turn into
 * a markup nobody checks the invoice for.
 */
export function staffOverpayOf(amount: Money, rating: number): Money {
  if (rating >= STAFF_PERFECT_RATING || amount <= 0) return 0;
  const rate = (STAFF_PERFECT_RATING - rating) * STAFF_OVERPAY_PER_STAR;
  return Math.min(amount, Math.round(amount * rate));
}

/** Book the overpay as its own expense, so the player can see it in the ledger. */
export function applyStaffOverpay(
  state: GameState,
  storeId: Id,
  amount: Money,
  note: string,
): Operation | null {
  const store = getStore(state, storeId);
  if (amount <= 0) return null;

  const cashBefore = store.cashBalance;
  store.cashBalance = cashBefore - amount;
  assertMoney(store.cashBalance, 'overpay.cashAfter');

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -amount,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'overpay',
    meta: { amount },
    note,
  });
}

/**
 * Daily wage for one hired role. Like electricity, an empty till pays what it can:
 * running dry does not fire the employee.
 */
export function applyStaffWage(state: GameState, storeId: Id, role: StaffRole): Operation | null {
  const store = getStore(state, storeId);
  const amount = staffWageOf(state, storeId, role);
  if (amount <= 0) return null;

  const cashBefore = store.cashBalance;
  const paid = Math.min(cashBefore, amount);
  store.cashBalance = cashBefore - paid;

  const label = STAFF_CONFIG[role].label;
  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'system',
    cashBefore,
    cashDelta: -paid,
    cashAfter: store.cashBalance,
    amount,
    expenseCategory: 'wages',
    meta: { amount, staff: role },
    note:
      paid < amount
        ? `Зарплата «${label}»: ${paid} ₽ из ${amount} ₽ (оплачена частично)`
        : `Зарплата «${label}»: ${amount} ₽`,
  });
}

/** Hire or dismiss a staff member. Hiring costs a one-off fee, dismissal is free. */
/**
 * Hire or fire one role. `tier` picks the hiring band and only matters when hiring;
 * passing `null` fires the person. The rating is drawn once, from the band, and then
 * never changes — a cheap seller stays a cheap seller.
 */
export function applySetStaff(
  state: GameState,
  storeId: Id,
  role: StaffRole,
  tier: StaffTier | null,
): Operation {
  const store = getStore(state, storeId);
  const cfg = STAFF_CONFIG[role];
  const current = store.staff[role];

  if (state.meta.stage === 'kiosk') {
    throw new Error('На этапе ларька всё делает сам хозяин — найм недоступен');
  }
  if (tier === null && current === null) {
    throw new Error(`«${cfg.label}» не нанят`);
  }
  if (tier !== null && current !== null) {
    throw new Error(`«${cfg.label}» уже нанят — сначала уволите`);
  }
  if (tier !== null && !STAFF_TIERS[tier]) {
    throw new Error(`unknown staff tier: ${tier}`);
  }

  const cost = tier === null ? 0 : cfg.hireCost;
  const cashBefore = store.cashBalance;

  if (tier !== null && cashBefore < cost) {
    return record(state, {
      storeId,
      type: 'expense',
      status: 'rejected',
      source: 'player',
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount: cost,
      expenseCategory: 'wages',
      rejectionReason: 'insufficient_funds',
      meta: { amount: cost, staff: role },
      note: `Не хватает на найм «${cfg.label}»: нужно ${cost} ₽, в кассе ${cashBefore} ₽`,
    });
  }

  if (tier !== null) store.cashBalance = cashBefore - cost;

  let note: string;
  if (tier === null) {
    store.staff[role] = null;
    note = `«${cfg.label}» уволен`;
  } else {
    const band = STAFF_TIERS[tier];
    const rating = drawStaffRating(state, storeId, role, band);
    store.staff[role] = { rating, tier, hiredOnDay: state.meta.currentGameDay };
    note = `«${cfg.label}» (${band.label}, ${rating}★) нанят: ${cost} ₽ разово, `
      + `зарплата ${staffWageOf(state, storeId, role)} ₽/день`;
  }

  return record(state, {
    storeId,
    type: 'expense',
    status: 'posted',
    source: 'player',
    cashBefore,
    cashDelta: cost > 0 ? -cost : 0,
    cashAfter: store.cashBalance,
    amount: cost,
    expenseCategory: 'wages',
    meta: { amount: cost, staff: role },
    note,
  });
}

export interface TheftOutcome {
  operation: Operation;
  lostValue: Money;
  units: number;
}

/**
 * Theft: a share of visitors walks out with goods instead of paying. The loss is
 * booked at the book value of the stock, which keeps the reconciliation equation
 * intact — cash was never received, and the inventory value disappears.
 */
export function applyTheft(
  state: GameState,
  storeId: Id,
  lines: SaleLine[],
  rates: { baseRate: number; preventedRate: number },
  options: { staff?: StaffRole; note?: string } = {},
): TheftOutcome | null {
  const store = getStore(state, storeId);
  const basket = normalizeLines(lines).filter((l) => l.quantity > 0);
  if (basket.length === 0) return null;

  const stockChanges: StockChange[] = [];
  const items: OperationItem[] = [];
  let lostValue = 0;
  let units = 0;

  for (const line of basket) {
    const sp = findStoreProduct(state, storeId, line.productId);
    if (!sp || sp.stockQty <= 0) continue;

    const quantity = Math.min(line.quantity, sp.stockQty);
    if (quantity <= 0) continue;

    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;
    const lineCost: Money =
      quantity === beforeQty ? beforeValue : Math.round((beforeValue * quantity) / beforeQty);

    sp.stockQty = beforeQty - quantity;
    sp.inventoryValue = beforeValue - lineCost;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: line.productId,
      quantityBefore: beforeQty,
      quantityDelta: -quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });
    items.push({
      productId: line.productId,
      productNameSnapshot: getProduct(state, line.productId).name,
      quantity,
      requestedQuantity: line.quantity,
      unitCost: beforeQty > 0 ? Math.round(beforeValue / beforeQty) : 0,
      lineCost,
    });

    lostValue += lineCost;
    units += quantity;
  }

  if (items.length === 0) return null;

  assertMoney(lostValue, 'theft.lostValue');

  const operation = record(state, {
    storeId,
    type: 'theft',
    status: 'posted',
    source: 'system',
    items,
    stockChanges,
    cashBefore: store.cashBalance,
    cashDelta: 0,
    cashAfter: store.cashBalance,
    amount: lostValue,
    meta: {
      lostValue,
      units,
      baseRate: rates.baseRate,
      preventedRate: rates.preventedRate,
      staff: options.staff,
    },
    note:
      options.note ??
      `Кража: ${units} ед. на ${lostValue} ₽${
        rates.preventedRate > 0
          ? ` (охрана предотвратила ${Math.round(rates.preventedRate * 100)}%)`
          : ''
      }`,
  });

  return { operation, lostValue, units };
}

/** Cash transfer between stores: a linked pair of operations with one transferId. */
export function applyCashTransfer(
  state: GameState,
  fromStoreId: Id,
  toStoreId: Id,
  amount: Money,
  options: CommandOptions = {},
): Operation {
  const from = getStore(state, fromStoreId);
  const to = getStore(state, toStoreId);
  if (fromStoreId === toStoreId) throw new Error('cannot transfer to the same store');
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error('transfer amount must be a positive integer');
  }
  if (from.cashBalance < amount) {
    throw new Error(`insufficient funds in ${fromStoreId}: ${from.cashBalance} < ${amount}`);
  }

  const transferId = nextId(state, 'tr');
  const fromBefore = from.cashBalance;
  const toBefore = to.cashBalance;

  const outOp = record(state, {
    storeId: fromStoreId,
    type: 'cash_transfer_out',
    status: 'posted',
    source: options.source ?? 'player',
    cashBefore: fromBefore,
    cashDelta: -amount,
    cashAfter: fromBefore - amount,
    amount,
    transferId,
    meta: { amount },
    batchId: options.batchId,
  });

  from.cashBalance = fromBefore - amount;
  to.cashBalance = toBefore + amount;

  const inOp = record(state, {
    storeId: toStoreId,
    type: 'cash_transfer_in',
    status: 'posted',
    source: options.source ?? 'player',
    cashBefore: toBefore,
    cashDelta: amount,
    cashAfter: to.cashBalance,
    amount,
    transferId,
    relatedOperationId: outOp.id,
    meta: { amount },
    batchId: options.batchId,
  });

  return inOp;
}

/** Merge duplicate product lines so each product appears once per operation. */
export function normalizeLines<T extends { productId: Id; quantity: number }>(lines: T[]): T[] {
  const agg = new Map<Id, T>();
  for (const line of lines) {
    const prev = agg.get(line.productId);
    if (prev) {
      prev.quantity += line.quantity;
    } else {
      agg.set(line.productId, { ...line });
    }
  }
  return Array.from(agg.values());
}

/** Convenience: one-line supply. */
export function supplyOne(
  state: GameState,
  storeId: Id,
  productId: Id,
  quantity: number,
  options: CommandOptions = {},
): Operation {
  return applySupply(state, storeId, [{ productId, quantity }], options);
}

/** Convenience: one-line sale. */
export function saleOne(
  state: GameState,
  storeId: Id,
  productId: Id,
  quantity: number,
  options: CommandOptions = {},
): Operation {
  return applySale(state, storeId, [{ productId, quantity }], options);
}