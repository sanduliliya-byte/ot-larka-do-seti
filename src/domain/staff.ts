// Paid staff: the seller at the counter and the buyer in the stockroom.
//
// A kiosk is run by its owner alone, so no role can be hired before the grocery
// store stage. From there the player may automate two routines:
//   - seller: checks ages at the counter (no underage fines) and keeps customers happy
//   - buyer: tops up the shelves every evening to three days of expected demand
//
// Staff only does work the player could do by hand: every supply order is a normal
// `supply` operation with source 'automation'.

import type {
  AutomationEvent, GameState, Id, Money, StaffMember, StaffRole, StaffTier,
} from './types.js';
import {
  applyStaffOverpay, applySupply, applyTheft, staffOverpayOf, staffWageOf,
} from './economy.js';
import { expectedDailyDemand } from './demand.js';
import { getStore, storeCatalogue } from './selectors.js';
import {
  STAFF_CONFIG, STAFF_OVERPAY_PER_STAR, STAFF_PERFECT_RATING, STAFF_ROLES,
  STAFF_THEFT_PER_STAR, STAFF_TIER_ORDER, STAFF_TIERS, STAGE_CONFIG,
} from './schema.js';
import { mulberry32 } from './rng.js';

function nowIso(): string {
  return new Date().toISOString();
}

function nextId(state: GameState, prefix: string): Id {
  const id = `${prefix}-${state.nextSequence}`;
  state.nextSequence += 1;
  return id;
}

/** Hiring is available from the grocery store up; a kiosk has no room for staff. */
export function canHireStaff(state: GameState): boolean {
  return state.meta.stage !== 'kiosk';
}

export interface StaffInfo {
  role: StaffRole;
  label: string;
  description: string;
  hired: boolean;
  hireCost: Money;
  /** Wage actually paid: the stage rate times the hired tier's factor. */
  wage: Money;
  /** Stage rate before the tier factor, so the screen can show the discount. */
  baseWage: Money;
  /** The person on the seat, null when it is empty. */
  member: StaffMember | null;
  /** Rating 1..10 when hired, otherwise the range the chosen band would give. */
  rating: number | null;
  tier: StaffTier | null;
  /** What the rating costs the player, in plain words. */
  effects: string[];
  /** True when the stage allows this role to be hired at all. */
  available: boolean;
}

/** Chance the seller checks a child's ID, 0..1. A perfect seller never misses. */
export function childCheckChance(rating: number | null): number {
  if (rating === null) return 0;
  return rating / STAFF_PERFECT_RATING;
}

/** Daily stock loss caused by the seller, per missing star. */
export function sellerTheftRate(rating: number | null): number {
  if (rating === null || rating >= STAFF_PERFECT_RATING) return 0;
  return (STAFF_PERFECT_RATING - rating) * STAFF_THEFT_PER_STAR;
}

/** Share of an order the buyer overpays, per missing star. */
export function buyerOverpayRate(rating: number | null): number {
  if (rating === null || rating >= STAFF_PERFECT_RATING) return 0;
  return (STAFF_PERFECT_RATING - rating) * STAFF_OVERPAY_PER_STAR;
}

function sellerEffects(rating: number | null): string[] {
  if (rating === null) return [];
  const out = [
    `Проверяет документы ребёнка в ${Math.round(childCheckChance(rating) * 100)}% случаев`,
  ];
  const theft = sellerTheftRate(rating);
  if (theft > 0) {
    out.push(`Присваивает товар: до ${Math.round(theft * 1000) / 10}% запаса в день`);
  }
  return out;
}

function buyerEffects(rating: number | null): string[] {
  if (rating === null) return [];
  const out: string[] = [];
  const overpay = buyerOverpayRate(rating);
  if (overpay > 0) {
    out.push(`Переплачивает поставщику: до ${Math.round(overpay * 1000) / 10}% заказа`);
  }
  return out;
}

/** Everything the staff screen needs to render one store, computed in the domain. */
export function staffInfo(state: GameState, storeId: Id): StaffInfo[] {
  const store = getStore(state, storeId);
  const available = canHireStaff(state);

  return STAFF_ROLES.map((role) => {
    const cfg = STAFF_CONFIG[role];
    const member = store.staff[role];
    return {
      role,
      label: cfg.label,
      description: cfg.description,
      hired: member !== null,
      hireCost: cfg.hireCost,
      wage: staffWageOf(state, storeId, role),
      baseWage: cfg.wage[state.meta.stage],
      member,
      rating: member ? member.rating : null,
      tier: member ? member.tier : null,
      effects: role === 'seller' ? sellerEffects(member?.rating ?? null)
        : buyerEffects(member?.rating ?? null),
      available,
    };
  });
}

/** Daily wage bill of everyone on the payroll, for forecasts and warnings. */
export function staffDailyWages(state: GameState, storeId: Id): Money {
  let total = 0;
  for (const role of STAFF_ROLES) {
    total += staffWageOf(state, storeId, role);
  }
  return total;
}

export interface StaffTierOption {
  tier: StaffTier;
  label: string;
  hint: string;
  /** Daily wage this band would pay at the current stage. */
  wage: Money;
  ratingRange: string;
}

/**
 * What each hiring band would cost and what it is worth, for the hire dialog.
 * Ratings are ranges, not promises: the person is drawn from the range on the day.
 */
export function staffTierOptions(state: GameState, role: StaffRole): StaffTierOption[] {
  const base = STAFF_CONFIG[role].wage[state.meta.stage];
  return STAFF_TIER_ORDER.map((key) => {
    const band = STAFF_TIERS[key];
    return {
      tier: key,
      label: band.label,
      hint: band.hint,
      wage: Math.round(base * band.wageFactor),
      ratingRange: `${band.ratingMin}–${band.ratingMax}★`,
    };
  });
}

