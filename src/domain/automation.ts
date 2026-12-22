// Purchasing automation (SPEC section 7).
//
// A rule watches one product in one store. When stock drops to or below the trigger
// and the cooldown has passed, it orders up to the target level. Every attempt is
// logged as an AutomationEvent, and the resulting supply is a normal Operation.

import type {
  AutomationEvent, AutomationEventStatus, AutomationRule, GameState, Id, Money,
} from './types.js';
import { applySupply } from './economy.js';
import { findStoreProduct, getStore, getProduct, maxAutoRules } from './selectors.js';
import { STAGE_CONFIG } from './schema.js';

export interface RuleInput {
  storeId: Id;
  productId: Id;
  triggerBelowOrEqualQty: number;
  targetStockQty: number;
  maxOrderQty?: Money;
  cooldownDays?: number;
}

export class AutomationLimitError extends Error {
  constructor(limit: number) {
    super(`Лимит правил автоматизации для этапа: ${limit}`);
    this.name = 'AutomationLimitError';
  }
}

function nowIso(): string {
  return new Date().toISOString();
}

function nextId(state: GameState, prefix: string): Id {
  const id = `${prefix}-${state.nextSequence}`;
  state.nextSequence += 1;
  return id;
}

export function createRule(state: GameState, input: RuleInput): AutomationRule {
  const limit = maxAutoRules(state);
  const existing = state.automationRules.filter((r) => r.storeId === input.storeId).length;
  if (existing >= limit) throw new AutomationLimitError(limit);

  if (input.targetStockQty <= input.triggerBelowOrEqualQty) {
    throw new Error('targetStockQty must be greater than triggerBelowOrEqualQty');
  }
  if (input.triggerBelowOrEqualQty < 0) throw new Error('trigger must be >= 0');
  if (!Number.isInteger(input.targetStockQty) || input.targetStockQty <= 0) {
    throw new Error('targetStockQty must be a positive integer');
  }
  const cooldownDays = input.cooldownDays ?? 1;
  if (!Number.isInteger(cooldownDays) || cooldownDays < 1) {
    throw new Error('cooldownDays must be a positive integer');
  }

  const rule: AutomationRule = {
    id: nextId(state, 'rule'),
    storeId: input.storeId,
    productId: input.productId,
    enabled: true,
    triggerBelowOrEqualQty: input.triggerBelowOrEqualQty,
    targetStockQty: input.targetStockQty,
    maxOrderQty: input.maxOrderQty,
    cooldownDays,
    createdAt: nowIso(),
  };
  state.automationRules.push(rule);
  return rule;
}

export function updateRule(
  state: GameState,
  ruleId: Id,
  patch: Partial<Pick<AutomationRule, 'enabled' | 'triggerBelowOrEqualQty' | 'targetStockQty' | 'maxOrderQty' | 'cooldownDays'>>,
): AutomationRule {
  const rule = state.automationRules.find((r) => r.id === ruleId);
  if (!rule) throw new Error(`rule not found: ${ruleId}`);
  if (patch.enabled !== undefined) rule.enabled = patch.enabled;
  if (patch.triggerBelowOrEqualQty !== undefined) rule.triggerBelowOrEqualQty = patch.triggerBelowOrEqualQty;
  if (patch.targetStockQty !== undefined) rule.targetStockQty = patch.targetStockQty;
  if (patch.maxOrderQty !== undefined) rule.maxOrderQty = patch.maxOrderQty;
  if (patch.cooldownDays !== undefined) rule.cooldownDays = patch.cooldownDays;
  if (rule.targetStockQty <= rule.triggerBelowOrEqualQty) {
    throw new Error('targetStockQty must be greater than triggerBelowOrEqualQty');
  }
  return rule;
}

export function deleteRule(state: GameState, ruleId: Id): void {
  state.automationRules = state.automationRules.filter((r) => r.id !== ruleId);
  state.automationEvents = state.automationEvents.filter((e) => e.ruleId !== ruleId);
}

export interface RuleEvaluation {
  rule: AutomationRule;
  status: AutomationEventStatus;
  reason: string;
}

