// Day loop, hourly traffic and multi-day simulation (SPEC section 1 cycle, 8.2).
//
// A game day is 24 hours. Customers arrive according to HOUR_TRAFFIC: the street is
// nearly empty at night and busiest in the evening. Each hour is simulated on its
// own random stream, seeded from (day seed, hour), which is what makes a paused and
// later resumed day reproducible: resuming at hour 14 replays exactly hour 14.
//
// One day, in order:
//   1. the day's demand is planned once (demand generation)
//   2. for each hour: customers arrive, each visit is its own posted `sale` operation
//   3. theft is drawn from what is on the shelves, reduced by the guard if hired
//   4. when hour 23 ends, demand is recorded, automation fires, bills are charged
//   5. demand models are refitted on the trailing window
//
// Per-customer sales are what makes the operations table dense enough to be worth
// filtering, and they let the visual scene show real purchases.

import type { CustomerKind, GameState, Id, Money, SimulationBatch, StaffRole } from './types.js';
import {
  applyElectricity,
  applyRent,
  applySale,
  applySecurityWage,
  applyStaffWage,
  applyTheft,
  applyUnderageFine,
  type SaleLine,
} from './economy.js';
import { runAutomation } from './automation.js';
import {
  applyReputationDay, expectedDailyDemand, generateDayDemand, recordDemand,
  refreshCustomerBases, trafficFactorOf, updateDemandModels, type DemandSample,
} from './demand.js';
import { runStaffRestock } from './staff.js';
import { findStoreProduct, getStore, storeCatalogue, totalStockQty } from './selectors.js';
import { judgeGoal } from './goal.js';
import { mulberry32, type Rng } from './rng.js';
import {
  AVG_BASKET_UNITS,
  CHILD_ADULT_ATTEMPT_CHANCE,
  CHILD_HOURS,
  CUSTOMER_MIX,
  HOUR_TRAFFIC,
  HOUR_TRAFFIC_SUM,
  HOURS_PER_DAY,
  REPUTATION,
  STAGE_CONFIG,
  splitCustomersByHour,
} from './schema.js';

export interface DayReport {
  gameDay: number;
  storeId: Id;
  storeName: string;
  customers: number;
  servedCustomers: number;
  turnedAwayCustomers: number;
  salesCount: number;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  unitsSold: number;
  lostUnits: number;
  /** Book value of goods stolen during the day. */
  theftValue: Money;
  theftUnits: number;
  rentPaid: Money;
  electricityPaid: Money;
  securityPaid: Money;
  /** Wages paid to hired staff during the day. */
  staffWages: Money;
  /** Fine for selling alcohol or tobacco to a child, 0 when there was none. */
  finePaid: Money;
  /** Reputation after the day's update, 0..100. */
  reputation: number;
  /** True when the store was shut by a fine during this day. */
  closedByFine: boolean;
  suspended: boolean;
  automationOrdered: number;
  automationRejected: number;
  automationAmount: Money;
}

export interface SimulationResult {
  batch: SimulationBatch;
  days: DayReport[];
  operationsCreated: number;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  opexPaid: Money;
  automationOrders: number;
  automationRejected: number;
  automationAmount: number;
  unitsSold: number;
  lostUnits: number;
  customers: number;
  theftValue: Money;
}

function nowIso(): string {
  return new Date().toISOString();
}

/** Deterministic seed rotation so consecutive runs differ but stay reproducible. */
export function rotateSeed(seed: number): number {
  return ((seed * 1664525 + 1013904223) >>> 0) % 0x7fffffff || 1;
}

interface ProductWeight {
  productId: Id;
  weight: number;
}

/**
 * Expected demand doubles as the probability a customer reaches for a product, so
 * the adaptation factor changes what people buy, not just how much arrives.
 */
