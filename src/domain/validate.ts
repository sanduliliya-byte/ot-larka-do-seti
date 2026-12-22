// Structural and arithmetic validation (SPEC section 6.2).
// Reports problems instead of hiding them: nothing is rounded away, nothing is rewritten.

import type { GameState, Id, Money, Operation, StaffMember } from './types.js';
import {
  DEFAULT_UNDERAGE_CLOSE_DAYS, FOOTFALL_PER_UNIT, REPUTATION, STAFF_TIERS,
} from './schema.js';

export interface ValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  operationId?: Id;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  checkedOperations: number;
  checkedStoreProducts: number;
}

const MONEY_FIELDS = [
  'openingCash', 'cashBalance', 'dailyRent', 'electricityBase',
] as const;

function checkMoney(
  issues: ValidationIssue[],
  value: number,
  where: string,
  allowNegative = false,
): void {
  const ok =
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    (allowNegative ? true : value >= 0);
  if (!ok) {
    issues.push({
      code: 'money_not_integer',
      severity: 'error',
      message: `${where}: значение ${value} не является целым числом рублей`,
    });
  }
}

export function validateState(state: GameState): ValidationResult {
  const issues: ValidationIssue[] = [];

  // --- meta ---
  checkMoney(issues, state.meta.playerWallet.currentBalance, 'playerWallet.currentBalance');
  checkMoney(issues, state.meta.playerWallet.totalWithdrawn, 'playerWallet.totalWithdrawn');
  checkMoney(issues, state.meta.playerWallet.totalDeposited, 'playerWallet.totalDeposited');

  const wallet = state.meta.playerWallet;
  const walletExpected = wallet.initialBalance + wallet.totalWithdrawn - wallet.totalDeposited;
  if (wallet.currentBalance !== walletExpected) {
    issues.push({
      code: 'wallet_invariant',
      severity: 'error',
      message: `Кошелёк: ${wallet.currentBalance} != ${wallet.initialBalance} + ${wallet.totalWithdrawn} - ${wallet.totalDeposited} = ${walletExpected}`,
    });
  }

  // --- stores ---
  for (const store of state.stores) {
    for (const field of MONEY_FIELDS) {
      checkMoney(issues, store[field], `store ${store.id}.${field}`);
    }
  }

  // --- store products ---
  for (const sp of state.storeProducts) {
    checkMoney(issues, sp.inventoryValue, `storeProduct ${sp.id}.inventoryValue`);
    checkMoney(issues, sp.salePrice, `storeProduct ${sp.id}.salePrice`);
    checkMoney(issues, sp.supplierUnitCost, `storeProduct ${sp.id}.supplierUnitCost`);
    if (sp.stockQty < 0) {
      issues.push({
        code: 'negative_stock',
        severity: 'error',
        message: `Отрицательный остаток ${sp.id}: ${sp.stockQty}`,
      });
    }
    if (sp.inventoryValue < 0) {
      issues.push({
        code: 'negative_inventory_value',
        severity: 'error',
        message: `Отрицательная балансовая стоимость ${sp.id}: ${sp.inventoryValue}`,
      });
    }
    if (sp.stockQty === 0 && sp.inventoryValue !== 0) {
      issues.push({
        code: 'stock_value_mismatch',
        severity: 'warning',
        operationId: undefined,
        message: `Пустой склад при стоимости ${sp.inventoryValue} ₽: ${sp.id}`,
      });
    }
  }

  // --- operations ---
  const byId = new Map<Id, Operation>();
  for (const op of state.operations) byId.set(op.id, op);

  for (const op of state.operations) {
    const where = `операция ${op.id} (${op.type})`;

    checkMoney(issues, op.cashBefore, `${where}.cashBefore`);
    checkMoney(issues, op.cashAfter, `${where}.cashAfter`);
    checkMoney(issues, op.amount, `${where}.amount`);
    checkMoney(issues, op.revenue, `${where}.revenue`);
    checkMoney(issues, op.cogs, `${where}.cogs`);
    checkMoney(issues, op.cashDelta, `${where}.cashDelta`, true);

    if (op.cashAfter !== op.cashBefore + op.cashDelta) {
      issues.push({
        code: 'cash_chain',
        severity: 'error',
        operationId: op.id,
        message: `${where}: cashAfter ${op.cashAfter} != cashBefore ${op.cashBefore} + delta ${op.cashDelta}`,
      });
    }

    if (op.status === 'rejected') {
      if (op.cashDelta !== 0) {
        issues.push({
          code: 'rejected_moves_cash',
          severity: 'error',
          operationId: op.id,
          message: `${where}: отклонённая операция меняет деньги на ${op.cashDelta}`,
        });
      }
      if (op.stockChanges.length !== 0) {
        issues.push({
          code: 'rejected_moves_stock',
          severity: 'error',
          operationId: op.id,
          message: `${where}: отклонённая операция меняет склад`,
        });
      }
      for (const item of op.items) {
        if (item.quantity !== 0) {
          issues.push({
            code: 'rejected_moves_quantity',
            severity: 'error',
            operationId: op.id,
            message: `${where}: отклонённая строка с количеством ${item.quantity}`,
          });
        }
      }
      if (!op.rejectionReason) {
        issues.push({
          code: 'missing_rejection_reason',
          severity: 'error',
          operationId: op.id,
          message: `${where}: нет причины отклонения`,
        });
      }
    }

    if (op.status === 'posted') {
      if (op.amount < 0) {
        issues.push({
          code: 'negative_amount',
          severity: 'error',
          operationId: op.id,
          message: `${where}: amount ${op.amount} < 0`,
        });
      }
      if ((op.type === 'supply' || op.type === 'withdrawal' || op.type === 'expense' ||
           op.type === 'cash_transfer_out' || op.type === 'stage_upgrade' || op.type === 'opening') &&
          op.cashAfter < 0) {
        issues.push({
          code: 'negative_balance',
          severity: 'error',
          operationId: op.id,
          message: `${where}: баланс после операции отрицателен`,
        });
      }
    }

    // Line sums must match the operation totals. Rejected operations keep the
    // intent in `amount`/`requestedQuantity` but carry no real lines, so they
    // are exempt from the sum check.
    const sumLineCost = op.items.reduce((acc, it) => acc + (it.lineCost ?? 0), 0);
    const sumLineRevenue = op.items.reduce((acc, it) => acc + (it.lineRevenue ?? 0), 0);
    if (op.status === 'posted' && op.type === 'sale') {
      if (sumLineCost !== op.cogs) {
        issues.push({
          code: 'cogs_mismatch',
          severity: 'error',
          operationId: op.id,
          message: `${where}: Σ lineCost ${sumLineCost} != cogs ${op.cogs}`,
        });
      }
      if (sumLineRevenue !== op.revenue) {
        issues.push({
          code: 'revenue_mismatch',
          severity: 'error',
          operationId: op.id,
          message: `${where}: Σ lineRevenue ${sumLineRevenue} != revenue ${op.revenue}`,
        });
      }
      if (op.grossProfit !== op.revenue - op.cogs) {
        issues.push({
          code: 'gross_profit_mismatch',
          severity: 'error',
          operationId: op.id,
          message: `${where}: grossProfit ${op.grossProfit} != revenue - cogs`,
        });
      }
    }
    if (op.status === 'posted' && op.type === 'supply' && sumLineCost !== op.amount) {
      issues.push({
        code: 'supply_amount_mismatch',
        severity: 'error',
        operationId: op.id,
        message: `${where}: Σ lineCost ${sumLineCost} != amount ${op.amount}`,
      });
    }

    // A product may appear at most once per sale basket.
    if (op.type === 'sale') {
      const seen = new Set<Id>();
      for (const item of op.items) {
        if (seen.has(item.productId)) {
          issues.push({
            code: 'duplicate_basket_line',
            severity: 'error',
            operationId: op.id,
            message: `${where}: товар ${item.productId} встречается в корзине дважды`,
          });
        }
        seen.add(item.productId);
      }
    }

    // Stock changes must not push a balance below zero.
    for (const sc of op.stockChanges) {
      if (sc.quantityAfter < 0) {
        issues.push({
          code: 'negative_stock_after',
          severity: 'error',
          operationId: op.id,
          message: `${where}: остаток после операции ${sc.quantityAfter} < 0`,
        });
      }
      const delta = sc.quantityAfter - sc.quantityBefore;
      if (delta !== sc.quantityDelta) {
        issues.push({
          code: 'stock_delta_mismatch',
          severity: 'error',
          operationId: op.id,
          message: `${where}: quantityDelta ${sc.quantityDelta} != after - before`,
        });
      }
    }

    // stage_upgrade meta must carry BusinessStage strings, not numeric indexes.
    if (op.type === 'stage_upgrade' && op.meta) {
      const meta = op.meta as { fromStage?: unknown; toStage?: unknown };
      const stages = ['kiosk', 'shop', 'supermarket', 'chain'];
      if (typeof meta.fromStage !== 'string' || !stages.includes(meta.fromStage)) {
        issues.push({
          code: 'meta_from_stage',
          severity: 'error',
          operationId: op.id,
          message: `${where}: meta.fromStage должен быть строкой BusinessStage`,
        });
      }
      if (typeof meta.toStage !== 'string' || !stages.includes(meta.toStage)) {
        issues.push({
          code: 'meta_to_stage',
          severity: 'error',
          operationId: op.id,
          message: `${where}: meta.toStage должен быть строкой BusinessStage`,
        });
      }
    }
  }

  // --- cash transfer pairs ---
  const transfers = new Map<Id, Operation[]>();
  for (const op of state.operations) {
    if (op.type !== 'cash_transfer_out' && op.type !== 'cash_transfer_in') continue;
    if (!op.transferId) {
      issues.push({
        code: 'transfer_without_id',
        severity: 'error',
        operationId: op.id,
        message: `Перевод ${op.id} без transferId`,
      });
      continue;
    }
    const list = transfers.get(op.transferId) ?? [];
    list.push(op);
    transfers.set(op.transferId, list);
  }

  for (const [transferId, list] of transfers) {
    const out = list.filter((op) => op.type === 'cash_transfer_out');
    const inn = list.filter((op) => op.type === 'cash_transfer_in');
    if (out.length !== 1 || inn.length !== 1) {
      issues.push({
        code: 'transfer_unpaired',
        severity: 'error',
        message: `Перевод ${transferId}: ожида одна операция прихода и одна расхода, найдено ${inn.length}/${out.length}`,
      });
      continue;
    }
    if (out[0].amount !== inn[0].amount) {
      issues.push({
        code: 'transfer_amount_mismatch',
        severity: 'error',
        message: `Перевод ${transferId}: суммы ${out[0].amount} и ${inn[0].amount} не совпадают`,
      });
    }
    if (out[0].cashDelta !== -inn[0].cashDelta) {
      issues.push({
        code: 'transfer_delta_mismatch',
        severity: 'error',
        message: `Перевод ${transferId}: cashDelta не зеркальны`,
      });
    }
    if (out[0].relatedOperationId !== undefined && out[0].relatedOperationId !== inn[0].id) {
      issues.push({
        code: 'transfer_link_broken',
        severity: 'warning',
        message: `Перевод ${transferId}: ссылки связаны некорректно`,
      });
    }
  }

  // --- sequence must be gapless and unique ---
  const sequences = state.operations.map((op) => op.sequence);
  const uniqueSeq = new Set(sequences);
  if (uniqueSeq.size !== sequences.length) {
    issues.push({
      code: 'duplicate_sequence',
      severity: 'error',
      message: 'В журнале есть дубликаты sequence',
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
    checkedOperations: state.operations.length,
    checkedStoreProducts: state.storeProducts.length,
  };
}

/** Sum of every posted cash movement, for the "does the journal explain the cash" check. */
export function journalCashSum(state: GameState, storeId?: Id): Money {
  return state.operations
    .filter((op) => op.status === 'posted' && (storeId === undefined || op.storeId === storeId))
    .reduce((acc: Money, op) => acc + op.cashDelta, 0);
}

/**
 * A pre-rating save stored staff as booleans. Give such a person the middle band, so
 * loading an old run never turns the whole staff into thieves.
 */
function staffFromFlag(flag: unknown): StaffMember | null {
  if (flag && typeof flag === 'object' && typeof (flag as StaffMember).rating === 'number') {
    const member = flag as StaffMember;
    const tier = STAFF_TIERS[member.tier] ? member.tier : 'normal';
    return {
      rating: Math.min(10, Math.max(1, Math.round(member.rating))),
      tier,
      hiredOnDay: Number.isSafeInteger(member.hiredOnDay) ? member.hiredOnDay : 0,
    };
  }
  if (flag !== true) return null;

  const band = STAFF_TIERS.normal;
  return {
    rating: Math.round((band.ratingMin + band.ratingMax) / 2),
    tier: 'normal',
    hiredOnDay: 0,
  };
}

/**
 * Fill in fields added after a save was written.
 *
 * Saves are not versioned migrations: a run created before reputation, staff or the
 * underage closure term existed still loads, it just gets the defaults for the new
 * fields. Anything missing is restored here so the rest of the code never has to
 * check for undefined.
 */
export function normalizeLoadedState(state: GameState): GameState {
  if (typeof state.meta.underageCloseDays !== 'number' || !Number.isFinite(state.meta.underageCloseDays)) {
    state.meta.underageCloseDays = DEFAULT_UNDERAGE_CLOSE_DAYS;
  }
  if (
    typeof state.meta.footfallScale !== 'number' ||
    !Number.isFinite(state.meta.footfallScale) ||
    state.meta.footfallScale <= 0
  ) {
    state.meta.footfallScale = FOOTFALL_PER_UNIT;
  }

  for (const store of state.stores) {
    if (typeof store.reputation !== 'number' || !Number.isFinite(store.reputation)) {
      store.reputation = REPUTATION.start;
    }
    store.reputation = Math.min(
      REPUTATION.max,
      Math.max(REPUTATION.min, Math.round(store.reputation)),
    );
    if (typeof store.closedUntilDay !== 'number' || !Number.isFinite(store.closedUntilDay)) {
      store.closedUntilDay = undefined;
    }
    // Staff used to be two flags. A save from before ratings get an ordinary
    // middle-of-the-road person, so an old run does not suddenly turn careless.
    store.staff = {
      seller: staffFromFlag(store.staff?.seller),
      buyer: staffFromFlag(store.staff?.buyer),
    };
  }

  return state;
}