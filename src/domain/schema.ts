// Numeric model of the game: catalogue, stage configuration, progression thresholds.
// Balancing lives here so it can be tuned in one place. See SPEC.md sections 3 and 8.

import type {
  BusinessStage, CustomerKind, Money, Product, StaffRole, StaffTier, StoreFormat,
} from './types.js';

export const SCHEMA_VERSION = 2;
export const START_CASH: Money = 30000;

/** Average number of units in one customer basket. Drives the visual crowd size. */
export const AVG_BASKET_UNITS = 2.55;

/** A game day is 24 in-game hours. */
export const HOURS_PER_DAY = 24;

/**
 * How many people walk past the door for every unit of demand the shop carries.
 *
 * Demand decides how much can be sold; this decides how many people are on the
 * street to buy it. Most of them buy, a few browse and leave empty-handed — which
 * is why the number is deliberately above one basket per unit of demand.
 *
 * It is a starting point, not a law: the player can tune the footfall in the
 * settings, and the chosen value travels in `GameMeta.footfallScale`.
 */
export const FOOTFALL_PER_UNIT = 1.8;

/** The footfall multiplier the player may dial down to. */
export const FOOTFALL_MIN = 0.5;

/** ...and up to. */
export const FOOTFALL_MAX = 5;

/**
 * Relative footfall per hour of the day. Values are weights, not counts: they are
 * normalised by their sum, so the daily total still equals the store's customer base.
 * Night is nearly empty, the evening peak (18:00-20:00) is the busiest.
 */
export const HOUR_TRAFFIC: readonly number[] = [
  0.04, 0.02, 0.02, 0.02, 0.03, 0.08, // 00-05
  0.16, 0.32, 0.52, 0.56, 0.54, 0.60, // 06-11
  0.86, 0.78, 0.52, 0.48, 0.56, 0.72, // 12-17
  0.96, 1.00, 0.84, 0.62, 0.38, 0.16, // 18-23
];

/** Sum of HOUR_TRAFFIC, precomputed so the hourly split is a plain division. */
export const HOUR_TRAFFIC_SUM = HOUR_TRAFFIC.reduce((a, b) => a + b, 0);

/**
 * Split a day's customer count across the 24 hours.
 *
 * Uses the largest-remainder method so the hourly counts always add up to exactly
 * `total`: rounding each hour independently would silently invent or lose customers.
 */
export function splitCustomersByHour(total: number): number[] {
  if (total <= 0) return new Array(HOURS_PER_DAY).fill(0);

  const exact = HOUR_TRAFFIC.map((w) => (total * w) / HOUR_TRAFFIC_SUM);
  const hours = exact.map((v) => Math.floor(v));
  let left = total - hours.reduce((a, b) => a + b, 0);

  // Hand out the leftovers to the hours with the biggest fractional part.
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac);

  let k = 0;
  while (left > 0 && k < order.length * 2) {
    hours[order[k % order.length].i] += 1;
    left -= 1;
    k += 1;
  }

  return hours;
}

/**
 * The win condition. Reaching the top stage is necessary but not enough: the player
 * also has to turn the network into this much net worth. Net worth is cash + stock at
 * book value + the owner's wallet, because money spent on stock is not lost and money
 * taken out is still the player's.
 */
export const GOAL_NET_WORTH: Money = 1_000_000;

/** The stage that counts as "the game is finished". */
export const FINAL_STAGE: BusinessStage = 'chain';

/**
 * Share of the supplier cost recovered when stock is dumped back to the supplier.
 * This is the escape hatch from a dead end: an empty till plus an empty owner wallet
 * would otherwise make a suspended store unrecoverable forever.
 */
export const LIQUIDATION_DISCOUNT = 0.5;