function buildWeights(state: GameState, storeId: Id): ProductWeight[] {
  return storeCatalogue(state, storeId).map((product) => ({
    productId: product.id,
    weight: Math.max(0.01, expectedDailyDemand(state, storeId, product.id)),
  }));
}

function pickWeighted(weights: ProductWeight[], rng: Rng): ProductWeight {
  let total = 0;
  for (const w of weights) total += w.weight;
  let r = rng() * total;
  for (const w of weights) {
    r -= w.weight;
    if (r <= 0) return w;
  }
  return weights[weights.length - 1];
}

/**
 * One customer's basket: 2-4 different products, one unit each. The average basket
 * is AVG_BASKET_UNITS units, which is also how the crowd size on screen is derived.
 *
 * A child is handed a basket of the things a child is allowed to ask for, and now and
 * then — when nobody is watching the counter — it reaches for the alcohol shelf too.
 */
function drawBasket(
  weights: ProductWeight[],
  remaining: Map<Id, number>,
  rng: Rng,
  options: { adultIds?: Set<Id>; childBasket?: boolean; forceAdult?: boolean } = {},
): SaleLine[] {
  const adultIds = options.adultIds ?? new Set<Id>();

  // A child asking for a cigarette gets nothing else: one product, the forbidden one.
  if (options.forceAdult) {
    const adults = weights.filter((w) => adultIds.has(w.productId));
    if (adults.length > 0) {
      const chosen = pickWeighted(adults, rng);
      return [{ productId: chosen.productId, quantity: 1 }];
    }
  }

  let basketSize = 2;
  if (rng() < 0.4) basketSize += 1;
  if (rng() < 0.15) basketSize += 1;

  const basket: SaleLine[] = [];
  const taken = new Set<Id>();

  for (let i = 0; i < basketSize; i += 1) {
    const candidates = weights.filter(
      (w) =>
        !taken.has(w.productId) &&
        (remaining.get(w.productId) ?? 0) > 0 &&
        (!options.childBasket || !adultIds.has(w.productId)),
    );
    if (candidates.length === 0) break;

    const chosen = pickWeighted(candidates, rng);
    taken.add(chosen.productId);
    remaining.set(chosen.productId, (remaining.get(chosen.productId) ?? 0) - 1);
    basket.push({ productId: chosen.productId, quantity: 1 });
  }
  return basket;
}

/** Who walks in. Children stay home at night, everyone else is up at any hour. */
function pickCustomerKind(rng: Rng, hour: number): CustomerKind {
  const isDaytime = hour >= CHILD_HOURS.from && hour < CHILD_HOURS.to;
  let total = 0;
  for (const entry of CUSTOMER_MIX) {
    if (entry.daytimeOnly && !isDaytime) continue;
    total += entry.weight;
  }
  let r = rng() * total;
  for (const entry of CUSTOMER_MIX) {
    if (entry.daytimeOnly && !isDaytime) continue;
    r -= entry.weight;
    if (r <= 0) return entry.kind;
  }
  return 'man';
}

/** The day's crowd, hour by hour, so a resumed day shows the same people. */
function assignCrowd(customersByHour: number[], rng: Rng): CustomerKind[] {
  const crowd: CustomerKind[] = [];
  for (let hour = 0; hour < customersByHour.length; hour += 1) {
    for (let i = 0; i < customersByHour[hour]; i += 1) {
      crowd.push(pickCustomerKind(rng, hour));
    }
  }
  return crowd;
}

function emptyReport(storeId: Id, storeName: string, gameDay: number): DayReport {
  return {
    gameDay,
    storeId,
    storeName,
    customers: 0,
    servedCustomers: 0,
    turnedAwayCustomers: 0,
    salesCount: 0,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    unitsSold: 0,
    lostUnits: 0,
    theftValue: 0,
    theftUnits: 0,
    rentPaid: 0,
    electricityPaid: 0,
    securityPaid: 0,
    staffWages: 0,
    finePaid: 0,
    reputation: REPUTATION.start,
    closedByFine: false,
    suspended: false,
    automationOrdered: 0,
    automationRejected: 0,
    automationAmount: 0,
  };
}