/** Why a rule did not fire. Used by the UI to explain inaction, not just action. */
export function evaluateRule(state: GameState, rule: AutomationRule): RuleEvaluation {
  const store = getStore(state, rule.storeId);
  const sp = findStoreProduct(state, rule.storeId, rule.productId);

  if (!rule.enabled) return { rule, status: 'skipped', reason: 'Правило выключено' };
  if (store.status !== 'active') {
    return { rule, status: 'skipped', reason: 'Магазин приостановлен: правила не срабатывают' };
  }
  if (!sp) return { rule, status: 'skipped', reason: 'Товар не числится за магазином' };

  if (sp.stockQty > rule.triggerBelowOrEqualQty) {
    return {
      rule,
      status: 'skipped',
      reason: `Остаток ${sp.stockQty} выше порога ${rule.triggerBelowOrEqualQty}`,
    };
  }

  const lastDay = rule.lastTriggeredGameDay;
  if (lastDay !== undefined) {
    const gap = state.meta.currentGameDay - lastDay;
    if (gap < rule.cooldownDays) {
      return {
        rule,
        status: 'skipped',
        reason: `Пауза: до следующей проверки ещё ${rule.cooldownDays - gap} дн.`,
      };
    }
  }

  let orderQty = rule.targetStockQty - sp.stockQty;
  if (rule.maxOrderQty !== undefined) orderQty = Math.min(orderQty, rule.maxOrderQty);
  if (orderQty <= 0) {
    return { rule, status: 'skipped', reason: 'Дозаказ уже покрыт остатком' };
  }

  return { rule, status: 'ordered', reason: `Заказ ${orderQty} шт до уровня ${rule.targetStockQty}` };
}

function logEvent(
  state: GameState,
  rule: AutomationRule,
  status: AutomationEventStatus,
  payload: {
    stockBeforeQty: number;
    stockAfterQty: number;
    orderedQty: number;
    amount: Money;
    operationId?: Id;
    message: string;
  },
): AutomationEvent {
  const event: AutomationEvent = {
    id: nextId(state, 'ae'),
    ruleId: rule.id,
    storeId: rule.storeId,
    productId: rule.productId,
    gameDay: state.meta.currentGameDay,
    createdAt: nowIso(),
    status,
    ...payload,
  };
  state.automationEvents.push(event);
  return event;
}

/**
 * Run every rule that is due. Called after each posted sale that changes stock and
 * on demand from the UI. Returns the events produced so the caller can show them.
 */
export function runAutomation(state: GameState, scope?: { storeId?: Id; productId?: Id }): AutomationEvent[] {
  const produced: AutomationEvent[] = [];

  for (const rule of [...state.automationRules]) {
    if (scope?.storeId && rule.storeId !== scope.storeId) continue;
    if (scope?.productId && rule.productId !== scope.productId) continue;

    const evaluation = evaluateRule(state, rule);
    if (evaluation.status === 'skipped') continue;

    const sp = findStoreProduct(state, rule.storeId, rule.productId)!;
    const product = getProduct(state, rule.productId);
    const stockBefore = sp.stockQty;

    let orderQty = rule.targetStockQty - stockBefore;
    if (rule.maxOrderQty !== undefined) orderQty = Math.min(orderQty, rule.maxOrderQty);
    const cost = orderQty * sp.supplierUnitCost;

    const op = applySupply(state, rule.storeId, [{ productId: rule.productId, quantity: orderQty }], {
      source: 'automation',
      auto: true,
      ruleId: rule.id,
    });

    // The rule burns its cooldown whether the order went through or not.
    rule.lastTriggeredGameDay = state.meta.currentGameDay;

    if (op.status === 'posted') {
      produced.push(
        logEvent(state, rule, 'ordered', {
          stockBeforeQty: stockBefore,
          stockAfterQty: sp.stockQty,
          orderedQty: orderQty,
          amount: cost,
          operationId: op.id,
          message: `Закуплено ${orderQty} шт «${product.name}» за ${cost} ₽. Остаток: ${stockBefore} → ${sp.stockQty}`,
        }),
      );
    } else {
      produced.push(
        logEvent(state, rule, 'rejected', {
          stockBeforeQty: stockBefore,
          stockAfterQty: sp.stockQty,
          orderedQty: orderQty,
          amount: cost,
          operationId: op.id,
          message: `Не хватило денег на ${orderQty} шт «${product.name}» (${cost} ₽). Заказ отклонён, повтор не раньше следующего дня`,
        }),
      );
    }
  }

  return produced;
}

/** Rules whose condition is currently met, for the "ready to fire" panel. */
export function dueRules(state: GameState): AutomationRule[] {
  return state.automationRules.filter((r) => evaluateRule(state, r).status === 'ordered');
}

export function ruleLimitFor(state: GameState): number {
  return STAGE_CONFIG[state.meta.stage].maxAutoRulesPerStore;
}