export interface StageConfig {
  key: BusinessStage;
  format: StoreFormat;
  /** Rent charged per completed day. Unpaid rent is what suspends a store. */
  dailyRent: Money;
  /** Base electricity, charged every day the store trades. */
  electricityBase: Money;
  /** Extra electricity per unit on the shelf: refrigeration and lighting. */
  electricityPerUnit: number;
  /** Share of visitors who leave with unpaid goods. Zero at a kiosk. */
  theftRate: number;
  /** Daily guard wage, and the share of theft it removes. */
  securityCost: Money;
  securityReduction: number;
  /** Multiplier applied to Product.baseDailyDemand at this stage. */
  demandScale: number;
  /** How many catalogue items may be carried. */
  productSlots: number;
  maxAutoRulesPerStore: number;
  label: string;
}

export const STAGE_ORDER: BusinessStage[] = ['kiosk', 'shop', 'supermarket', 'chain'];

export const STAGE_CONFIG: Record<BusinessStage, StageConfig> = {
  kiosk: {
    key: 'kiosk',
    format: 'kiosk',
    dailyRent: 10,
    electricityBase: 2,
    electricityPerUnit: 0.01,
    theftRate: 0,
    securityCost: 0,
    securityReduction: 0,
    demandScale: 1,
    productSlots: 10,
    maxAutoRulesPerStore: 0,
    label: 'Ларёк',
  },
  shop: {
    key: 'shop',
    format: 'grocery',
    dailyRent: 50,
    electricityBase: 12,
    electricityPerUnit: 0.02,
    theftRate: 0.02,
    securityCost: 300,
    securityReduction: 0.6,
    demandScale: 1.8,
    productSlots: 20,
    maxAutoRulesPerStore: 2,
    label: 'Магазин',
  },
  supermarket: {
    key: 'supermarket',
    format: 'supermarket',
    dailyRent: 200,
    electricityBase: 45,
    electricityPerUnit: 0.03,
    theftRate: 0.05,
    securityCost: 800,
    securityReduction: 0.7,
    demandScale: 2.8,
    productSlots: 32,
    maxAutoRulesPerStore: 5,
    label: 'Супермаркет',
  },
  chain: {
    key: 'chain',
    format: 'supermarket',
    dailyRent: 400,
    electricityBase: 90,
    electricityPerUnit: 0.04,
    theftRate: 0.07,
    securityCost: 1500,
    securityReduction: 0.75,
    demandScale: 4,
    productSlots: 32,
    maxAutoRulesPerStore: 99,
    label: 'Торговая сеть',
  },
};

/**
 * Electricity for one store: a fixed base plus a per-unit charge for what sits on
 * the shelves. Overstocking therefore costs money, which is the point of the line.
 */
export function electricityCost(
  base: Money,
  perUnit: number,
  unitsOnShelf: number,
): Money {
  return Math.round(base + perUnit * Math.max(0, unitsOnShelf));
}

export interface ProgressionRule {
  from: BusinessStage;
  to: BusinessStage;
  /** Cumulative revenue across the whole network required to unlock. */
  minRevenue: Money;
  minSalesCount: number;
  /** Total cash of all stores required. */
  minCashTotal: Money;
  /** Cash that must sit in the store paying for the expansion. */
  minCashSource: Money;
  /** Paid as a `stage_upgrade` operation (0→1 only). */
  costUpgrade: Money;
  /** Paid as an `opening` operation (1→2, 2→3). */
  costOpening: Money;
  /** Capital transferred to the newly opened store. */
  openingCapital: Money;
  kind: 'upgrade' | 'opening';
  label: string;
  description: string;
}