/**
 * The random stream for one hour of one day.
 *
 * Deriving the stream from (seed, hour) instead of one shared day-long stream is
 * deliberate: it makes a single hour replayable on its own, so a day interrupted by
 * a page reload continues from the same hour with the same outcome.
 */
export function hourRng(daySeed: number, hour: number): Rng {
  return mulberry32(((daySeed ^ (hour * 0x9e3779b1)) >>> 0) || 1);
}

/** Seed for the current day, stable for as long as the day does not change. */
export function daySeedOf(state: GameState): number {
  const { simulationSeed, currentGameDay } = state.meta;
  return ((simulationSeed + currentGameDay * 0x85ebca6b) >>> 0) || 1;
}

export interface DayPlan {
  gameDay: number;
  storeId: Id;
  samples: DemandSample[];
  weights: ProductWeight[];
  /** Customers expected in each hour, sums to `customers`. */
  customersByHour: number[];
  /** Who arrives, in arrival order; `customers` long. */
  crowd: CustomerKind[];
  customers: number;
  totalRequested: number;
}

/**
 * Plan the whole day for one store: what people want to buy and how many arrive in
 * each hour. Pure with respect to game state — it reads demand models but changes
 * nothing, so the UI can show the plan before the day runs.
 */
export function planDay(state: GameState, storeId: Id): DayPlan {
  const store = getStore(state, storeId);
  const gameDay = state.meta.currentGameDay;
  const empty: DayPlan = {
    gameDay,
    storeId,
    samples: [],
    weights: [],
    customersByHour: new Array(HOURS_PER_DAY).fill(0),
    crowd: [],
    customers: 0,
    totalRequested: 0,
  };

  if (store.status !== 'active') return empty;

  // A dedicated stream for the plan, so the plan does not shift with the hour draws.
  const rng = hourRng(daySeedOf(state), HOURS_PER_DAY);
  const samples = generateDayDemand(state, store, rng);
  if (samples.length === 0) return empty;

  const totalRequested = samples.reduce((acc, s) => acc + s.requestedQty, 0);
  // Demand says what people would buy; reputation decides how many of them actually
  // bother to come after the shop kept running out of goods.
  const customers = Math.max(
    0,
    Math.round((totalRequested / AVG_BASKET_UNITS) * trafficFactorOf(store)),
  );
  const customersByHour = splitCustomersByHour(customers);

  return {
    gameDay,
    storeId,
    samples,
    weights: buildWeights(state, storeId),
    customersByHour,
    crowd: assignCrowd(customersByHour, rng),
    customers,
    totalRequested,
  };
}

export interface HourResult {
  hour: number;
  customers: number;
  served: number;
  turnedAway: number;
  revenue: Money;
  theftValue: Money;
  theftUnits: number;
  /** Fine written off during the hour, 0 when there was none. */
  finePaid: Money;
  /** True when an underage sale shut the store for the rest of the day. */
  closedByFine: boolean;
}

/**
 * Run one hour of trading for one store. Mutates stock and cash, appends operations.
 *
 * `soldToday` is how many units of each product the store has already sold this day;
 * it is what lets an interrupted day be resumed after a reload without selling the
 * same demand twice.
 */
