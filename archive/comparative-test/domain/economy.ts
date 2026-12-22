import type {
  GameState, Operation, OperationItem, StoreProduct, StockChange,
  Money, Id, RejectionReason, OperationMeta,
} from './types.js';
import { START_CASH, STAGE_CONFIG } from './schema.js';

const PRODUCT_IDS = ['bread', 'milk', 'sugar', 'tea', 'eggs', 'cheese', 'cookies', 'soap'] as const;

const PRODUCT_META: Record<string, { name: string; category: string; icon: string; supplierUnitCost: Money; salePrice: Money; baseDailyDemand: number }> = {
  bread:   { name: 'Хлеб',    category: 'food', icon: '🍞', supplierUnitCost: 15, salePrice: 25, baseDailyDemand: 0.50 },
  milk:    { name: 'Молоко',  category: 'food', icon: '🥛', supplierUnitCost: 30, salePrice: 50, baseDailyDemand: 0.40 },
  sugar:   { name: 'Сахар',   category: 'food', icon: '🧂', supplierUnitCost: 40, salePrice: 65, baseDailyDemand: 0.30 },
  tea:     { name: 'Чай',     category: 'food', icon: '🍵', supplierUnitCost: 50, salePrice: 85, baseDailyDemand: 0.25 },
  eggs:    { name: 'Яйца',    category: 'food', icon: '🥚', supplierUnitCost: 60, salePrice: 95, baseDailyDemand: 0.30 },
  cheese:  { name: 'Сыр',     category: 'food', icon: '🧀', supplierUnitCost: 120, salePrice: 190, baseDailyDemand: 0.20 },
  cookies: { name: 'Печенье', category: 'food', icon: '🍪', supplierUnitCost: 45, salePrice: 75, baseDailyDemand: 0.25 },
  soap:    { name: 'Мыло',    category: 'chem', icon: '🧼', supplierUnitCost: 25, salePrice: 45, baseDailyDemand: 0.20 },
};

function isMoney(v: unknown): v is Money {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}

function assertMoney(v: Money, field: string): void {
  if (!isMoney(v)) throw new Error(`Money invariant violated in ${field}: ${v}`);
}

export function createInitialState(): GameState {
  const storeId: Id = 'store-1';
  const cfg = STAGE_CONFIG.kiosk;

  const store = {
    id: storeId,
    name: 'Ларёк №1',
    format: cfg.format,
    status: 'active' as const,
    createdAt: new Date().toISOString(),
    openingCash: START_CASH,
    cashBalance: START_CASH,
    dailyCustomerBase: cfg.dailyCustomerBase,
    dailyOperatingCost: cfg.dailyOperatingCost,
  };

  const products = PRODUCT_IDS.map((id) => ({
    id,
    name: PRODUCT_META[id].name,
    category: PRODUCT_META[id].category,
    icon: PRODUCT_META[id].icon,
    baseDailyDemand: PRODUCT_META[id].baseDailyDemand,
    availableFromStage: 'kiosk' as const,
    isActive: true,
  }));

  const storeProducts: StoreProduct[] = PRODUCT_IDS.map((pid) => ({
    id: `sp-${storeId}-${pid}`,
    storeId,
    productId: pid,
    initialStockQty: 0,
    stockQty: 0,
    initialInventoryValue: 0,
    inventoryValue: 0,
    salePrice: PRODUCT_META[pid].salePrice,
    supplierUnitCost: PRODUCT_META[pid].supplierUnitCost,
    updatedAt: new Date().toISOString(),
  }));

  return {
    day: 1,
    stores: [store],
    products,
    storeProducts,
    operations: [],
    playerWallet: {
      initialBalance: 0,
      currentBalance: 0,
      totalWithdrawn: 0,
      totalDeposited: 0,
    },
    nextSequence: 1,
  };
}

function nextOpId(state: GameState): { id: Id; sequence: number } {
  const seq = state.nextSequence++;
  return { id: `op-${seq}`, sequence: seq };
}

function nowIso(): string {
  return new Date().toISOString();
}

interface SupplyItem { productId: Id; quantity: number; supplierUnitCost: Money; }
interface SaleItem { productId: Id; quantity: number; unitPrice: Money; }