export const PROGRESSION: ProgressionRule[] = [
  {
    from: 'kiosk',
    to: 'shop',
    minRevenue: 75000,
    minSalesCount: 20,
    minCashTotal: 18000,
    minCashSource: 18000,
    costUpgrade: 8000,
    costOpening: 0,
    openingCapital: 0,
    kind: 'upgrade',
    label: 'Открыть магазин',
    description:
      'Ларёк превращается в полноценный магазин: больше товаров на полке, больше покупателей, доступ к автоматизации закупок.',
  },
  {
    from: 'shop',
    to: 'supermarket',
    minRevenue: 200000,
    minSalesCount: 60,
    minCashTotal: 70000,
    minCashSource: 35000,
    costUpgrade: 0,
    costOpening: 15000,
    openingCapital: 20000,
    kind: 'opening',
    label: 'Открыть супермаркет',
    description:
      'Вторая точка сети. Формат супермаркета: выше спрос и операционные расходы, больше правил автоматизации.',
  },
  {
    from: 'supermarket',
    to: 'chain',
    minRevenue: 300000,
    minSalesCount: 80,
    minCashTotal: 150000,
    minCashSource: 60000,
    costUpgrade: 0,
    costOpening: 15000,
    openingCapital: 20000,
    kind: 'opening',
    label: 'Открыть третью точку',
    description:
      'Третья точка и статус торговой сети. Все точки переходят на ставку расходов сети, автоматизация без ограничений.',
  },
];

export interface ProductSeed {
  id: string;
  name: string;
  category: string;

  description: string;
  supplierUnitCost: Money;
  salePrice: Money;
  baseDailyDemand: number;
  availableFromStage: BusinessStage;
  /**
   * Requires the 18+ setting. Tobacco and alcohol only enter the assortment when the
   * player declared they are an adult; otherwise these products never appear at all.
   */
  adult?: boolean;
}

/**
 * Full catalogue. `baseDailyDemand` is the expected units per day at the kiosk stage.
 * Stage growth is applied as a multiplier (StageConfig.demandScale), so a product
 * unlocked later still scales with the business.
 *
 * The shelf grows with the stage: a kiosk carries ten basics, a shop adds meat and
 * beer, a supermarket adds alcohol, fresh fish and frozen goods.
 */
