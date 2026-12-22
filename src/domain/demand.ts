// Demand generation and adaptation (SPEC section 8).
//
// Model: expected daily units for a product =
//     round(Product.baseDailyDemand * StageConfig.demandScale * DemandModel.demandFactor)
//
// `baseDailyDemand` is the kiosk-stage baseline, `demandScale` grows it with the
// business stage, `demandFactor` is what the adaptation learns. The learned factor
// only ever affects FUTURE demand: posted operations are never rewritten.

import type { GameState, Id, Store } from './types.js';
import type { Rng } from './rng.js';
import { randAround } from './rng.js';
import {
  AVG_BASKET_UNITS, DEMAND_ADAPTATION, FOOTFALL_PER_UNIT, REPUTATION, STAGE_CONFIG,
} from './schema.js';
import { findStoreProduct, getProduct, getStore, storeCatalogue } from './selectors.js';

export interface DemandSample {
  productId: Id;
  requestedQty: number;
  fulfilledQty: number;
  lostQty: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function clampFactor(v: number): number {
  const { minFactor, maxFactor } = DEMAND_ADAPTATION;
  return Math.min(maxFactor, Math.max(minFactor, v));
}

/** Baseline expected daily demand for a product at the store's current stage. */
export function baselineDemand(state: GameState, productId: Id): number {
  const product = getProduct(state, productId);
  const scale = STAGE_CONFIG[state.meta.stage].demandScale;
  return product.baseDailyDemand * scale;
}

/** Expected daily demand including the learned adaptation factor. */
export function expectedDailyDemand(state: GameState, storeId: Id, productId: Id): number {
  const base = baselineDemand(state, productId);
  const factor = demandFactorOf(state, storeId, productId);
  return Math.max(0, Math.round(base * factor));
}

export function demandFactorOf(state: GameState, storeId: Id, productId: Id): number {
  const model = state.demandModels.find(
    (m) => m.storeId === storeId && m.productId === productId,
  );
  return model?.isEnabled === false ? 1 : (model?.demandFactor ?? DEMAND_ADAPTATION.defaultFactor);
}

/**
 * Create demand models for every carried product and refresh baselines after a
 * stage change. The learned factor is preserved: baselines and realised demand
 * scale together, so the observed ratio stays meaningful.
 */
export function syncDemandModels(state: GameState): void {
  const now = nowIso();
  for (const store of state.stores) {
    for (const product of storeCatalogue(state, store.id)) {
      const base = baselineDemand(state, product.id);
      const existing = state.demandModels.find(
        (m) => m.storeId === store.id && m.productId === product.id,
      );
      if (existing) {
        existing.baselineDailyDemand = base;
        existing.updatedAt = now;
      } else {
        state.demandModels.push({
          id: `dm-${store.id}-${product.id}`,
          storeId: store.id,
          productId: product.id,
          algorithmVersion: 1,
          windowDays: DEMAND_ADAPTATION.windowDays,
          sampleDays: 0,
          baselineDailyDemand: base,
          averageRequestedDemand: base,
          demandFactor: DEMAND_ADAPTATION.defaultFactor,
          isEnabled: true,
          updatedAt: now,
        });
      }
    }
  }
  // Drop models for products the store no longer carries.
  state.demandModels = state.demandModels.filter((m) =>
    !!findStoreProduct(state, m.storeId, m.productId),
  );
}

/**
 * Draw one day of customer demand for a store. Every carried product gets a record,
 * including zero-demand days: a product nobody asked for must learn to be unpopular.
 * A closed store draws nothing.
 */
export function generateDayDemand(state: GameState, store: Store, rng: Rng): DemandSample[] {
  if (store.status !== 'active') return [];
  const samples: DemandSample[] = [];
  for (const product of storeCatalogue(state, store.id)) {
    const expected = expectedDailyDemand(state, store.id, product.id);
    samples.push({
      productId: product.id,
      requestedQty: randAround(rng, expected, 0.4),
      fulfilledQty: 0,
      lostQty: 0,
    });
  }
  return samples;
}

/**
 * The footfall multiplier in force for this run. It is a player setting, so it
 * lives in the save; a run created before the setting existed falls back to the
 * default instead of drawing an empty street.
 */
export function footfallOf(state: GameState): number {
  const value = state.meta.footfallScale;
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : FOOTFALL_PER_UNIT;
}

/**
 * Crowd size for the visual scene, derived from expected demand rather than stored
 * by hand: one customer basket holds about AVG_BASKET_UNITS units.
 */
export function refreshCustomerBases(state: GameState): void {
  const footfall = footfallOf(state);
  for (const store of state.stores) {
    let totalUnits = 0;
    for (const sp of state.storeProducts) {
      if (sp.storeId !== store.id) continue;
      totalUnits += expectedDailyDemand(state, store.id, sp.productId);
    }
    store.dailyCustomerBase = Math.max(
      0,
      Math.round((totalUnits / AVG_BASKET_UNITS) * footfall * trafficFactorOf(store)),
    );
  }
}

/**
 * How much of the crowd still shows up. A shop that repeatedly runs out of stock
 * loses regulars: at reputation 0 only `minTrafficFactor` of the visitors remain.
 */
export function trafficFactorOf(store: Store): number {
  const rep = Math.min(REPUTATION.max, Math.max(REPUTATION.min, store.reputation));
  const share = rep / REPUTATION.max;
  return REPUTATION.minTrafficFactor + (1 - REPUTATION.minTrafficFactor) * share;
}

/**
 * End-of-day reputation update. Every customer who left without their goods costs a
 * point; a day where nobody was turned away restores a couple, and a hired seller
 * keeps the counter friendly so the crowd recovers faster.
 */
export function applyReputationDay(
  state: GameState,
  storeId: Id,
  report: { customers: number; turnedAway: number },
): void {
  const store = getStore(state, storeId);
  if (report.customers <= 0) return;

  const loss = report.turnedAway * REPUTATION.lossPerTurnedAway;
  const gain =
    report.turnedAway === 0
      ? REPUTATION.gainPerCleanDay + (store.staff.seller ? REPUTATION.gainPerSellerBonus : 0)
      : 0;

  store.reputation = Math.min(
    REPUTATION.max,
    Math.max(REPUTATION.min, store.reputation - loss + gain),
  );
}

/** Persist the day's realised demand, including zero-demand days. */
export function recordDemand(
  state: GameState,
  storeId: Id,
  gameDay: number,
  samples: DemandSample[],
): void {
  for (const s of samples) {
    state.demandRecords.push({
      id: `dr-${storeId}-${gameDay}-${s.productId}`,
      storeId,
      productId: s.productId,
      gameDay,
      requestedQty: s.requestedQty,
      fulfilledQty: s.fulfilledQty,
      lostQty: s.lostQty,
    });
  }
}

/**
 * Refit every model on the trailing window of completed days.
 * Learning uses `requestedQty`, not `fulfilledQty`: a product that was often
 * out of stock must not be reported as unpopular.
 */
export function updateDemandModels(state: GameState): void {
  const { windowDays, minSampleDays, smoothingOld, smoothingObserved } = DEMAND_ADAPTATION;
  const currentDay = state.meta.currentGameDay;
  const fromDay = currentDay - windowDays;
  const now = nowIso();

  for (const model of state.demandModels) {
    if (!model.isEnabled) continue;
    const records = state.demandRecords.filter(
      (r) =>
        r.storeId === model.storeId &&
        r.productId === model.productId &&
        r.gameDay >= fromDay &&
        r.gameDay < currentDay,
    );
    model.sampleDays = records.length;
    if (records.length >= minSampleDays) {
      const total = records.reduce((acc, r) => acc + r.requestedQty, 0);
      const average = total / records.length;
      model.averageRequestedDemand = average;
      const observed =
        model.baselineDailyDemand > 0 ? average / model.baselineDailyDemand : 1;
      const blended =
        smoothingOld * model.demandFactor + smoothingObserved * observed;
      model.demandFactor = clampFactor(blended);
      model.lastUpdatedGameDay = currentDay;
    }
    model.updatedAt = now;
  }
}

/** Reset adaptation for one product/store pair. History is kept for audit. */
export function resetAdaptationFor(state: GameState, storeId: Id, productId: Id): void {
  const model = state.demandModels.find(
    (m) => m.storeId === storeId && m.productId === productId,
  );
  if (!model) return;
  model.demandFactor = DEMAND_ADAPTATION.defaultFactor;
  model.averageRequestedDemand = model.baselineDailyDemand;
  model.sampleDays = 0;
  model.lastUpdatedGameDay = undefined;
  model.updatedAt = nowIso();
}

/** Reset every adaptation parameter and drop the observation history. */
export function resetAllAdaptation(state: GameState): void {
  const now = nowIso();
  for (const model of state.demandModels) {
    model.demandFactor = DEMAND_ADAPTATION.defaultFactor;
    model.averageRequestedDemand = model.baselineDailyDemand;
    model.sampleDays = 0;
    model.lastUpdatedGameDay = undefined;
    model.updatedAt = now;
  }
  state.demandRecords = [];
}

/** Human readable summary of how far a model has drifted from baseline. */
export function adaptationSummary(state: GameState, storeId: Id) {
  return state.demandModels
    .filter((m) => m.storeId === storeId)
    .map((m) => {
      const product = getProduct(state, m.productId);
      return {
        productId: m.productId,
        productName: product.name,

        baselineDailyDemand: Math.round(m.baselineDailyDemand * 10) / 10,
        averageRequestedDemand: Math.round(m.averageRequestedDemand * 10) / 10,
        demandFactor: Math.round(m.demandFactor * 100) / 100,
        sampleDays: m.sampleDays,
        expectedDailyDemand: expectedDailyDemand(state, storeId, m.productId),
        lastUpdatedGameDay: m.lastUpdatedGameDay ?? null,
      };
    });
}