export function runStoreHour(
  state: GameState,
  storeId: Id,
  hour: number,
  plan: DayPlan,
  soldToday: Map<Id, number> = new Map(),
): HourResult {
  const store = getStore(state, storeId);
  const result: HourResult = {
    hour,
    customers: 0,
    served: 0,
    turnedAway: 0,
    revenue: 0,
    theftValue: 0,
    theftUnits: 0,
    finePaid: 0,
    closedByFine: false,
  };

  if (store.status !== 'active' || plan.gameDay !== state.meta.currentGameDay) return result;

  const rng = hourRng(daySeedOf(state), hour);
  const expectedThisHour = plan.customersByHour[hour] ?? 0;

  // Where this hour's customers sit in the day's crowd list.
  let crowdOffset = 0;
  for (let h = 0; h < hour; h += 1) crowdOffset += plan.customersByHour[h] ?? 0;

  // Alcohol and tobacco currently on the price list. Only 18+ runs can have any.
  const adultIds = new Set<Id>();
  if (state.meta.adultContent) {
    for (const product of storeCatalogue(state, storeId)) {
      if (product.adult) adultIds.add(product.id);
    }
  }

  // Remaining unmet demand for the day, reconstructed from what was already sold.
  const remaining = new Map<Id, number>();
  for (const sample of plan.samples) {
    const left = sample.requestedQty - (soldToday.get(sample.productId) ?? 0);
    remaining.set(sample.productId, Math.max(0, left));
  }

  for (let i = 0; i < expectedThisHour; i += 1) {
    if (store.status !== 'active') break;

    const kind = plan.crowd[crowdOffset + i] ?? 'man';
    const isChild = kind === 'child';

    // A child never buys alcohol while a seller is behind the counter; without one
    // the forbidden request is rung up and the shop gets fined for it.
    const wantsAdult =
      isChild &&
      adultIds.size > 0 &&
      !store.staff.seller &&
      rng() < CHILD_ADULT_ATTEMPT_CHANCE;

    const basket = drawBasket(plan.weights, remaining, rng, {
      adultIds,
      childBasket: isChild,
      forceAdult: wantsAdult,
    });
    if (basket.length === 0) continue;

    // Skip customers whose whole basket is out of stock: no operation, but a lost sale.
    const hasAnything = basket.some((line) => {
      const sp = findStoreProduct(state, storeId, line.productId);
      return !!sp && sp.stockQty > 0;
    });

    result.customers += 1;

    if (!hasAnything) {
      result.turnedAway += 1;
      continue;
    }

    const op = applySale(state, storeId, basket, {
      source: 'simulation',
      allowPartial: true,
    });

    if (op.status !== 'posted') {
      result.turnedAway += 1;
      continue;
    }

    result.served += 1;
    result.revenue += op.revenue;

    for (const item of op.items) {
      soldToday.set(item.productId, (soldToday.get(item.productId) ?? 0) + item.quantity);
    }

    if (isChild && adultIds.size > 0) {
      const soldAdult = op.items.find((item) => adultIds.has(item.productId));
      if (soldAdult) {
        const fine = applyUnderageFine(state, storeId, soldAdult.productNameSnapshot);
        result.finePaid += fine.cashDelta * -1;
        result.closedByFine = true;
      }
    }
  }

  // Theft: only what is actually on the shelf can be walked out with.
  const theft = drawTheft(state, storeId, rng);
  if (theft) {
    result.theftValue = theft.lostValue;
    result.theftUnits = theft.units;
  }

  return result;
}

/**
 * Decide whether somebody lifts goods during this hour, and by how much.
 *
 * The chance scales with the stage's theft rate; a hired guard removes a share of it.
 * The stolen basket favours expensive items, which is what real shrink looks like.
 */