export const PRODUCT_CATALOGUE: ProductSeed[] = [
  // --- stage 0: kiosk — basics that sell every day ---
  { id: 'bread', name: 'Хлеб', category: 'Еда', description: 'Батон нарезной', supplierUnitCost: 15, salePrice: 25, baseDailyDemand: 10, availableFromStage: 'kiosk' },
  { id: 'milk', name: 'Молоко', category: 'Еда', description: 'Пастеризованное, 1 л', supplierUnitCost: 30, salePrice: 50, baseDailyDemand: 8, availableFromStage: 'kiosk' },
  { id: 'water', name: 'Вода', category: 'Напитки', description: 'Негазированная, 1.5 л', supplierUnitCost: 15, salePrice: 30, baseDailyDemand: 7, availableFromStage: 'kiosk' },
  { id: 'soda', name: 'Лимонад', category: 'Напитки', description: 'Стекло, 0.5 л', supplierUnitCost: 25, salePrice: 55, baseDailyDemand: 6, availableFromStage: 'kiosk' },
  { id: 'sugar', name: 'Сахар', category: 'Еда', description: 'Песок, 1 кг', supplierUnitCost: 40, salePrice: 65, baseDailyDemand: 5, availableFromStage: 'kiosk' },
  { id: 'tea', name: 'Чай', category: 'Напитки', description: 'Чёрный пакетированный', supplierUnitCost: 50, salePrice: 85, baseDailyDemand: 4, availableFromStage: 'kiosk' },
  { id: 'eggs', name: 'Яйца', category: 'Еда', description: 'Упаковка 10 шт', supplierUnitCost: 60, salePrice: 95, baseDailyDemand: 5, availableFromStage: 'kiosk' },
  { id: 'cheese', name: 'Сыр', category: 'Еда', description: 'Полутвёрдый, 200 г', supplierUnitCost: 120, salePrice: 190, baseDailyDemand: 3, availableFromStage: 'kiosk' },
  { id: 'cookies', name: 'Печенье', category: 'Сладости', description: 'Овсяное, 150 г', supplierUnitCost: 45, salePrice: 75, baseDailyDemand: 6, availableFromStage: 'kiosk' },
  { id: 'soap', name: 'Мыло', category: 'Хозтовары', description: 'Душистое брикет', supplierUnitCost: 25, salePrice: 45, baseDailyDemand: 3, availableFromStage: 'kiosk' },

  // --- stage 1: shop — fresh food, beer, snacks ---
  { id: 'coffee', name: 'Кофе', category: 'Напитки', description: 'Молотый, 250 г', supplierUnitCost: 90, salePrice: 150, baseDailyDemand: 4, availableFromStage: 'shop' },
  { id: 'loaf', name: 'Батон', category: 'Еда', description: 'Сдобный, 400 г', supplierUnitCost: 20, salePrice: 35, baseDailyDemand: 5, availableFromStage: 'shop' },
  { id: 'candy', name: 'Конфеты', category: 'Сладости', description: 'Ассорти, 200 г', supplierUnitCost: 70, salePrice: 115, baseDailyDemand: 3, availableFromStage: 'shop' },
  { id: 'pasta', name: 'Макароны', category: 'Еда', description: 'Спагетти, 450 г', supplierUnitCost: 55, salePrice: 90, baseDailyDemand: 3, availableFromStage: 'shop' },
  { id: 'butter', name: 'Масло', category: 'Еда', description: 'Сливочное, 180 г', supplierUnitCost: 80, salePrice: 130, baseDailyDemand: 2, availableFromStage: 'shop' },
  { id: 'sausage', name: 'Колбаса', category: 'Еда', description: 'Варёная, 500 г', supplierUnitCost: 150, salePrice: 240, baseDailyDemand: 2, availableFromStage: 'shop' },
  { id: 'juice', name: 'Сок', category: 'Напитки', description: 'Яблочный, 1 л', supplierUnitCost: 45, salePrice: 75, baseDailyDemand: 3, availableFromStage: 'shop' },
  { id: 'beer', name: 'Пиво', category: 'Алкоголь', description: 'Банка, 0.5 л', supplierUnitCost: 40, salePrice: 75, baseDailyDemand: 5, availableFromStage: 'shop', adult: true },
  { id: 'cigarettes', name: 'Сигареты', category: 'Табак', description: 'Пачка, 20 шт', supplierUnitCost: 90, salePrice: 150, baseDailyDemand: 4, availableFromStage: 'shop', adult: true },
  { id: 'meat', name: 'Мясо', category: 'Мясо и рыба', description: 'Говядина, 1 кг', supplierUnitCost: 380, salePrice: 560, baseDailyDemand: 2, availableFromStage: 'shop' },
  { id: 'chicken', name: 'Курица', category: 'Мясо и рыба', description: 'Окілочки, 1 кг', supplierUnitCost: 180, salePrice: 280, baseDailyDemand: 2, availableFromStage: 'shop' },

  // --- stage 2: supermarket — alcohol, fresh, frozen ---
  { id: 'sparkling', name: 'Газировка', category: 'Напитки', description: 'Многогазированная, 1 л', supplierUnitCost: 30, salePrice: 60, baseDailyDemand: 5, availableFromStage: 'supermarket' },
  { id: 'rice', name: 'Рис', category: 'Еда', description: 'Длиннозёрный, 900 г', supplierUnitCost: 60, salePrice: 100, baseDailyDemand: 3, availableFromStage: 'supermarket' },
  { id: 'buckwheat', name: 'Гречка', category: 'Еда', description: 'Ядрица, 800 г', supplierUnitCost: 70, salePrice: 115, baseDailyDemand: 2, availableFromStage: 'supermarket' },
  { id: 'yogurt', name: 'Йогурт', category: 'Молочка', description: 'Питьевой, 250 мл', supplierUnitCost: 55, salePrice: 95, baseDailyDemand: 3, availableFromStage: 'supermarket' },
  { id: 'chocolate', name: 'Шоколад', category: 'Сладости', description: 'Молочный, 90 г', supplierUnitCost: 85, salePrice: 140, baseDailyDemand: 3, availableFromStage: 'supermarket' },
  { id: 'toothpaste', name: 'Зубная паста', category: 'Хозтовары', description: 'Комплексная защита', supplierUnitCost: 95, salePrice: 160, baseDailyDemand: 2, availableFromStage: 'supermarket' },
  { id: 'shampoo', name: 'Шампунь', category: 'Хозтовары', description: 'Для всех типов, 400 мл', supplierUnitCost: 130, salePrice: 210, baseDailyDemand: 1, availableFromStage: 'supermarket' },
  { id: 'vodka', name: 'Водка', category: 'Алкоголь', description: 'Стандартная, 0.5 л', supplierUnitCost: 320, salePrice: 540, baseDailyDemand: 2, availableFromStage: 'supermarket', adult: true },
  { id: 'wine', name: 'Вино', category: 'Алкоголь', description: 'Стол, 0.75 л', supplierUnitCost: 280, salePrice: 470, baseDailyDemand: 2, availableFromStage: 'supermarket', adult: true },
  { id: 'beef', name: 'Говядина', category: 'Мясо и рыба', description: 'Вырезка, 1 кг', supplierUnitCost: 520, salePrice: 760, baseDailyDemand: 1, availableFromStage: 'supermarket' },
  { id: 'fish', name: 'Рыба', category: 'Мясо и рыба', description: 'Охлаждённая, 1 кг', supplierUnitCost: 300, salePrice: 460, baseDailyDemand: 2, availableFromStage: 'supermarket' },
  { id: 'frozen', name: 'Заморозка', category: 'Мясо и рыба', description: 'Овощная смесь, 900 г', supplierUnitCost: 110, salePrice: 185, baseDailyDemand: 3, availableFromStage: 'supermarket' },
];