export function applySupply(state: GameState, storeId: Id, items: SupplyItem[]): Operation {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);

  const totalCost = items.reduce((acc, it) => acc + it.quantity * it.supplierUnitCost, 0);
  assertMoney(totalCost, 'supply.totalCost');

  const cashBefore = store.cashBalance;
  const { id, sequence } = nextOpId(state);

  if (cashBefore < totalCost) {
    const deficit = totalCost - cashBefore;
    const rejected: Operation = {
      id,
      sequence,
      createdAt: nowIso(),
      gameDay: state.day,
      storeId,
      type: 'supply',
      status: 'rejected',
      source: 'player',
      items: items.map((it) => ({
        productId: it.productId,
        productNameSnapshot: PRODUCT_META[it.productId]?.name ?? it.productId,
        quantity: 0,
        requestedQuantity: it.quantity,
        unitPrice: it.supplierUnitCost,
      })),
      stockChanges: [],
      cashBefore,
      cashDelta: 0,
      cashAfter: cashBefore,
      amount: totalCost,
      revenue: 0,
      cogs: 0,
      grossProfit: 0,
      rejectionReason: 'insufficient_funds' as RejectionReason,
      meta: { auto: false } as OperationMeta,
      note: `Не хватило ${deficit} ₽: заказ стоил ${totalCost}, в кассе ${cashBefore}`,
    };
    state.operations.push(rejected);
    return rejected;
  }

  const stockChanges: StockChange[] = [];
  const opItems: OperationItem[] = [];

  for (const it of items) {
    const sp = state.storeProducts.find((p) => p.storeId === storeId && p.productId === it.productId);
    if (!sp) throw new Error(`storeProduct not found: ${storeId}/${it.productId}`);

    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;
    const addedValue = it.quantity * it.supplierUnitCost;
    assertMoney(addedValue, `supply.${it.productId}.addedValue`);

    sp.stockQty = beforeQty + it.quantity;
    sp.inventoryValue = beforeValue + addedValue;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: it.productId,
      quantityBefore: beforeQty,
      quantityDelta: it.quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });

    opItems.push({
      productId: it.productId,
      productNameSnapshot: PRODUCT_META[it.productId]?.name ?? it.productId,
      quantity: it.quantity,
      unitPrice: it.supplierUnitCost,
      lineCost: addedValue,
    });
  }

  store.cashBalance = cashBefore - totalCost;
  assertMoney(store.cashBalance, 'supply.cashAfter');

  const op: Operation = {
    id,
    sequence,
    createdAt: nowIso(),
    gameDay: state.day,
    storeId,
    type: 'supply',
    status: 'posted',
    source: 'player',
    items: opItems,
    stockChanges,
    cashBefore,
    cashDelta: -totalCost,
    cashAfter: store.cashBalance,
    amount: totalCost,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    meta: { auto: false } as OperationMeta,
  };
  state.operations.push(op);
  return op;
}

export function applySale(state: GameState, storeId: Id, items: SaleItem[]): Operation {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);

  const agg = new Map<Id, SaleItem>();
  for (const it of items) {
    const prev = agg.get(it.productId);
    if (prev) {
      agg.set(it.productId, { productId: it.productId, quantity: prev.quantity + it.quantity, unitPrice: it.unitPrice });
    } else {
      agg.set(it.productId, { ...it });
    }
  }
  const basket = Array.from(agg.values());

  const cashBefore = store.cashBalance;
  const { id, sequence } = nextOpId(state);

  for (const it of basket) {
    const sp = state.storeProducts.find((p) => p.storeId === storeId && p.productId === it.productId);
    if (!sp) throw new Error(`storeProduct not found: ${storeId}/${it.productId}`);
    if (sp.stockQty < it.quantity) {
      const rejected: Operation = {
        id,
        sequence,
        createdAt: nowIso(),
        gameDay: state.day,
        storeId,
        type: 'sale',
        status: 'rejected',
        source: 'player',
        items: basket.map((b) => ({
          productId: b.productId,
          productNameSnapshot: PRODUCT_META[b.productId]?.name ?? b.productId,
          quantity: 0,
          requestedQuantity: b.quantity,
          unitPrice: b.unitPrice,
        })),
        stockChanges: [],
        cashBefore,
        cashDelta: 0,
        cashAfter: cashBefore,
        amount: 0,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        rejectionReason: 'insufficient_stock' as RejectionReason,
        meta: {} as OperationMeta,
        note: `Недостаточно товара ${it.productId}: запрошено ${it.quantity}, в наличии ${sp.stockQty}`,
      };
      state.operations.push(rejected);
      return rejected;
    }
  }

  const stockChanges: StockChange[] = [];
  const opItems: OperationItem[] = [];
  let revenue = 0;
  let cogs = 0;

  for (const it of basket) {
    const sp = state.storeProducts.find((p) => p.storeId === storeId && p.productId === it.productId)!;
    const beforeQty = sp.stockQty;
    const beforeValue = sp.inventoryValue;

    const lineCost: Money = beforeQty === it.quantity
      ? beforeValue
      : Math.round((beforeValue * it.quantity) / beforeQty);
    assertMoney(lineCost, `sale.${it.productId}.lineCost`);

    const lineRevenue = it.quantity * it.unitPrice;
    assertMoney(lineRevenue, `sale.${it.productId}.lineRevenue`);

    sp.stockQty = beforeQty - it.quantity;
    sp.inventoryValue = beforeValue - lineCost;
    sp.updatedAt = nowIso();

    stockChanges.push({
      productId: it.productId,
      quantityBefore: beforeQty,
      quantityDelta: -it.quantity,
      quantityAfter: sp.stockQty,
      inventoryValueBefore: beforeValue,
      inventoryValueAfter: sp.inventoryValue,
    });

    opItems.push({
      productId: it.productId,
      productNameSnapshot: PRODUCT_META[it.productId]?.name ?? it.productId,
      quantity: it.quantity,
      unitPrice: it.unitPrice,
      lineRevenue,
      lineCost,
      lineProfit: lineRevenue - lineCost,
    });

    revenue += lineRevenue;
    cogs += lineCost;
  }

  assertMoney(revenue, 'sale.revenue');
  assertMoney(cogs, 'sale.cogs');

  store.cashBalance = cashBefore + revenue;
  assertMoney(store.cashBalance, 'sale.cashAfter');

  const op: Operation = {
    id,
    sequence,
    createdAt: nowIso(),
    gameDay: state.day,
    storeId,
    type: 'sale',
    status: 'posted',
    source: 'player',
    items: opItems,
    stockChanges,
    cashBefore,
    cashDelta: revenue,
    cashAfter: store.cashBalance,
    amount: revenue,
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    meta: {} as OperationMeta,
  };
  state.operations.push(op);
  return op;
}