function drawTheft(
  state: GameState,
  storeId: Id,
  rng: Rng,
): { lostValue: Money; units: number } | null {
  const cfg = STAGE_CONFIG[state.meta.stage];
  if (cfg.theftRate <= 0) return null;

  const store = getStore(state, storeId);
  const rate = store.hasSecurity
    ? cfg.theftRate * (1 - cfg.securityReduction)
    : cfg.theftRate;

  // At most one theft per hour keeps the operations table readable.
  if (rng() >= rate) return null;

  const onShelf = state.storeProducts
    .filter((sp) => sp.storeId === storeId && sp.stockQty > 0)
    .sort((a, b) => b.salePrice - a.salePrice);

  if (onShelf.length === 0) return null;

  const qty = 1 + Math.floor(rng() * Math.min(3, onShelf[0].stockQty));
  const stolen: SaleLine[] = [];

  for (const sp of onShelf) {
    if (stolen.reduce((acc, l) => acc + l.quantity, 0) >= qty) break;
    const take = Math.min(sp.stockQty, qty - stolen.reduce((acc, l) => acc + l.quantity, 0));
    if (take > 0) stolen.push({ productId: sp.productId, quantity: take });
  }

  if (stolen.length === 0) return null;

  const outcome = applyTheft(state, storeId, stolen, {
    baseRate: cfg.theftRate,
    preventedRate: store.hasSecurity ? cfg.theftRate * cfg.securityReduction : 0,
  });

  if (!outcome) return null;
  return { lostValue: outcome.lostValue, units: outcome.units };
}

/**
 * Charge the day's bills: rent first (the only fatal one), then electricity, the
 * guard wage and the hired staff. Returns what was actually paid, per line.
 *
 * A store shut by a fine (closedUntilDay is set) owes nothing for the days it is
 * closed: it neither trades nor pays rent while the term lasts.
 */
export function chargeDailyCosts(
  state: GameState,
  storeId: Id,
  report: DayReport,
): Money {
  const store = getStore(state, storeId);

  // A fine-induced closure has a fixed term; nothing is billed until it runs out.
  if (store.status === 'closed' && store.closedUntilDay !== undefined) return 0;

  if (store.status === 'closed') {
    // Suspended for unpaid rent: try to reopen only when the rent is now affordable.
    if (store.cashBalance < store.dailyRent) return 0;
    applyRent(state, storeId);
    report.rentPaid = store.dailyRent;
  } else {
    const op = applyRent(state, storeId);
    if (op.status === 'posted') {
      report.rentPaid = op.amount;
    } else {
      report.suspended = true;
      // A closed store still owes nothing else; electricity and wages stop with it.
      return 0;
    }
  }

  const power = applyElectricity(state, storeId);
  if (power) report.electricityPaid = power.cashDelta * -1;

  const guard = applySecurityWage(state, storeId);
  if (guard) report.securityPaid = guard.cashDelta * -1;

  const wages = payStaffWages(state, storeId, report);

  return report.rentPaid + report.electricityPaid + report.securityPaid + wages;
}

/** Pay every hired role its daily wage, in a stable order. */
function payStaffWages(state: GameState, storeId: Id, report: DayReport): Money {
  let total = 0;
  for (const role of ['seller', 'buyer'] as StaffRole[]) {
    const op = applyStaffWage(state, storeId, role);
    if (!op) continue;
    const paid = op.cashDelta * -1;
    report.staffWages += paid;
    total += paid;
  }
  return total;
}

/** Sum of a store's units sold so far on the given day, from the posted journal. */
export function soldUnitsToday(state: GameState, storeId: Id, gameDay: number): Map<Id, number> {
  const sold = new Map<Id, number>();
  for (const op of state.operations) {
    if (op.storeId !== storeId || op.gameDay !== gameDay || op.status !== 'posted') continue;
    if (op.type !== 'sale') continue;
    for (const item of op.items) {
      sold.set(item.productId, (sold.get(item.productId) ?? 0) + item.quantity);
    }
  }
  return sold;
}

export interface CloseDayOptions {
  /**
   * First hour still to trade. Hours before it are taken as already traded hour by
   * hour through `runStoreHour` (the timer-driven path), so closing a day never sells
   * the same customer twice.
   */
  fromHour?: number;
}

/**
 * Close exactly one game day across every store.
 *
 * Runs the remaining hours in one go — this is the path used by the fast-forward
 * simulation and by the "end the day" button. The hourly UI path calls `runStoreHour`
 * for each hour and then closes the day with `fromHour = HOURS_PER_DAY`.
 *
 * There is no rng parameter on purpose: every stream is derived from the day seed, so
 * the same state always produces the same day. Reproducibility no longer depends on
 * the caller threading a generator through in the right order.
 */