export function toProduct(seed: ProductSeed): Product {
  return {
    id: seed.id,
    name: seed.name,
    category: seed.category,
    description: seed.description,

    baseDailyDemand: seed.baseDailyDemand,
    availableFromStage: seed.availableFromStage,
    adult: seed.adult === true,
    isActive: true,
  };
}

export function productSeed(id: string): ProductSeed | undefined {
  return PRODUCT_CATALOGUE.find((p) => p.id === id);
}

export function stageConfig(stage: BusinessStage): StageConfig {
  return STAGE_CONFIG[stage];
}

export function nextStage(stage: BusinessStage): BusinessStage | null {
  const i = STAGE_ORDER.indexOf(stage);
  return i >= 0 && i < STAGE_ORDER.length - 1 ? STAGE_ORDER[i + 1] : null;
}

export function progressionFor(stage: BusinessStage): ProgressionRule | null {
  return PROGRESSION.find((p) => p.from === stage) ?? null;
}

/** Demand adaptation parameters (SPEC section 8.3). */
export const DEMAND_ADAPTATION = {
  windowDays: 7,
  minSampleDays: 3,
  smoothingOld: 0.7,
  smoothingObserved: 0.3,
  minFactor: 0.5,
  maxFactor: 1.8,
  defaultFactor: 1.0,
} as const;

/**
 * Customer reputation, 0..100. Every customer who leaves empty-handed costs a point;
 * a day without a single lost customer restores a couple. Reputation maps linearly to
 * a footfall multiplier: 100 means the full crowd, 0 means only `minTrafficFactor` of it.
 */
export const REPUTATION = {
  start: 100,
  min: 0,
  max: 100,
  lossPerTurnedAway: 1,
  gainPerCleanDay: 2,
  gainPerSellerBonus: 1,
  minTrafficFactor: 0.35,
} as const;

export interface CustomerMixEntry {
  kind: CustomerKind;
  weight: number;
  label: string;
  /** Children do not walk the streets at night. */
  daytimeOnly?: boolean;
}

/** Relative share of each customer kind in the crowd. */
export const CUSTOMER_MIX: readonly CustomerMixEntry[] = [
  { kind: 'woman', weight: 26, label: 'Женщина' },
  { kind: 'man', weight: 24, label: 'Мужчина' },
  { kind: 'child', weight: 15, label: 'Ребёнок', daytimeOnly: true },
  { kind: 'senior', weight: 13, label: 'Пожилой' },
  { kind: 'homeless', weight: 9, label: 'Бездомный' },
  { kind: 'drunk', weight: 13, label: 'Подвыпивший' },
];