export function applyWithdraw(state: GameState, storeId: Id, amount: Money): Operation {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);
  if (amount <= 0) throw new Error('withdraw amount must be positive');

  const cashBefore = store.cashBalance;
  const { id, sequence } = nextOpId(state);

  if (cashBefore < amount) {
    const rejected: Operation = {
      id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
      type: 'withdrawal', status: 'rejected', source: 'player',
      items: [], stockChanges: [],
      cashBefore, cashDelta: 0, cashAfter: cashBefore,
      amount, revenue: 0, cogs: 0, grossProfit: 0,
      rejectionReason: 'insufficient_funds',
      meta: { amount } as OperationMeta,
    };
    state.operations.push(rejected);
    return rejected;
  }

  store.cashBalance = cashBefore - amount;
  state.playerWallet.currentBalance += amount;
  state.playerWallet.totalWithdrawn += amount;

  const op: Operation = {
    id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
    type: 'withdrawal', status: 'posted', source: 'player',
    items: [], stockChanges: [],
    cashBefore, cashDelta: -amount, cashAfter: store.cashBalance,
    amount, revenue: 0, cogs: 0, grossProfit: 0,
    ownerWalletDelta: amount,
    meta: { amount } as OperationMeta,
  };
  state.operations.push(op);
  return op;
}

export function applyPlayerDeposit(state: GameState, storeId: Id, amount: Money): Operation {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);
  if (amount <= 0) throw new Error('deposit amount must be positive');

  const cashBefore = store.cashBalance;
  const { id, sequence } = nextOpId(state);

  if (state.playerWallet.currentBalance < amount) {
    const rejected: Operation = {
      id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
      type: 'player_deposit', status: 'rejected', source: 'player',
      items: [], stockChanges: [],
      cashBefore, cashDelta: 0, cashAfter: cashBefore,
      amount, revenue: 0, cogs: 0, grossProfit: 0,
      rejectionReason: 'insufficient_player_funds',
      meta: { amount } as OperationMeta,
    };
    state.operations.push(rejected);
    return rejected;
  }

  store.cashBalance = cashBefore + amount;
  state.playerWallet.currentBalance -= amount;
  state.playerWallet.totalDeposited += amount;

  const op: Operation = {
    id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
    type: 'player_deposit', status: 'posted', source: 'player',
    items: [], stockChanges: [],
    cashBefore, cashDelta: amount, cashAfter: store.cashBalance,
    amount, revenue: 0, cogs: 0, grossProfit: 0,
    ownerWalletDelta: -amount,
    meta: { amount } as OperationMeta,
  };
  state.operations.push(op);
  return op;
}

export function applyOpex(state: GameState, storeId: Id): Operation {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);

  const amount = store.dailyOperatingCost;
  const cashBefore = store.cashBalance;
  const { id, sequence } = nextOpId(state);

  if (cashBefore < amount) {
    const rejected: Operation = {
      id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
      type: 'expense', status: 'rejected', source: 'system',
      items: [], stockChanges: [],
      cashBefore, cashDelta: 0, cashAfter: cashBefore,
      amount, revenue: 0, cogs: 0, grossProfit: 0,
      expenseCategory: 'rent',
      rejectionReason: 'insufficient_funds',
      meta: { amount } as OperationMeta,
    };
    state.operations.push(rejected);
    return rejected;
  }

  store.cashBalance = cashBefore - amount;
  const op: Operation = {
    id, sequence, createdAt: nowIso(), gameDay: state.day, storeId,
    type: 'expense', status: 'posted', source: 'system',
    items: [], stockChanges: [],
    cashBefore, cashDelta: -amount, cashAfter: store.cashBalance,
    amount, revenue: 0, cogs: 0, grossProfit: 0,
    expenseCategory: 'rent',
    meta: { amount } as OperationMeta,
  };
  state.operations.push(op);
  return op;
}