export function closeDay(
  state: GameState,
  options: CloseDayOptions = {},
): { reports: DayReport[]; operations: number } {
  const before = state.operations.length;
  const reports: DayReport[] = [];
  const fromHour = Math.max(0, Math.min(HOURS_PER_DAY, Math.floor(options.fromHour ?? 0)));
  const gameDay = state.meta.currentGameDay;

  for (const store of state.stores) {
    const plan = planDay(state, store.id);
    const report = emptyReport(store.id, store.name, gameDay);
    // Sales of the hours that ran before this call must not be sold a second time.
    const soldToday = fromHour > 0 ? soldUnitsToday(state, store.id, gameDay) : new Map<Id, number>();

    for (let hour = fromHour; hour < HOURS_PER_DAY; hour += 1) {
      const hourResult = runStoreHour(state, store.id, hour, plan, soldToday);
      report.customers += hourResult.customers;
      report.servedCustomers += hourResult.served;
      report.turnedAwayCustomers += hourResult.turnedAway;
      report.revenue += hourResult.revenue;
      report.theftValue += hourResult.theftValue;
      report.theftUnits += hourResult.theftUnits;
      report.finePaid += hourResult.finePaid;
      report.closedByFine = report.closedByFine || hourResult.closedByFine;
    }

    // Reconcile what customers asked for against what they actually got.
    const soldByProduct = new Map<Id, number>();
    let salesCount = 0;
    let cogs = 0;
    let grossProfit = 0;

    for (const op of state.operations) {
      if (op.storeId !== store.id || op.gameDay !== report.gameDay) continue;
      if (op.type !== 'sale' || op.status !== 'posted') continue;
      salesCount += 1;
      cogs += op.cogs;
      grossProfit += op.grossProfit;
      for (const item of op.items) {
        soldByProduct.set(item.productId, (soldByProduct.get(item.productId) ?? 0) + item.quantity);
      }
    }

    for (const sample of plan.samples) {
      const fulfilled = soldByProduct.get(sample.productId) ?? 0;
      sample.fulfilledQty = fulfilled;
      sample.lostQty = Math.max(0, sample.requestedQty - fulfilled);
      report.unitsSold += fulfilled;
      report.lostUnits += sample.lostQty;
    }

    // COGS and gross profit are read back from the journal rather than recomputed,
    // so the report can never disagree with the operations it summarises.
    report.salesCount = salesCount;
    report.cogs = cogs;
    report.grossProfit = grossProfit;

    // When earlier hours were traded outside this call, the whole day is rebuilt from
    // the journal and the plan instead: the hour loop only saw the tail of the day.
    if (fromHour > 0) {
      report.customers = Math.max(plan.customers, salesCount);
      report.servedCustomers = salesCount;
      report.turnedAwayCustomers = Math.max(0, report.customers - salesCount);
      report.revenue = 0;
      report.theftValue = 0;
      report.theftUnits = 0;
      report.finePaid = 0;
      report.closedByFine = false;

      for (const op of state.operations) {
        if (op.storeId !== store.id || op.gameDay !== report.gameDay || op.status !== 'posted') {
          continue;
        }
        if (op.type === 'sale') {
          report.revenue += op.revenue;
        } else if (op.type === 'theft' && op.meta && 'lostValue' in op.meta) {
          report.theftValue += op.meta.lostValue;
          report.theftUnits += op.meta.units;
        } else if (op.type === 'expense' && op.meta && 'fine' in op.meta) {
          report.finePaid += op.cashDelta * -1;
          report.closedByFine = true;
        }
      }
    }

    recordDemand(state, store.id, report.gameDay, plan.samples);
    reports.push(report);
  }

  // Automation runs after trading so it reacts to the stock the day left behind.
  // A buyer on the payroll does the same by hand, only for the everyday essentials.
  for (const report of reports) {
    const store = getStore(state, report.storeId);
    if (store.status !== 'active' || !store.staff.buyer) continue;
    for (const event of runStaffRestock(state, report.storeId)) {
      if (event.status === 'ordered') {
        report.automationOrdered += 1;
        report.automationAmount += event.amount;
      } else if (event.status === 'rejected') {
        report.automationRejected += 1;
      }
    }
  }

  for (const event of runAutomation(state)) {
    const target = reports.find((r) => r.storeId === event.storeId);
    if (!target) continue;
    if (event.status === 'ordered') {
      target.automationOrdered += 1;
      target.automationAmount += event.amount;
    } else if (event.status === 'rejected') {
      target.automationRejected += 1;
    }
  }

  for (const report of reports) {
    chargeDailyCosts(state, report.storeId, report);
    applyReputationDay(state, report.storeId, {
      customers: report.customers,
      turnedAway: report.turnedAwayCustomers,
    });
    report.reputation = getStore(state, report.storeId).reputation;
  }

  updateDemandModels(state);
  refreshCustomerBases(state);

  state.meta.currentGameDay += 1;
  state.meta.currentHour = 0;
  state.meta.updatedAt = nowIso();

  // Fine-induced closures expire after their term; the shop reopens on the next day.
  for (const store of state.stores) {
    if (store.status === 'closed' && store.closedUntilDay !== undefined) {
      if (state.meta.currentGameDay > store.closedUntilDay) {
        store.status = 'active';
        store.closedUntilDay = undefined;
      }
    }
  }

  // The goal is judged after the day counter moves, so a run that finishes on the
  // last trade of a day records the day it actually finished on.
  judgeGoal(state);

  return { reports, operations: state.operations.length - before };
}

