import type { Money, StoreFormat } from './types.js';

export const START_CASH: Money = 30000;

export interface StageConfig {
  key: 'kiosk' | 'shop' | 'supermarket' | 'chain';
  format: StoreFormat;
  dailyOperatingCost: Money;
  dailyCustomerBase: number;
  productSlots: number;
  maxAutoRulesPerStore: number;
}

export const STAGE_CONFIG: Record<StageConfig['key'], StageConfig> = {
  kiosk:       { key: 'kiosk',       format: 'kiosk',       dailyOperatingCost: 10,  dailyCustomerBase: 6,  productSlots: 8,  maxAutoRulesPerStore: 0 },
  shop:        { key: 'shop',        format: 'grocery',     dailyOperatingCost: 50,  dailyCustomerBase: 15, productSlots: 15, maxAutoRulesPerStore: 2 },
  supermarket: { key: 'supermarket', format: 'supermarket', dailyOperatingCost: 200, dailyCustomerBase: 40, productSlots: 22, maxAutoRulesPerStore: 5 },
  chain:       { key: 'chain',       format: 'supermarket', dailyOperatingCost: 400, dailyCustomerBase: 80, productSlots: 99, maxAutoRulesPerStore: 99 },
};

export interface ProgressionRule {
  from: StageConfig['key'];
  to: StageConfig['key'];
  minRevenue: Money;
  minSalesCount: number;
  minCashTotal: Money;
  minCashSource: Money;
  costUpgrade: Money;
  costOpening: Money;
  openingCapital: Money;
}

export const PROGRESSION: ProgressionRule[] = [
  { from: 'kiosk',       to: 'shop',        minRevenue: 75000,  minSalesCount: 20,  minCashTotal: 18000,  minCashSource: 18000, costUpgrade: 8000,  costOpening: 0,     openingCapital: 0 },
  { from: 'shop',        to: 'supermarket', minRevenue: 200000, minSalesCount: 60,  minCashTotal: 70000,  minCashSource: 35000, costUpgrade: 0,     costOpening: 15000, openingCapital: 20000 },
  { from: 'supermarket', to: 'chain',       minRevenue: 300000, minSalesCount: 80,  minCashTotal: 150000, minCashSource: 60000, costUpgrade: 0,     costOpening: 15000, openingCapital: 20000 },
];