const BUYER_RULE_ID = 'staff-buyer';
const BUYER_COVER_DAYS = 3;
const BUYER_TRIGGER_DAYS = 2;

/**
 * End-of-day restock by the buyer. Buys every product below two days of expected
 * demand up to three days, keeping a small cash reserve for the rent. Each order is
 * logged as an automation event, so the player can see what the buyer did.
 */
export function runStaffRestock(state: GameState, storeId: Id): AutomationEvent[] {
  const store = getStore(state, storeId);
  const buyer = store.staff.buyer;
  if (!buyer || store.status !== 'active') return [];

  const events: AutomationEvent[] = [];
  const reserve = store.dailyRent * 5;
  const gameDay = state.meta.currentGameDay;

  for (const product of storeCatalogue(state, storeId)) {
    const expected = expectedDailyDemand(state, storeId, product.id);
    const target = Math.ceil(expected * BUYER_COVER_DAYS);
    const trigger = Math.ceil(expected * BUYER_TRIGGER_DAYS);

    const sp = state.storeProducts.find(
      (row) => row.storeId === storeId && row.productId === product.id,
    );
    if (!sp) continue;
    if (sp.stockQty >= trigger) continue;

    const need = target - sp.stockQty;
    if (need <= 0) continue;

    const stockBefore = sp.stockQty;
    const cost = need * sp.supplierUnitCost;
    const affordable = store.cashBalance - cost >= reserve;

    if (!affordable) {
      events.push({
        id: nextId(state, 'ae'),
        ruleId: BUYER_RULE_ID,
        storeId,
        productId: product.id,
        gameDay,
        createdAt: nowIso(),
        status: 'rejected',
        stockBeforeQty: stockBefore,
        stockAfterQty: stockBefore,
        orderedQty: 0,
        amount: cost,
        message: `Товаровед: «${product.name}» не заказан — не хватило денег с резервом на аренду`,
      });
      continue;
    }

    const op = applySupply(
      state,
      storeId,
      [{ productId: product.id, quantity: need }],
      { source: 'automation', auto: true, note: `Товаровед: дозаказ «${product.name}» ${need} шт` },
    );

    if (op.status === 'posted') {
      // A careless buyer signs the invoice as it comes: the markup is real money
      // leaving the till and gets its own ledger entry.
      const overpay = staffOverpayOf(cost, buyer.rating);
      if (overpay > 0) {
        applyStaffOverpay(
          state,
          storeId,
          overpay,
          `Товаровед (${buyer.rating}★): переплата поставщику за «${product.name}» ${overpay} ₽`,
        );
      }
    }

    if (op.status !== 'posted') {
      events.push({
        id: nextId(state, 'ae'),
        ruleId: BUYER_RULE_ID,
        storeId,
        productId: product.id,
        gameDay,
        createdAt: nowIso(),
        status: 'rejected',
        stockBeforeQty: stockBefore,
        stockAfterQty: stockBefore,
        orderedQty: 0,
        amount: cost,
        message: `Товаровед: «${product.name}» не заказан — ${op.note ?? 'заказ отклонён'}`,
      });
      continue;
    }

    events.push({
      id: nextId(state, 'ae'),
      ruleId: BUYER_RULE_ID,
      storeId,
      productId: product.id,
      gameDay,
      createdAt: nowIso(),
      status: 'ordered',
      stockBeforeQty: stockBefore,
      stockAfterQty: sp.stockQty,
      orderedQty: need,
      amount: cost,
      operationId: op.id,
      message: `Товаровед: «${product.name}» +${need} шт за ${cost} ₽`,
    });
  }

  state.automationEvents.push(...events);
  return events;
}

/**
 * End-of-day shrinkage by the seller: a share of the stock walks off in a pocket.
 * The rate is the seller's missing stars, so a perfect seller loses nothing.
 */
export function runStaffTheft(state: GameState, storeId: Id): Money {
  const store = getStore(state, storeId);
  const seller = store.staff.seller;
  if (!seller || store.status !== 'active') return 0;

  const rate = sellerTheftRate(seller.rating);
  if (rate <= 0) return 0;

  // One or two products, a couple of units each: enough to be felt, never fatal.
  const stocked = state.storeProducts.filter(
    (sp) => sp.storeId === storeId && sp.stockQty > 0,
  );
  if (stocked.length === 0) return 0;

  const rng = mulberry32((state.meta.currentGameDay * 2246822519) >>> 0);
  const picks = Math.min(stocked.length, 1 + Math.floor(rng() * 2));
  const lines: Array<{ productId: Id; quantity: number }> = [];

  for (let i = 0; i < picks; i += 1) {
    const sp = stocked[Math.floor(rng() * stocked.length)];
    if (!sp) continue;
    const byRate = Math.floor(sp.stockQty * rate);
    const quantity = Math.max(1, Math.min(3, byRate, sp.stockQty));
    if (quantity <= 0) continue;
    const existing = lines.find((l) => l.productId === sp.productId);
    if (existing) existing.quantity += quantity;
    else lines.push({ productId: sp.productId, quantity });
  }

  const outcome = applyTheft(
    state,
    storeId,
    lines,
    { baseRate: rate, preventedRate: 0 },
    {
      staff: 'seller',
      note: `Продавец (${seller.rating}★) присвоил товар на ${
        lines.reduce((acc, l) => acc + l.quantity, 0)
      } ед.`,
    },
  );

  return outcome ? outcome.lostValue : 0;
}

/** Stage hint for the staff panel: the minimum stage shown when hiring is locked. */
export function staffUnlockLabel(): string {
  return STAGE_CONFIG.shop.label;
}