export interface SimulationOptions {
  days: number;
  seed?: number;
}

/**
 * Generate a large stream of operations for several game days.
 * The seed is rotated after the run so the next batch differs while every run
 * stays reproducible from a known (state, seed) pair.
 */
export function runSimulation(state: GameState, options: SimulationOptions): SimulationResult {
  const days = Math.max(1, Math.floor(options.days));
  const seed = options.seed ?? state.meta.simulationSeed;

  const batch: SimulationBatch = {
    id: `batch-${state.nextSequence}`,
    startedAt: nowIso(),
    startGameDay: state.meta.currentGameDay,
    requestedDays: days,
    completedDays: 0,
    createdOperationsCount: 0,
    status: 'running',
    seed,
  };
  state.nextSequence += 1;
  state.batches.push(batch);

  const result: SimulationResult = {
    batch,
    days: [],
    operationsCreated: 0,
    revenue: 0,
    cogs: 0,
    grossProfit: 0,
    opexPaid: 0,
    automationOrders: 0,
    automationRejected: 0,
    automationAmount: 0,
    unitsSold: 0,
    lostUnits: 0,
    customers: 0,
    theftValue: 0,
  };

  for (let i = 0; i < days; i += 1) {
    const { reports, operations } = closeDay(state);
    batch.completedDays += 1;
    result.operationsCreated += operations;

    for (const r of reports) {
      result.days.push(r);
      result.revenue += r.revenue;
      result.cogs += r.cogs;
      result.grossProfit += r.grossProfit;
      result.unitsSold += r.unitsSold;
      result.lostUnits += r.lostUnits;
      result.customers += r.customers;
      result.theftValue += r.theftValue;
      result.automationOrders += r.automationOrdered;
      result.automationRejected += r.automationRejected;
      result.automationAmount += r.automationAmount;
      result.opexPaid += r.rentPaid + r.electricityPaid + r.securityPaid + r.staffWages + r.finePaid;
    }
  }

  batch.finishedAt = nowIso();
  batch.createdOperationsCount = result.operationsCreated;
  batch.status = batch.completedDays === days ? 'completed' : 'partial';
  state.meta.simulationSeed = rotateSeed(seed);
  state.meta.updatedAt = nowIso();

  return result;
}

