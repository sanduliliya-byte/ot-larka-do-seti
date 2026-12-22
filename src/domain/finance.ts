// Financial aggregation (SPEC section 5.7).
//
// Profit is not the same as the change in cash: purchases hit cash immediately but
// reach profit only through COGS when the goods are sold. Withdrawals and deposits
// move cash and the owner wallet, never profit.

import type { ExpenseCategory, GameState, Id, Money } from './types.js';
import { isLiquidation } from './selectors.js';

export const OPERATING_CATEGORIES: ExpenseCategory[] = [
  'rent', 'wages', 'utilities', 'marketing', 'maintenance', 'fine', 'overpay', 'other',
];

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: 'Аренда и opex',
  wages: 'Зарплата',
  utilities: 'Коммунальные',
  marketing: 'Маркетинг',
  maintenance: 'Обслуживание',
  fine: 'Штрафы',
  overpay: 'Переплаты',
  other: 'Прочее',
  expansion: 'Расширение',
};

export interface PeriodFilter {
  storeId?: Id;
  dayFrom?: number;
  dayTo?: number;
}

export interface StoreFinance {
  storeId: Id;
  storeName: string;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  operatingExpenses: Money;
  expansionExpenses: Money;
  netProfit: Money;
  cashFlow: Money;
  withdrawn: Money;
  deposited: Money;
  salesCount: number;
}

export interface FinanceSummary {
  dayFrom: number;
  dayTo: number;
  operationsChecked: number;
  /** All posted sales, including stock dumps. */
  revenue: Money;
  /** Sales to real customers only. */
  coreRevenue: Money;
  /** Stock dumped back to the supplier; always reported separately. */
  liquidationRevenue: Money;
  cogs: Money;
  grossProfit: Money;
  operatingExpenses: Money;
  expansionExpenses: Money;
  netProfit: Money;
  cashFlow: Money;
  withdrawn: Money;
  deposited: Money;
  salesCount: number;
  byCategory: Array<{ category: ExpenseCategory; label: string; amount: Money }>;
  byType: Array<{ type: string; count: number; amount: Money }>;
  byStore: StoreFinance[];
}

function inPeriod(gameDay: number, dayFrom: number, dayTo: number): boolean {
  return gameDay >= dayFrom && gameDay <= dayTo;
}

