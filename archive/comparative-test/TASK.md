# TASK: Comparative test — ядро экономики

**Задача для всех трёх моделей (DeepSeek, Alice, ChatGPT).**
Одинаковое ТЗ, одинаковая SPEC (v1.6), независимые реализации, оценка по шкале 15.6.

## Что реализовать

Небольшое ядро экономики игры без UI и без IndexedDB. Цель — показать, как модель понимает и реализует самые нетривиальные части SPEC: пропорциональный COGS, инвентарную стоимость, агрегацию корзины, сверку-уравнение, строгую типизацию.

## Файлы, которые нужно выдать

- `package.json` — vitest + typescript, `npm test` запускает тесты
- `tsconfig.json` — `strict: true`, target ES2022
- `vitest.config.ts` — окружение node, без DOM
- `src/domain/types.ts` — типы из раздела 4 SPEC (минимальный набор)
- `src/domain/schema.ts` — константы (`START_CASH = 30000`, `STAGE_CONFIG`, `PROGRESSION`)
- `src/domain/rng.ts` — `mulberry32`
- `src/domain/economy.ts` — `createInitialState`, `applySupply`, `applySale`, `applyWithdraw`, `applyPlayerDeposit`, `applyOpex`
- `src/domain/reconcile.ts` — `reconcile` (4 канала, только для текущего дня)
- `tests/core.test.ts` — 15 тестов

**НЕ входит в comparative test:** UI, IndexedDB, automation, demand, simulation, stage_upgrade, opening, cash_transfer, historical reconcile.

## Типы (минимальный набор)

```ts
type Money = number; // Number.isSafeInteger

type BusinessStage = 'kiosk' | 'shop' | 'supermarket' | 'chain';
type StoreFormat = 'kiosk' | 'grocery' | 'supermarket';
type OperationStatus = 'posted' | 'rejected';
type OperationSource = 'player' | 'automation' | 'simulation' | 'system';

type OperationType =
  | 'supply' | 'sale' | 'withdrawal' | 'expense' | 'player_deposit';

type RejectionReason =
  | 'insufficient_funds'
  | 'insufficient_stock'
  | 'insufficient_player_funds';

interface OperationMetaMap {
  supply: { auto?: boolean; ruleId?: string };
  sale: { unmet?: Array<{ productId: string; qty: number }> };
  withdrawal: { amount: Money };
  expense: { amount: Money };
  player_deposit: { amount: Money };
}
type OperationMeta = OperationMetaMap[OperationType];