export interface HourTraffic {
  hour: number;
  customers: number;
  /** Share of the day's footfall, 0..1. */
  share: number;
}

/**
 * Expected footfall per hour for the dashboard chart. Pure: it reads the store's
 * customer base and the traffic profile, and draws no random numbers.
 */
export function hourTrafficProfile(state: GameState, storeId: Id): HourTraffic[] {
  const store = getStore(state, storeId);
  const hours = splitCustomersByHour(store.dailyCustomerBase);

  return hours.map((customers, hour) => ({
    hour,
    customers,
    share: HOUR_TRAFFIC[hour] / HOUR_TRAFFIC_SUM,
  }));
}

/** Total units currently on a store's shelves. */
export function shelfUnits(state: GameState, storeId: Id): number {
  return totalStockQty(state, storeId);
}

export interface DayForecast {
  storeId: Id;
  storeName: string;
  status: 'active' | 'closed';
  expectedUnits: number;
  expectedCustomers: number;
  availableUnits: number;
  expectedRevenue: Money;
  expectedLostUnits: number;
  lowStock: Array<{ productId: Id; stockQty: number; expected: number }>;
}

/**
 * "What would tomorrow bring" estimate for the dashboard. Reads the same demand
 * model, so it already reflects adaptation, and never mutates state.
 */
export function forecastDay(state: GameState): DayForecast[] {
  const out: DayForecast[] = [];

  for (const store of state.stores) {
    if (store.status !== 'active') {
      out.push({
        storeId: store.id,
        storeName: store.name,
        status: 'closed',
        expectedUnits: 0,
        expectedCustomers: 0,
        availableUnits: 0,
        expectedRevenue: 0,
        expectedLostUnits: 0,
        lowStock: [],
      });
      continue;
    }

    let expectedUnits = 0;
    let availableUnits = 0;
    let expectedRevenue = 0;
    let expectedLostUnits = 0;
    const lowStock: DayForecast['lowStock'] = [];

    for (const sp of state.storeProducts) {
      if (sp.storeId !== store.id) continue;
      const expected = expectedDailyDemand(state, store.id, sp.productId);
      expectedUnits += expected;
      availableUnits += sp.stockQty;
      expectedRevenue += Math.min(expected, sp.stockQty) * sp.salePrice;
      expectedLostUnits += Math.max(0, expected - sp.stockQty);
      if (sp.stockQty <= expected) {
        lowStock.push({ productId: sp.productId, stockQty: sp.stockQty, expected });
      }
    }

    out.push({
      storeId: store.id,
      storeName: store.name,
      status: 'active',
      expectedUnits,
      expectedCustomers: Math.round((expectedUnits / AVG_BASKET_UNITS) * trafficFactorOf(store)),
      availableUnits,
      expectedRevenue,
      expectedLostUnits,
      lowStock,
    });
  }
  return out;
}

/** Compact digest of a simulation run for the UI summary card. */
export function summarizeRun(result: SimulationResult) {
  const best = [...result.days].sort((a, b) => b.revenue - a.revenue)[0] ?? null;
  return {
    days: result.batch.completedDays,
    operations: result.operationsCreated,
    revenue: result.revenue,
    cogs: result.cogs,
    grossProfit: result.grossProfit,
    opexPaid: result.opexPaid,
    netCashEffect: result.grossProfit - result.opexPaid,
    unitsSold: result.unitsSold,
    lostUnits: result.lostUnits,
    customers: result.customers,
    theftValue: result.theftValue,
    automationOrders: result.automationOrders,
    automationRejected: result.automationRejected,
    automationAmount: result.automationAmount,
    bestDay: best,
  };
}