export function summarize(state: GameState, filter: PeriodFilter = {}): FinanceSummary {
  const dayFrom = filter.dayFrom ?? 1;
  const dayTo = filter.dayTo ?? state.meta.currentGameDay;

  const ops = state.operations.filter(
    (op) =>
      op.status === 'posted' &&
      (filter.storeId === undefined || op.storeId === filter.storeId) &&
      inPeriod(op.gameDay, dayFrom, dayTo),
  );

  let revenue = 0;
  let liquidationRevenue = 0;
  let cogs = 0;
  let operatingExpenses = 0;
  let expansionExpenses = 0;
  let cashFlow = 0;
  let withdrawn = 0;
  let deposited = 0;
  let salesCount = 0;

  const categoryTotals = new Map<ExpenseCategory, Money>();
  const typeTotals = new Map<string, { count: number; amount: Money }>();

  for (const op of ops) {
    cashFlow += op.cashDelta;

    if (op.type === 'sale') {
      revenue += op.revenue;
      cogs += op.cogs;
      salesCount += 1;
      if (isLiquidation(op)) liquidationRevenue += op.revenue;
    }

    if (op.type === 'withdrawal') withdrawn += op.amount;
    if (op.type === 'player_deposit') deposited += op.amount;

    if (op.type === 'expense' && op.expenseCategory) {
      categoryTotals.set(
        op.expenseCategory,
        (categoryTotals.get(op.expenseCategory) ?? 0) + op.amount,
      );
      if (op.expenseCategory === 'expansion') {
        expansionExpenses += op.amount;
      } else {
        operatingExpenses += op.amount;
      }
    }

    if (op.type === 'stage_upgrade' || op.type === 'opening') {
      expansionExpenses += op.amount;
      categoryTotals.set('expansion', (categoryTotals.get('expansion') ?? 0) + op.amount);
    }

    const bucket = typeTotals.get(op.type) ?? { count: 0, amount: 0 };
    bucket.count += 1;
    bucket.amount += op.amount;
    typeTotals.set(op.type, bucket);
  }

  const grossProfit = revenue - cogs;
  const netProfit = grossProfit - operatingExpenses - expansionExpenses;

  const byStore: StoreFinance[] = state.stores
    .filter((s) => filter.storeId === undefined || s.id === filter.storeId)
    .map((store) => {
      const storeOps = ops.filter((op) => op.storeId === store.id);
      let r = 0;
      let c = 0;
      let oe = 0;
      let ex = 0;
      let cf = 0;
      let w = 0;
      let d = 0;
      let sc = 0;

      for (const op of storeOps) {
        cf += op.cashDelta;
        if (op.type === 'sale') { r += op.revenue; c += op.cogs; sc += 1; }
        if (op.type === 'withdrawal') w += op.amount;
        if (op.type === 'player_deposit') d += op.amount;
        if (op.type === 'expense' && op.expenseCategory === 'expansion') ex += op.amount;
        else if (op.type === 'expense') oe += op.amount;
        if (op.type === 'stage_upgrade' || op.type === 'opening') ex += op.amount;
      }

      return {
        storeId: store.id,
        storeName: store.name,
        revenue: r,
        cogs: c,
        grossProfit: r - c,
        operatingExpenses: oe,
        expansionExpenses: ex,
        netProfit: r - c - oe - ex,
        cashFlow: cf,
        withdrawn: w,
        deposited: d,
        salesCount: sc,
      };
    });

  return {
    dayFrom,
    dayTo,
    operationsChecked: ops.length,
    revenue,
    coreRevenue: revenue - liquidationRevenue,
    liquidationRevenue,
    cogs,
    grossProfit,
    operatingExpenses,
    expansionExpenses,
    netProfit,
    cashFlow,
    withdrawn,
    deposited,
    salesCount,
    byCategory: Array.from(categoryTotals.entries())
      .map(([category, amount]) => ({
        category,
        label: CATEGORY_LABELS[category],
        amount,
      }))
      .sort((a, b) => b.amount - a.amount),
    byType: Array.from(typeTotals.entries())
      .map(([type, v]) => ({ type, count: v.count, amount: v.amount }))
      .sort((a, b) => b.count - a.count),
    byStore,
  };
}

export interface DayTotals {
  gameDay: number;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  expenses: Money;
  unitsSold: number;
  salesCount: number;
}

/** Per-day series for charts and the "did the business improve" question. */
export function dailySeries(state: GameState, filter: PeriodFilter = {}): DayTotals[] {
  const dayFrom = filter.dayFrom ?? 1;
  const dayTo = filter.dayTo ?? state.meta.currentGameDay;
  const out: DayTotals[] = [];

  for (let day = dayFrom; day <= dayTo; day += 1) {
    const ops = state.operations.filter(
      (op) =>
        op.status === 'posted' &&
        op.gameDay === day &&
        (filter.storeId === undefined || op.storeId === filter.storeId),
    );
    let revenue = 0;
    let cogs = 0;
    let expenses = 0;
    let unitsSold = 0;
    let salesCount = 0;

    for (const op of ops) {
      if (op.type === 'sale') {
        revenue += op.revenue;
        cogs += op.cogs;
        salesCount += 1;
        for (const item of op.items) unitsSold += item.quantity;
      }
      if (op.type === 'expense') expenses += op.amount;
      if (op.type === 'stage_upgrade' || op.type === 'opening') expenses += op.amount;
    }

    out.push({
      gameDay: day,
      revenue,
      cogs,
      grossProfit: revenue - cogs,
      expenses,
      unitsSold,
      salesCount,
    });
  }
  return out;
}

/** Everything the finance screen needs about the owner's money, kept separate. */
export function ownerMoney(state: GameState) {
  const wallet = state.meta.playerWallet;
  return {
    initialBalance: wallet.initialBalance,
    currentBalance: wallet.currentBalance,
    totalWithdrawn: wallet.totalWithdrawn,
    totalDeposited: wallet.totalDeposited,
    invariantHolds:
      wallet.currentBalance ===
      wallet.initialBalance + wallet.totalWithdrawn - wallet.totalDeposited,
  };
}