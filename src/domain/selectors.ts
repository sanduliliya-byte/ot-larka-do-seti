// Read-only helpers over GameState. Domain services use these instead of
// repeating find() chains; UI projections use them too.

import type {
  BusinessStage, GameState, Id, Operation, Product, Store, StoreProduct,
} from './types.js';
import { PRODUCT_CATALOGUE, STAGE_CONFIG, STAGE_ORDER, productSeed, toProduct } from './schema.js';

export function getStore(state: GameState, storeId: Id): Store {
  const store = state.stores.find((s) => s.id === storeId);
  if (!store) throw new Error(`store not found: ${storeId}`);
  return store;
}

export function getProduct(state: GameState, productId: Id): Product {
  const product = state.products.find((p) => p.id === productId);
  if (!product) throw new Error(`product not found: ${productId}`);
  return product;
}

export function getStoreProduct(state: GameState, storeId: Id, productId: Id): StoreProduct {
  const sp = state.storeProducts.find((p) => p.storeId === storeId && p.productId === productId);
  if (!sp) throw new Error(`storeProduct not found: ${storeId}/${productId}`);
  return sp;
}

export function findStoreProduct(state: GameState, storeId: Id, productId: Id): StoreProduct | undefined {
  return state.storeProducts.find((p) => p.storeId === storeId && p.productId === productId);
}

/** Every catalogue item, built from the seed list. */
export function fullCatalogue(): Product[] {
  return PRODUCT_CATALOGUE.map(toProduct);
}

/**
 * Whether a catalogue item is on sale in this run at all.
 *
 * Age-gated items are decided once, when the run starts, and are then simply absent:
 * they are never stocked, never asked for, and never appear in a forecast.
 */
export function isProductAllowed(state: GameState, productId: Id): boolean {
  const seed = productSeed(productId);
  if (!seed?.adult) return true;
  return state.meta.adultContent === true;
}

/**
 * Catalogue items this run may carry: unlocked by stage, and age-appropriate.
 * This is the list used to build assortments; `fullCatalogue` is for reference UI.
 */
export function assortmentCatalogue(state: GameState): Product[] {
  const maxIndex = STAGE_ORDER.indexOf(state.meta.stage);
  return fullCatalogue().filter(
    (p) =>
      p.isActive &&
      STAGE_ORDER.indexOf(p.availableFromStage) <= maxIndex &&
      isProductAllowed(state, p.id),
  );
}

/** Catalogue items unlocked at or below the given stage. */
export function catalogueAtStage(stage: BusinessStage): Product[] {
  const maxIndex = STAGE_ORDER.indexOf(stage);
  return fullCatalogue().filter((p) => STAGE_ORDER.indexOf(p.availableFromStage) <= maxIndex);
}

/** Products a store may carry: unlocked by stage and present in its assortment. */
export function storeCatalogue(state: GameState, storeId: Id): Product[] {
  const maxIndex = STAGE_ORDER.indexOf(state.meta.stage);
  return fullCatalogue().filter(
    (p) =>
      p.isActive &&
      STAGE_ORDER.indexOf(p.availableFromStage) <= maxIndex &&
      !!findStoreProduct(state, storeId, p.id),
  );
}

export function storeProductsOf(state: GameState, storeId: Id): StoreProduct[] {
  return state.storeProducts.filter((p) => p.storeId === storeId);
}

export function postedOperations(state: GameState, storeId?: Id): Operation[] {
  return state.operations.filter(
    (op) => op.status === 'posted' && (storeId === undefined || op.storeId === storeId),
  );
}

/** A sale that dumped stock back to the supplier rather than serving a customer. */
export function isLiquidation(op: Operation): boolean {
  if (op.type !== 'sale') return false;
  const meta = op.meta as { liquidation?: boolean } | undefined;
  return meta?.liquidation === true;
}

export function totalCash(state: GameState): number {
  return state.stores.reduce((acc, s) => acc + s.cashBalance, 0);
}

export function inventoryValue(state: GameState, storeId?: Id): number {
  return state.storeProducts
    .filter((sp) => storeId === undefined || sp.storeId === storeId)
    .reduce((acc, sp) => acc + sp.inventoryValue, 0);
}

export function totalStockQty(state: GameState, storeId?: Id): number {
  return state.storeProducts
    .filter((sp) => storeId === undefined || sp.storeId === storeId)
    .reduce((acc, sp) => acc + sp.stockQty, 0);
}

export function maxAutoRules(state: GameState): number {
  return STAGE_CONFIG[state.meta.stage].maxAutoRulesPerStore;
}

export interface TheftTotals {
  /** Goods walked out, at book value. */
  lostValue: number;
  units: number;
  incidents: number;
}

/**
 * Theft summed over the whole journal, or over one store.
 *
 * Read from the journal rather than from a counter: theft is a posted operation
 * like any other, so a reloaded save and a reconciled ledger agree by construction.
 */
export function theftTotals(state: GameState, storeId?: Id): TheftTotals {
  let lostValue = 0;
  let units = 0;
  let incidents = 0;

  for (const op of state.operations) {
    if (op.type !== 'theft' || op.status !== 'posted') continue;
    if (storeId !== undefined && op.storeId !== storeId) continue;

    // Operation.meta is a union across every operation type, so the theft fields
    // are narrowed by presence rather than by op.type, which does not carry over.
    const meta = op.meta;
    if (!meta || !('lostValue' in meta)) continue;

    incidents += 1;
    units += meta.units;
    lostValue += meta.lostValue;
  }

  return { lostValue, units, incidents };
}