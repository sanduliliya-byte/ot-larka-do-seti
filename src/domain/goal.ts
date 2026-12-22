// The win condition and the end-of-game verdict.
//
// There is deliberately no day limit. The game is open-ended; what is recorded is
// *how long* the run took. The win needs two things at once:
//
//   1. the network reached the final stage (FINAL_STAGE, i.e. the trading network);
//   2. net worth reached GOAL_NET_WORTH.
//
// Net worth rather than revenue, because revenue can be inflated by buying stock and
// net worth cannot: it counts cash, stock at book value and the owner's wallet.
//
// Winning does not stop the play. The verdict is recorded once, and the business keeps
// running as a sandbox — the player can keep growing past the goal.

import type { GameState, Money, SeasonResult } from './types.js';
import { FINAL_STAGE, GOAL_NET_WORTH, STAGE_ORDER } from './schema.js';
import { inventoryValue, totalCash } from './selectors.js';

const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/**
 * Rubles with thousand separators, for sentences the player reads.
 *
 * The domain cannot import from src/utils: that layer is for the view, and the domain
 * has to stay loadable on its own. So the grouping is repeated here on purpose.
 */
function formatRubles(value: Money): string {
  return rubles.format(Math.round(value));
}

/**
 * Everything the business is worth: cash in the tills, stock at book value, and the
 * owner's personal wallet. The wallet is included because money taken out is still the
 * player's — excluding it would make withdrawing look like progress.
 */
export function netWorth(state: GameState): Money {
  return totalCash(state) + inventoryValue(state) + state.meta.playerWallet.currentBalance;
}

/** How far along the stage track the business is, 0..1. */
export function stageProgress(state: GameState): number {
  const i = STAGE_ORDER.indexOf(state.meta.stage);
  return STAGE_ORDER.length > 1 ? i / (STAGE_ORDER.length - 1) : 1;
}

/** True once the business is at the final stage. */
export function atFinalStage(state: GameState): boolean {
  return state.meta.stage === FINAL_STAGE;
}

export interface GoalStatus {
  /** 1 000 000 by default. */
  target: Money;
  netWorth: Money;
  /** 0..1 against the target. */
  progress: number;
  finalStageReached: boolean;
  /** Both conditions met. */
  won: boolean;
  /** Which of the two conditions is still missing, in plain words. */
  missing: string[];
  daysPlayed: number;
  result: SeasonResult | null;
}

/**
 * Where the goal stands right now. Pure: it never records a verdict, so the UI can
 * show the countdown without looking at it changing the game.
 */
export function goalStatus(state: GameState): GoalStatus {
  const worth = netWorth(state);
  const finalReached = atFinalStage(state);
  const moneyOk = worth >= GOAL_NET_WORTH;

  const missing: string[] = [];
  if (!finalReached) missing.push('достичь статуса торговой сети');
  if (!moneyOk) {
    missing.push(`накопить ${formatRubles(GOAL_NET_WORTH)} ₽ активов (сейчас ${formatRubles(worth)} ₽)`);
  }

  return {
    target: GOAL_NET_WORTH,
    netWorth: worth,
    progress: Math.max(0, Math.min(1, worth / GOAL_NET_WORTH)),
    finalStageReached: finalReached,
    won: finalReached && moneyOk,
    missing,
    daysPlayed: state.meta.currentGameDay,
    result: state.meta.goalResult ?? null,
  };
}

/**
 * Record the verdict if the goal has just been met.
 *
 * Idempotent: once `goalResult` is set this is a no-op, so re-running a simulation
 * can never overwrite the day the player actually finished on.
 */
export function judgeGoal(state: GameState): SeasonResult | null {
  if (state.meta.goalResult) return state.meta.goalResult;

  const status = goalStatus(state);
  if (!status.won) return null;

  const result: SeasonResult = {
    judgedOnDay: state.meta.currentGameDay,
    outcome: 'win',
    startNetWorth: state.meta.goalStartNetWorth,
    endNetWorth: status.netWorth,
    message:
      `Игра пройдена за ${state.meta.currentGameDay} дн.: ` +
      `активы ${formatRubles(status.netWorth)} ₽ при цели ${formatRubles(GOAL_NET_WORTH)} ₽.`,
  };

  state.meta.goalResult = result;
  return result;
}

/** Human-readable goal, for the tutorial and the settings screen. */
export function goalDescription(): string {
  return (
    `Цель: дойти до статуса «Торговая сеть» и накопить ${formatRubles(GOAL_NET_WORTH)} ₽ чистых активов ` +
    '(касса + товар на полках + личный кошелёк). Ограничения по дням нет — игра считает, ' +
    'за сколько дней ты это сделал.'
  );
}