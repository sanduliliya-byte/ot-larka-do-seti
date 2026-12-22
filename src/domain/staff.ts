// Paid staff: the seller at the counter and the buyer in the stockroom.
//
// A kiosk is run by its owner alone, so no role can be hired before the grocery
// store stage. From there the player may automate two routines:
//   - seller: checks ages at the counter (no underage fines) and keeps customers happy
//   - buyer: tops up the shelves every evening to three days of expected demand
//
// Staff only does work the player could do by hand: every supply order is a normal
// `supply` operation with source 'automation'.

import type { AutomationEvent, GameState, Id, Money, StaffRole } from './types.js';
import { applySupply } from './economy.js';
import { expectedDailyDemand } from './demand.js';
import { getStore, storeCatalogue } from './selectors.js';
import { STAFF_CONFIG, STAFF_ROLES, STAGE_CONFIG } from './schema.js';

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
  wage: Money;
  /** True when the stage allows this role to be hired at all. */
  available: boolean;
}

/** Everything the staff screen needs to render one store, computed in the domain. */
export function staffInfo(state: GameState, storeId: Id): StaffInfo[] {
  const store = getStore(state, storeId);
  const available = canHireStaff(state);

  return STAFF_ROLES.map((role) => {
    const cfg = STAFF_CONFIG[role];
    return {
      role,
      label: cfg.label,
      description: cfg.description,
      hired: store.staff[role],
      hireCost: cfg.hireCost,
      wage: cfg.wage[state.meta.stage],
      available,
    };
  });
}

/** Daily wage bill of everyone on the payroll, for forecasts and warnings. */
export function staffDailyWages(state: GameState, storeId: Id): Money {
  const store = getStore(state, storeId);
  let total = 0;
  for (const role of STAFF_ROLES) {
    if (store.staff[role]) total += STAFF_CONFIG[role].wage[state.meta.stage];
  }
  return total;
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
  if (!store.staff.buyer || store.status !== 'active') return [];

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

/** Stage hint for the staff panel: the minimum stage shown when hiring is locked. */
export function staffUnlockLabel(): string {
  return STAGE_CONFIG.shop.label;
}
