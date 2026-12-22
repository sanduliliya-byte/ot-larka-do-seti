// Formatting helpers. Money is always whole rubles; formatting lives only here.

const ruble = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

export function money(value: number): string {
  return `${ruble.format(Math.round(value))} ₽`;
}

/** Signed money: +1 200 ₽ / −1 200 ₽. Used for cash deltas. */
export function signedMoney(value: number): string {
  const rounded = Math.round(value);
  if (rounded === 0) return '0 ₽';
  return `${rounded > 0 ? '+' : '−'}${ruble.format(Math.abs(rounded))} ₽`;
}

export function num(value: number): string {
  return ruble.format(Math.round(value));
}

export function decimal(value: number, digits = 1): string {
  return value.toLocaleString('ru-RU', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

export function percent(value: number): string {
  return `${decimal(value, 1)}%`;
}

export function dayLabel(gameDay: number): string {
  return `День ${gameDay}`;
}

export function shortTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString('ru-RU', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

export const OPERATION_LABELS: Record<string, string> = {
  supply: 'Поставка',
  sale: 'Продажа',
  withdrawal: 'Снятие владельцем',
  expense: 'Расход',
  player_deposit: 'Вклад владельца',
  cash_transfer_out: 'Перевод средств (out)',
  cash_transfer_in: 'Перевод средств (in)',
  stage_upgrade: 'Модернизация',
  opening: 'Открытие точки',
};

export const SOURCE_LABELS: Record<string, string> = {
  player: 'Игрок',
  automation: 'Авто',
  simulation: 'Симуляция',
  system: 'Система',
};

export const REJECTION_LABELS: Record<string, string> = {
  insufficient_funds: 'Не хватает денег',
  insufficient_stock: 'Недостаточно товара',
  rent_unpaid: 'Аренда не оплачена',
  insufficient_player_funds: 'Не хватает личных денег',
};