/** Hours (inclusive start, exclusive end) when a child may be out shopping. */
export const CHILD_HOURS = { from: 8, to: 21 } as const;

/**
 * In the 18+ run a child now and then reaches for the alcohol or tobacco shelf.
 * Without a seller that request is rung up, and the shop pays for it.
 */
export const CHILD_ADULT_ATTEMPT_CHANCE = 0.1;

/** Fine for selling alcohol or tobacco to a minor. Deliberately brutal. */
export const UNDERAGE_FINE: Money = 25_000;

/** Days a shop stays shut after an underage sale, unless overridden in settings. */
export const DEFAULT_UNDERAGE_CLOSE_DAYS = 3;

export interface StaffConfigEntry {
  role: StaffRole;
  label: string;
  description: string;
  /** One-off hiring cost. */
  hireCost: Money;
  /** Daily wage at each stage. A kiosk is always run by the owner alone. */
  wage: Record<BusinessStage, Money>;
}

/**
 * Paid staff, available from the grocery store up. The seller watches the counter
 * (refuses to sell alcohol to children and lifts the mood of the crowd), the buyer
 * keeps the shelves topped up at the end of every day.
 */
export const STAFF_CONFIG: Record<StaffRole, StaffConfigEntry> = {
  seller: {
    role: 'seller',
    label: 'Продавец',
    description:
      'Стоит за прилавком: смотрит документы, если ребёнок просит взрослый товар, и '
      + 'поднимает настроение покупателей. Насколько часто проверяет — зависит от рейтинга.',
    hireCost: 2000,
    wage: { kiosk: 0, shop: 250, supermarket: 500, chain: 900 },
  },
  buyer: {
    role: 'buyer',
    label: 'Товаровед',
    description:
      'Каждый вечер сам докупает товары, которых на полках меньше двух дней спроса. '
      + 'Невнимательный берёт у поставщика дороже, чем нужно.',
    hireCost: 3000,
    wage: { kiosk: 0, shop: 300, supermarket: 600, chain: 1000 },
  },
};

export const STAFF_ROLES: StaffRole[] = ['seller', 'buyer'];

export interface StaffTierConfig {
  key: StaffTier;
  label: string;
  /** Multiplier on the stage wage rate. */
  wageFactor: number;
  /** Rating range the candidate is drawn from. */
  ratingMin: number;
  ratingMax: number;
  hint: string;
}

/**
 * Three hiring bands. Paying less buys a person who checks ages less often, pockets
 * more stock and overpays the supplier more, which is exactly the trade-off the
 * player has to weigh against the wage bill.
 */
export const STAFF_TIERS: Record<StaffTier, StaffTierConfig> = {
  cheap: {
    key: 'cheap',
    label: 'Эконом',
    wageFactor: 0.6,
    ratingMin: 1,
    ratingMax: 4,
    hint: 'Дёшево, но редко проверяет возраст, присваивает товар и переплачивает за закупку.',
  },
  normal: {
    key: 'normal',
    label: 'Обычный',
    wageFactor: 1,
    ratingMin: 4,
    ratingMax: 7,
    hint: 'Обычная зарплата и обычная аккуратность: потери есть, но небольшие.',
  },
  top: {
    key: 'top',
    label: 'Профи',
    wageFactor: 1.7,
    ratingMin: 7,
    ratingMax: 10,
    hint: 'Дорого, зато всегда проверяет документы, не ворует и не переплачивает.',
  },
};

export const STAFF_TIER_ORDER: StaffTier[] = ['cheap', 'normal', 'top'];

/** Share of the daily stock a seller walks off with, per missing star. */
export const STAFF_THEFT_PER_STAR = 0.004;
/** Share of an order a buyer overpays the supplier, per missing star. */
export const STAFF_OVERPAY_PER_STAR = 0.004;
/** Rating at and above which the seller never lets a fine through. */
export const STAFF_PERFECT_RATING = 10;