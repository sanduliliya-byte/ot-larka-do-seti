// file: SPEC.md
# SPEC.md — «От ларька до торговой сети»

**Версия:** 2.4
**Основа:** SPEC v2.3
**Что изменилось в v2.4:** смайлики над покупателями перерисованы крупнее и
выразительнее (брови, глаза, рот, слеза, тёмная плашка-пузырёк); проходимость людей
стала настройкой `settings.trafficScale` 0.5–5 (по умолчанию 1.8), она хранится в
партии как `GameMeta.footfallScale`. Детали — в разделе 19.12.
**Что изменилось в v2.3:** поток людей у двери вырос во сколько раз
(`FOOTFALL_PER_UNIT = 1.8`); каждый покупатель часа получает исход (`walked`/`empty`/
`partial`/`served`) и значок над головой на сцене (₽ + 🙂 / 😐 / ☹); у показателей
появились подсказки «?» (`HintBubble`) и поясняющие панели обучения; подписи шкал
слайдеров в настройках стали позиционными по значению; сообщения домена о пустой
закупке/продаже говорят по-русски. Детали — в разделе 19.11.
**Что изменилось в v2.2:** у сотрудников тарифы найма («Эконом»/«Обычный»/«Профи») и
рейтинг 1–10 звёздами, который решает, как часто продавец проверяет документы ребёнка,
сколько он присваивает и насколько товаровед переплачивает поставщику; режим «Симуляция
большого потока операций» удалён; ширина интерфейса ограничена (по умолчанию 1000 px) и
настраивается; поправлены формулировки и отступы в обучении. Детали — в разделе 19.10.
**Что изменилось в v2.1:** покупатели разного типа (мужчины, женщины, дети, старики, бомжи, алкаши) и репутация магазина: ушедший без покупки покупатель снижает поток, чистый день восстанавливает; ручная продажа убрана из интерфейса — торговля идёт только потоком; штраф 25 000 ₽ и закрытие магазина на 1–14 дней (по умолчанию 3) за продажу ребёнку алкоголя или табака в режиме 18+; сотрудники (продавец и товаровед) с этапа «Магазин»; кнопка «Меню» вместо паузы, масштаб интерфейса 50–300 %, стилизованные элементы управления. Детали — в разделе 19.
**Что изменилось в v2.0:** v1.x описывала замороженный MVP «день = кнопка». v2.0 добавляет то, чего в ней не было: игровые часы и почасовой поток покупателей, аренду и электричество отдельными статьями, кражи и охрану, финал по чистым активам без ограничения по дням, проверку возраста 18+ и настройку скорости времени. Детали — в разделе 18.
**Правки v1.6 (по ревью Alice):** исправлен пример `meta` для `stage_upgrade` — строки `BusinessStage` вместо чисел (`'kiosk'`/`'shop'`, не `0`/`1`); явно зафиксировано, что правила автоматизации не срабатывают для магазинов в статусе `closed`
**Язык интерфейса:** русский
**Валюта:** рубль (RUB), все суммы — целые рубли, копейки не используются
**Тип приложения:** браузерная однопользовательская экономическая игра, без backend

---

## 1. Цель и основной цикл

Браузерная игра-симулятор: игрок начинает с ларька, развивает его до магазина, супермаркета и торговой сети. Управляет ассортиментом, закупками, продажами, остатками, деньгами, расходами, автоматизацией. Покупатели формируют спрос, поставщики обеспечивают товар, накопленная статистика влияет на будущий спрос.

Проект — не только таблицы: на главном экране обязательна визуальная сцена магазина с товарами, покупателями и изменением внешнего вида по мере развития.

Цикл: смотрю остатки/деньги/спрос → заказываю товар → принимаю поставку (запас+, деньги−) → покупатели покупают (запас−, деньги+) → анализирую выручку/расходы/прибыль/операции → могу вывести часть денег себе или внести обратно → настраиваю автоматизацию → запускаю симуляцию N дней → модель спроса адаптируется к будущим дням → выполняю условия развития.

Обязательные системы по ТЗ: товары, деньги, покупатели, закупки, продажи; прогрессия с явными условиями; учёт остатков/цен/истории операций по каждому магазину; выручка/расходы/остатки/деньги и отдельный вывод игроку; таблицы товаров и операций с поиском и фильтрацией и сверкой; генератор большого потока операций; автоматизация с логом срабатываний; адаптация спроса с сохранением параметров и сбросом; сохранение прогресса.

---

## 2. Технологический стек (зафиксировано)

| Область | Решение |
|---|---|
| UI | Vue 3, Composition API, `<script setup lang="ts">`, SFC |
| Сборка | Vite |
| Язык | TypeScript, `strict: true` |
| Стили | обычный CSS, CSS-переменные, адаптив |
| Состояние | Pinia |
| Роутинг | **не используется в MVP** — экраны как табы |
| Хранилище | IndexedDB через `src/storage/`, нативный API + тонкая обёртка; Dexie — после приёмки |
| Тесты | Vitest; `fake-indexeddb` — после приёмки |
| Графика | inline SVG + эмодзи товаров + CSS-анимации, локальные ассеты |
| Иконки | SVG или Lucide; единый набор |
| PRNG | `mulberry32` (зафиксирован ниже) |

### 2.1. Архитектурные правила

- Не использовать jQuery. Не смешивать прямые манипуляции DOM с реактивным DOM Vue.
- Бизнес-логика — вне Vue-компонентов, в `src/domain/`.
- Pinia хранит проекции состояния и UI-состояние, но не дублирует правила экономики.
- Игровые команды (закупка, продажа, списание, снятие, пополнение, перевод, автоматизация, закрытие дня) — через доменные сервисы.
- Изменение денег/запасов и запись операции — атомарно, в одной транзакции IndexedDB.
- Проведённые операции неизменяемы. Исправление — отдельной корректирующей операцией со ссылкой на исходную.
- **Деньги — только целые рубли (`Money`). Дробные значения (в том числе копейки) запрещены.** Все денежные поля проверяются `Number.isSafeInteger` в `validateState` и в тестах.
- Количества — целые. Дробные единицы в первой версии не поддерживаются.
- Даты — ISO UTC; игровой день — отдельное целое `gameDay`.

### 2.2. Структура проекта (упрощённая)

```text
src/
  app/
    App.vue
    main.ts
  components/
    common/
    game-world/
    tables/
  features/
    dashboard/
    inventory/
    suppliers/
    operations/
    finance/
    automation/
    analytics/
    progression/
    network/
  domain/
    types.ts
    schema.ts
    rng.ts
    products.ts
    economy.ts
    operations.ts
    automation.ts
    demand.ts
    simulation.ts
    reconcile.ts
    validate.ts
  stores/
    game.ts
  storage/
    adapter.ts
    indexeddb.ts
  styles/
  utils/
tests/
  unit/
  integration/
```

---

## 3. Этапы развития (4 ступени)

### 3.1. Начальное состояние

- этап: `kiosk` (ларёк);
- одна точка, `format: 'kiosk'`;
- стартовые деньги магазина: **30 000 ₽**;
- личные деньги игрока: **0 ₽**;
- каталог: 33 товара, из них 10 доступны на этапе `kiosk` (остальные открываются с ростом);
- стартовые расходы: аренда 10 ₽/день, электричество 2 ₽ + 0.01 ₽ за единицу товара;
- кражи на ларьке не происходят (`theftRate: 0`);
- начальный запас: 0 — игрок делает первую закупку сам;
- автоматизация выключена;
- адаптация включена в базовом режиме, коэффициент 1.0 до накопления данных;
- игровой день: 1.

### 3.2. Этапы

Явная прогрессия по точкам и форматам: **каждое расширение — это отдельная точка**, а модернизация формата — операция `stage_upgrade`.

| Этап | Ключ | Точек | Форматы точек | Условия перехода | Цена перехода | Тип перехода |
|---|---|---|---|---|---|---|
| 0 | kiosk | 1 | kiosk | старт | — | — |
| 1 | shop | 1 | grocery (модернизация) | выручка ≥ 75 000 ₽, продаж ≥ 20, деньги сети ≥ 18 000 ₽ и в источнике ≥ 18 000 ₽ | 8 000 ₽ | `stage_upgrade` |
| 2 | supermarket | 2 | grocery + supermarket (открытие 2-й) | выручка ≥ 200 000 ₽, продаж ≥ 60, деньги сети ≥ 70 000 ₽, в источнике ≥ 35 000 ₽ | 15 000 ₽ + 20 000 ₽ | `opening` + `cash_transfer_out`/`cash_transfer_in` |
| 3 | chain | 3 | grocery + 2 × supermarket (открытие 3-й) | выручка ≥ 300 000 ₽, продаж ≥ 80, деньги сети ≥ 150 000 ₽, в источнике ≥ 60 000 ₽ | 15 000 ₽ + 20 000 ₽ | `opening` + `cash_transfer_out`/`cash_transfer_in` |

**Что открывается по этапам:**

| Этап | Товаров | Правил | Покупателей | Аренда/день на точку |
|---|---|---|---|---|
| 0 kiosk | 10 | 0 | базовый | 10 ₽ |
| 1 shop | 21 | до 2 на магазин | больше | 50 ₽ |
| 2 supermarket | 33 | до 5 на магазин | больше | 200 ₽ |
| 3 chain | 33 | неограниченно на магазин | больше | 400 ₽ |

**Порядок перехода:**

- Условия показываются на экране «Развитие» с прогрессом по каждому критерию.
- Переход — только после явного подтверждения. Стоимость списывается после подтверждения.
- Если денег не хватает — переход не происходит, баланс/остатки не меняются, игрок видит точную сумму дефицита.
- **Переход 0→1 (`stage_upgrade`)** — единственная точка меняет `format: 'kiosk'` → `'grocery'`, `openingCash` не меняется. Создаётся **одна** операция `stage_upgrade`: `type: 'stage_upgrade'`, `storeId: source.id`, `cashDelta: -8000`, `amount: 8000`, `expenseCategory: 'expansion'`, `meta: { fromStage: 'kiosk', toStage: 'shop', cost: 8000 }`. **Отдельного дублирующего `expense` не создаётся.** Все существующие точки обновляют `dailyOperatingCost` до ставки нового этапа (50 ₽). `dailyCustomerBase` пересчитывается по этапу. Обрати внимание: `meta.fromStage`/`meta.toStage` — строки `BusinessStage`, не числа.
- **Переход 1→2 (`opening`)** — создаётся вторая точка `format: 'supermarket'`, `openingCash: 0`, `dailyOperatingCost: 200`, `dailyCustomerBase` по этапу 2. В журнал пишутся **три** операции (атомарно):
  1. `opening` — `storeId: source.id`, `cashDelta: -15000`, `amount: 15000`, `expenseCategory: 'expansion'`, `meta: { newStoreId, cost: 15000, format: 'supermarket', openingCapital: 20000 }`. **Отдельного `expense` не создаётся.**
  2. `cash_transfer_out` — `storeId: source.id`, `cashDelta: -20000`, `amount: 20000`, `transferId: T`, `meta: { amount: 20000 }`.
  3. `cash_transfer_in` — `storeId: newStore.id`, `cashDelta: +20000`, `amount: 20000`, `transferId: T`, `relatedOperationId: <out.id>`, `meta: { amount: 20000 }`.
  Итог: source теряет 35 000 ₽ (15 000 — расход `expansion`, 20 000 — перевод), newStore получает 20 000 ₽; совокупные деньги сети уменьшаются на 15 000 ₽ (реальный расход на открытие).
- **Переход 2→3 (`opening`)** — механика аналогична 1→2: третья точка `format: 'supermarket'`, `openingCash: 0`, `dailyOperatingCost: 400`; три операции (opening + transfer out + transfer in); все существующие точки обновляют `dailyOperatingCost` до 400 ₽.
- Максимум в первой версии — 3 магазина. Дополнительных открытий сверх указанных нет.
- Формат `'supermarket'` для всех новых точек, создаваемых на этапах 2 и 3 (`grocery`-филиалы в MVP не строятся; первая точка остаётся `'grocery'` после модернизации).
- **Деньги меняют только операции журнала**. Никаких «фоновых» списаний в обход `operations`. Если после перехода баланс изменился — это отражено в `cashDelta` соответствующей операции; `validateState` и `reconcile` проверяют это.

### 3.3. Рост сложности

С этапом растут: количество товаров, базовый поток покупателей, частота и размер корзин, число правил автоматизации, число магазинов и операций. Баланс должен оставаться проходимым: после старта должна существовать возможность получить прибыль за счёт правильной закупки. Не вводить случайные события, обнуляющие бизнес без предупреждения.

Пороги вынесены в `src/domain/schema.ts` (`PROGRESSION`) и проверяются тестами: тест «из старта можно дойти до сети за разумное число дней при разумной стратегии».

---

## 4. Модель данных

Все модели — TypeScript, в `src/domain/types.ts`. Названия полей можно адаптировать при сохранении семантики.

### 4.1. Общие типы

```ts
type Id = string;
type Money = number; // всегда целое число рублей, Number.isSafeInteger

type BusinessStage = 'kiosk' | 'shop' | 'supermarket' | 'chain';
type StoreFormat = 'kiosk' | 'grocery' | 'supermarket';
type OperationStatus = 'posted' | 'rejected';
type OperationSource = 'player' | 'automation' | 'simulation' | 'system';

type OperationType =
  | 'supply' | 'sale' | 'withdrawal' | 'expense'
  | 'cash_transfer_out' | 'cash_transfer_in'
  | 'stock_transfer_out' | 'stock_transfer_in'
  | 'stage_upgrade' | 'opening'
  | 'player_deposit';

type RejectionReason =
  | 'insufficient_funds'
  | 'insufficient_stock'
  | 'rent_unpaid'
  | 'insufficient_player_funds';

// Типизированные метаданные операции. Поле `meta` соответствует `Operation.type`.
interface OperationMetaMap {
  supply: { auto?: boolean; ruleId?: Id };
  sale: { unmet?: Array<{ productId: Id; qty: number }> };
  withdrawal: { amount: Money };
  expense: { amount: Money };
  cash_transfer_out: { amount: Money };
  cash_transfer_in: { amount: Money };
  stock_transfer_out: { amount: Money };
  stock_transfer_in: { amount: Money };
  stage_upgrade: { fromStage: BusinessStage; toStage: BusinessStage; cost: Money };
  opening: { newStoreId: Id; cost: Money; format: StoreFormat; openingCapital: Money };
  player_deposit: { amount: Money };
}

type OperationMeta = OperationMetaMap[OperationType];
```

Правила `Money`: целое число; `Number.isSafeInteger`; дробные значения запрещены; отрицательные суммы запрещены в командах создания; знак движения задаётся в `cashDelta`; форматирование — только в UI. Если формула даёт дробный результат, применяется `Math.round` в доменной функции — результат всегда целое.

### 4.2. Product

```ts
interface Product {
  id: Id;
  name: string;
  category: string;
  description?: string;
  icon: string;
  baseDailyDemand: number;       // базовый спрос, шт/день
  availableFromStage: BusinessStage;
  isActive: boolean;
}
```

Каталог описывает товар. Цена, себестоимость и остаток — у конкретного магазина (`StoreProduct`).

### 4.3. Store

```ts
interface Store {
  id: Id;
  name: string;
  format: StoreFormat;
  status: 'active' | 'closed';   // 'closed' = приостановка из-за неоплаты аренды
  createdAt: string;
  openingCash: Money;
  cashBalance: Money;
  dailyCustomerBase: number;
  dailyOperatingCost: Money;     // opex этапа, ненулевой
}
```

`openingCash` неизменяем. Для стартового ларька = 30 000 ₽; для филиалов = 0 (оборотные деньги приходят переводом). `format` — формат точки; общий этап компании — в `GameMeta.stage`.

`dailyCustomerBase` — **производная** величина: `round(сумма ожидаемого спроса всех товаров точки / AVG_BASKET_UNITS × FOOTFALL_PER_UNIT × trafficFactorOf(store))`, пересчитывается `refreshCustomerBases(state)`. Используется для визуальной сцены и прогноза, но не участвует в формуле спроса (см. 8.3). `FOOTFALL_PER_UNIT = 1.8` — сколько людей проходит мимо точки на одну проданную единицу: часть заходит и ничего не покупает, поэтому поток больше, чем корзин.

`status: 'closed'` — временная приостановка (см. раздел 5.5). В `'closed'` магазин не принимает покупателей, продажи не идут, opex не начисляется, остатки и `inventoryValue` сохраняются. Возврат в `'active'` — при следующей успешной оплате аренды (после любого из способов пополнения кассы: `cash_transfer_in` или `player_deposit`).

### 4.4. StoreProduct

```ts
interface StoreProduct {
  id: Id;
  storeId: Id;
  productId: Id;
  initialStockQty: number;            // неизменяем, для сверки; в первой версии 0
  stockQty: number;
  initialInventoryValue: Money;       // начальная балансовая стоимость остатка, для сверки
  inventoryValue: Money;              // суммарная балансовая стоимость остатка, целые рубли
  salePrice: Money;
  supplierUnitCost: Money;
  updatedAt: string;
}
```

`initialStockQty` и `initialInventoryValue` неизменяемы (для сверки; в первой версии 0). `inventoryValue` — суммарная балансовая стоимость всего остатка товара в этом магазине. **Средняя себестоимость единицы не хранится**: она вычисляется как `inventoryValue / stockQty` только для отображения, округляется до рубля в UI и не участвует в финансовых расчётах. `salePrice` и `supplierUnitCost` могут различаться между магазинами.

### 4.5. Operation (append-only журнал)

Типы первой версии: `supply`, `sale`, `withdrawal`, `expense`, `cash_transfer_out`, `cash_transfer_in`, `stock_transfer_out`, `stock_transfer_in`, `stage_upgrade`, `opening`, `player_deposit`. Операции append-only: не редактируются и не удаляются. В MVP обязательны все, кроме `stock_transfer_out/in` (товарные переводы — после приёмки).

```ts
interface OperationItem {
  productId: Id;
  productNameSnapshot: string;
  quantity: number;
  requestedQuantity?: number;
  unitPrice?: Money;
  unitCost?: Money;
  lineRevenue?: Money;
  lineCost?: Money;
  lineProfit?: Money;
}

interface StockChange {
  productId: Id;
  quantityBefore: number;
  quantityDelta: number;
  quantityAfter: number;
  inventoryValueBefore: Money;
  inventoryValueAfter: Money;
}

interface Operation {
  id: Id;
  sequence: number;
  createdAt: string;
  gameDay: number;
  storeId: Id;
  type: OperationType;
  status: OperationStatus;
  source: OperationSource;
  items: OperationItem[];
  stockChanges: StockChange[];
  cashBefore: Money;
  cashDelta: Money;
  cashAfter: Money;
  amount: Money;
  revenue: Money;
  cogs: Money;
  grossProfit: Money;
  expenseCategory?: 'rent' | 'wages' | 'utilities' | 'marketing' | 'maintenance' | 'other' | 'expansion';
  ownerWalletDelta?: Money;
  relatedOperationId?: Id;
  transferId?: Id;
  batchId?: Id;
  rejectionReason?: RejectionReason;
  meta?: OperationMeta;
  note?: string;
}
```

`amount` — абсолютная сумма; знак — в `cashDelta`. Для `supply` — полная закупочная стоимость; для `sale` — выручка; для `withdrawal`/`expense`/перевода/`player_deposit` — сумма движения; для `stage_upgrade`/`opening` — стоимость перехода. `revenue`, `cogs`, `grossProfit` заполняются только для продаж; для остальных 0. `ownerWalletDelta` заполняется только у `withdrawal` (+) и `player_deposit` (−). `items`/`stockChanges` могут быть пустыми для операций без товаров; для товарных — обязательны.

`meta` — типизированные метаданные (см. `OperationMetaMap` в 4.1); поле должно соответствовать `type`. Для `stage_upgrade` поля `fromStage`/`toStage` — строки `BusinessStage` (`'kiosk'`, `'shop'`, `'supermarket'`, `'chain'`), не числовые индексы. Для `rejected`-операций `meta` сохраняет намерение (что пытались сделать), если применимо.

Для `rejected`: сохранять намерение (тип, магазин, товары, запрошенное количество); `cashDelta = 0`; `cashBefore = cashAfter`; `stockChanges = []`; фактические количества 0; `rejectionReason` из union `RejectionReason`; операция не участвует в финансовых и складских итогах.

### 4.6. PlayerWallet

```ts
interface PlayerWallet {
  initialBalance: Money;
  currentBalance: Money;
  totalWithdrawn: Money;
  totalDeposited: Money;
}
```

Личные деньги игрока. `withdrawal` увеличивает `currentBalance` и `totalWithdrawn`, `player_deposit` уменьшает `currentBalance` и увеличивает `totalDeposited`. Инвариант: `currentBalance = initialBalance + totalWithdrawn − totalDeposited` (проверяется в `validateState`).

### 4.7. AutomationRule и AutomationEvent

```ts
interface AutomationRule {
  id: Id;
  storeId: Id;
  productId: Id;
  enabled: boolean;
  triggerBelowOrEqualQty: number;
  targetStockQty: number;
  maxOrderQty?: number;
  cooldownDays: number;             // не чаще раза в N дней; 1 = раз в день (защита от циклов)
  lastTriggeredGameDay?: number;
  createdAt: string;
}

interface AutomationEvent {
  id: Id;
  ruleId: Id;
  storeId: Id;
  productId: Id;
  gameDay: number;
  createdAt: string;
  status: 'ordered' | 'rejected' | 'skipped';
  stockBeforeQty: number;
  stockAfterQty: number;
  orderedQty: number;
  amount: Money;
  operationId?: Id;
  message: string;
}
```

### 4.8. DemandModel и DemandRecord

```ts
interface DemandModel {
  id: Id;
  storeId: Id;
  productId: Id;
  algorithmVersion: 1;
  windowDays: number;             // 7
  sampleDays: number;
  baselineDailyDemand: number;
  averageRequestedDemand: number;
  demandFactor: number;           // 0.5–1.8
  lastUpdatedGameDay?: number;
  isEnabled: boolean;
  updatedAt: string;
}

interface DemandRecord {
  id: Id;
  storeId: Id;
  productId: Id;
  gameDay: number;
  requestedQty: number;
  fulfilledQty: number;
  lostQty: number;
}
```

Модель учится на `requestedQty`, а не только на `sold` — товар, которого не было на складе, не получает ошибочно пониженный спрос.

### 4.9. GameMeta

```ts
interface GameMeta {
  id: 'main';
  schemaVersion: number;
  currentGameDay: number;
  stage: BusinessStage;
  playerWallet: PlayerWallet;
  simulationSeed: number;
  createdAt: string;
  updatedAt: string;
}
```

---

## 5. Экономика и обязательные правила

### 5.1. Деньги и точность

Все цены и суммы — в целых рублях. Дробные значения запрещены; копейки не используются. Все денежные поля — `Number.isSafeInteger`, проверяется в `validateState` и тестах. UI показывает сумму как целое число рублей с разделителями тысяч и обозначением `₽` (например, `30 000 ₽`). Проверка достаточности — до записи операции. Баланс магазина и личный баланс игрока — разные сущности и разные показатели.

Если формула даёт дробный результат, применяется `Math.round` в доменной функции — результат всегда целое. Округление выполняется только в доменном слое и покрывается тестами.

### 5.2. Закупка / поставка (инвентарная стоимость)

Для проведённой поставки: `stockAfter = stockBefore + quantity`; `cashDelta = -totalPurchaseCost`; `cashAfter = cashBefore - totalPurchaseCost`.

**Балансовая стоимость остатка** растёт на точную стоимость партии:
```
inventoryValueAfter = inventoryValueBefore + quantity * supplierUnitCost
```

`averageUnitCost` не хранится — средняя себестоимость для отображения = `inventoryValue / stockQty`, округляется до рубля только в UI.

**Нехватка денег:** заказ отклоняется целиком (частичная поставка не выполняется). Запас и деньги не меняются. В журнал — `rejected` с `insufficient_funds` и фактическим изменением 0. UI показывает, сколько денег не хватает. Игрок может изменить количество или повторить позже.

### 5.3. Продажа (пропорциональный COGS, агрегация корзины)

**Обязательная предобработка корзины.** Перед расчётом COGS и проведением продажи все строки `items` агрегируются по `productId`: если один товар встречается в корзине несколькими строками, их `quantity` суммируются. После агрегации каждый `productId` в корзине встречается **не более одного раза**. Это защищает от двойного списания себестоимости и гарантирует, что `Σ lineCost = cogs`.

Пример: корзина `[{ productId: 'bread', quantity: 2 }, { productId: 'bread', quantity: 3 }]` → агрегируется в `[{ productId: 'bread', quantity: 5 }]`. Одна строка, одна себестоимость.

Для проведённой продажи: `stockAfter = stockBefore - quantity`; `cashDelta = +saleRevenue`; `cashAfter = cashBefore + saleRevenue`.

**Себестоимость продажи** списывается пропорционально текущей балансовой стоимости остатка. Для каждого товара независимо: если до продажи на складе `Q_p` единиц товара `p` общей стоимостью `V_p` рублей, продано `q_p` единиц:

- если `q_p === Q_p`: `lineCost_p = V_p` (последняя продажа списывает весь оставшийся рублёвый остаток без расхождения);
- иначе: `lineCost_p = Math.round(V_p * q_p / Q_p)`;
- `inventoryValueAfter_p = V_p - lineCost_p`.

Все значения — целые рубли. На последней продаже списывается ровно то, что осталось — **никакого накопленного дрейфа**.

**COGS корзины (несколько товаров):** `lineCost` считается для каждой агрегированной строки отдельно по правилу выше. `operation.cogs = Σ lineCost по всем items`. Сумма `lineCost` в items должна точно совпадать с `operation.cogs`. Валовая прибыль = `operation.revenue - operation.cogs` — тоже по корзине.

**Ручная продажа:** если хотя бы одного товара в корзине (после агрегации) недостаточно (`q_p > Q_p` хотя бы для одного `p`) — вся корзина отклоняется, остатки и деньги не меняются, `rejected` с `insufficient_stock`.

**Продажи в симуляции:** покупатель может запросить больше, чем есть. Магазин продаёт доступное, не больше остатка (`q_p = min(requested_p, Q_p)`). Проведённая продажа содержит только реально проданное; недостающее — в `DemandRecord.lostQty` как неудовлетворённый спрос. Отрицательные остатки запрещены.

### 5.4. Снятие и пополнение денег владельцем

**Снятие (`withdrawal`)** — только на положительную сумму ≤ денег магазина. Деньги магазина уменьшаются, `playerWallet.currentBalance` увеличивается, `totalWithdrawn` растёт, операция `withdrawal` хранит `ownerWalletDelta: +amount`, `meta: { amount }`. Снятие **не является расходом бизнеса и не уменьшает прибыль**.

**Пополнение (`player_deposit`)** — только на положительную сумму ≤ личных денег игрока (`playerWallet.currentBalance`). Личные деньги уменьшаются, `totalDeposited` растёт, деньги магазина увеличиваются. Операция `player_deposit` хранит `ownerWalletDelta: -amount`, `meta: { amount }`, `cashDelta: +amount`. Если `playerWallet.currentBalance < amount` — операция отклоняется (`rejected`, `reason: 'insufficient_player_funds'`). Пополнение — **не выручка, не уменьшает прибыль**; это вклад владельца, зеркальный `withdrawal`.

`player_deposit` доступен в любое время (не только для восстановления) и служит, в частности, способом восстановить приостановленный магазин, когда нет других активных точек для `cash_transfer_in`.

Сумма снятий и пополнений показывается отдельно за период и за всё время.

### 5.5. Операционные расходы, приостановка магазина и восстановление

Категории: `rent`, `wages`, `utilities`, `marketing`, `maintenance`, `other`, `expansion`. Расход создаётся только как оплаченная операция. Если денег недостаточно — расход отклоняется, деньги не меняются, UI показывает дефицит.

**Opex обязателен и ненулевой.** Каждый завершённый игровой день создаёт одну операцию `expense` категории `rent` на `Store.dailyOperatingCost` (по этапам: 10 / 50 / 200 / 400 ₽ на точку).

**Плата за модернизацию и открытие.** `stage_upgrade` и `opening` — это **сами по себе расходные операции** с `expenseCategory: 'expansion'`, `cashDelta < 0`, `amount > 0`. Отдельного дублирующего `expense` не создаётся: `stage_upgrade` и `opening` уже фиксируют и расход денег, и переход. Их `cashDelta` — единственный источник изменения кассы при этих событиях (плюс пара `cash_transfer_out`/`cash_transfer_in` при открытии нового магазина).

**Неоплаченная аренда (приостановка):**

- При попытке списать opex в конце дня, если `store.cashBalance < store.dailyOperatingCost`:
  - Создаётся `expense`-операция со `status: 'rejected'`, `reason: 'rent_unpaid'`.
  - `store.status` → `'closed'`.
  - Задолженность **НЕ накапливается** (долг не растёт, никаких отрицательных балансов).
- Пока `store.status === 'closed'`:
  - Покупатели не приходят, продажи не идут.
  - Opex не начисляется (нечего списывать, нет долгов).
  - Остатки и `inventoryValue` сохраняются.
  - **Правила автоматизации не срабатывают** (см. раздел 7.2): заказ в приостановленный магазин не создаётся, `AutomationEvent` не пишется, деньги не списываются.

**Восстановление — два способа:**

1. **`cash_transfer_in`** из другого активного магазина (доступно на этапе сети) — перевод денег из точки-источника в приостановленную.
2. **`player_deposit`** — игрок вносит из личных средств. **Это единственный способ восстановить стартовый ларёк, когда других точек ещё нет.**

При следующей попытке закрыть день (или при ручной проверке), если после пополнения `store.cashBalance >= store.dailyOperatingCost`, opex списывается, `store.status` → `'active'`, магазин снова работает.

В интерфейсе показывается явное предупреждение «Магазин приостановлен: не хватает на аренду» с двумя кнопками: «Перевести из другой точки» (если есть активные точки) и «Пополнить из личных средств» (если у игрока есть деньги).

Закупка не считается расходом периода в момент поставки — она превращает деньги в товарный запас; себестоимость признаётся в момент продажи через COGS. Плата за модернизацию/открытие — операции `stage_upgrade`/`opening` категории `expansion`.

### 5.6. Переводы между магазинами

Денежный перевод — пара связанных операций: `cash_transfer_out` (отрицательный `cashDelta`) и `cash_transfer_in` (положительный), одинаковые `transferId`, ссылки друг на друга, одинаковая сумма. Сумма переводов внутри сети при консолидации равна нулю. Перевод не является выручкой, расходом или прибылью.

Товарный перевод — пара `stock_transfer_out` / `stock_transfer_in`; количество и стоимость переносятся, не становясь продажей или закупкой; `inventoryValue` в получателе обновляется с учётом переданного товара. **В MVP товарные переводы отложены** — только денежные.

### 5.7. Финансовые показатели и формулы

Период — фильтр по игровым дням или датам. По умолчанию — текущий день и накопительный итог.

- **Выручка** = Σ `revenue` по `posted` продажам.
- **COGS** = Σ `cogs` по `posted` продажам.
- **Валовая прибыль** = выручка − COGS.
- **Операционные расходы** = Σ `posted` расходов категорий `rent`, `wages`, `utilities`, `marketing`, `maintenance`, `other`.
- **Расходы на расширение** = Σ `posted` `stage_upgrade` и `opening` (у них `expenseCategory: 'expansion'`) плюс `posted` `expense` категории `expansion`, если такие есть.
- **Результат периода до налогов** = валовая прибыль − операционные расходы − расходы на расширение.
- **Денежный поток магазина** = Σ `cashDelta` всех `posted` денежных операций магазина за период.
- **Остаток денег магазина на конец периода** = остаток на начало периода + денежный поток периода.
- **Стоимость товарного запаса** = Σ `inventoryValue` по всем товарам и магазинам.
- **Снято владельцем** = Σ `posted` `withdrawal` за период; отдельный показатель, не расход бизнеса.
- **Внесено владельцем** = Σ `posted` `player_deposit` за период; отдельный показатель, не выручка и не расход бизнеса.
- **Личные деньги владельца** = `initialBalance + totalWithdrawn − totalDeposited`.

Для сети переводы между магазинами взаимно исключаются при консолидированном денежном потоке. Налоги, кредиты, проценты, амортизация в первой версии не моделируются — это явно указано в интерфейсе финансов.

**Прибыль ≠ изменение денег в кассе.** Закупки влияют на кассу сразу, на прибыль — по мере продажи через COGS. Снятие уменьшает кассу, но не прибыль; пополнение увеличивает кассу, но не прибыль.

---

## 6. Сверка и целостность данных

### 6.1. Сверка-уравнение

Функция `reconcile(state, dayFrom?, dayTo?)` возвращает объект с четырьмя расхождениями: `cashDifference`, `stockDifference`, `inventoryValueDifference`, `walletDifference`.

**Период сверки.** По умолчанию `dayFrom = 1`, `dayTo = state.meta.currentGameDay` (вся история). Для периода `[dayFrom, dayTo]` **начальные балансы считаются на начало периода** — не на старт игры:

```
cash_at_start(dayFrom) = openingCash
                       + Σ(cashDelta всех posted операций магазина с gameDay < dayFrom)
```

Аналогично для stock и inventory:
```
stock_at_start(p, dayFrom) = initialStockQty_p
                           + Σ(quantityDelta posted stockChanges по товару p с gameDay < dayFrom)
inventoryValue_at_start(p, dayFrom) = initialInventoryValue_p
                                    + Σ(inventoryValueAfter - inventoryValueBefore posted с gameDay < dayFrom)
```

**Ожидаемые балансы на конец периода:**
```
expectedCash_at_end = cash_at_start(dayFrom)
                    + Σ(cashDelta всех posted операций магазина с dayFrom <= gameDay <= dayTo)
expectedStock_at_end(p) = stock_at_start(p, dayFrom)
                        + Σ(quantityDelta posted stockChanges по p с dayFrom <= gameDay <= dayTo)
expectedInventoryValue_at_end(p) = inventoryValue_at_start(p, dayFrom)
                                 + Σ(inventoryValueAfter - inventoryValueBefore с dayFrom <= gameDay <= dayTo)
expectedWallet_at_end = wallet_at_start(dayFrom)
                      + Σ(ownerWalletDelta posted withdrawal и player_deposit с dayFrom <= gameDay <= dayTo)
```

**Фактические балансы на конец периода:**
- если `dayTo === state.meta.currentGameDay`: `actualCash = store.cashBalance`, `actualStock = storeProduct.stockQty`, `actualInventoryValue = storeProduct.inventoryValue`, `actualWallet = playerWallet.currentBalance` (актуальное состояние доступно);
- если `dayTo < state.meta.currentGameDay`: исторический снапшот в MVP не хранится — сверка для закрытых периодов **не поддерживается**; `reconcile` возвращает `reconciled: null, reason: 'historical_snapshots_not_supported'`. Для отчётов по закрытым периодам доступны только агрегаты P&L (раздел 5.7).

**Расхождения:**
```
cashDifference = actualCash - expectedCash_at_end
stockDifference(p) = actualStock(p) - expectedStock_at_end(p)
inventoryValueDifference(p) = actualInventoryValue(p) - expectedInventoryValue_at_end(p)
walletDifference = actualWallet - expectedWallet_at_end
```

**Ожидаемый результат: все четыре расхождения = 0** (для периода, заканчивающегося текущим днём).

`reconcile` **проверяет**, что журнал операций покрывает все изменения балансов. Если `cashBalance` был изменён в обход журнала (баг), расхождение будет ненулевым. Автотест на это обязателен (раздел 12.2).

### 6.2. Дополнительные проверки

- У `posted` продажи остаток после операции не отрицателен.
- Все денежные поля являются целыми безопасными числами (`Number.isSafeInteger`).
- У `posted` поставки денежный баланс после операции не отрицателен.
- У каждой пары переводов есть парная операция с тем же `transferId` и суммой.
- Сумма `cash_transfer_out` сети = сумме `cash_transfer_in` сети по каждому завершённому переводу.
- Суммы строк операции сходятся с итоговыми полями (`Σ lineCost = cogs`, `Σ lineRevenue = revenue`).
- `cashAfter = cashBefore + cashDelta`.
- Для `rejected` денежные и складские изменения равны нулю.
- `rejectionReason` — только из union `RejectionReason`.
- `meta` соответствует `type` (через `OperationMetaMap`); для `stage_upgrade` `meta.fromStage`/`meta.toStage` — строки `BusinessStage`.
- `playerWallet.currentBalance === playerWallet.initialBalance + playerWallet.totalWithdrawn − playerWallet.totalDeposited`.
- В `items` одной продажи каждый `productId` встречается не более одного раза (агрегация корзины).

Экран сверки показывает статус по каждому магазину и товару, число проверенных операций, найденные расхождения, возможность открыть проблемную запись. Нельзя скрывать ошибки округлением или переписывать журнал.

---

## 7. Автоматизация закупок

### 7.1. Правило

Игрок создаёт правило для товара и магазина: включено/выключено; `triggerBelowOrEqualQty`; `targetStockQty`; необязательный `maxOrderQty`; `cooldownDays` (по умолчанию 1).

Условие: `currentStock <= triggerBelowOrEqualQty` И `gameDay - lastTriggeredGameDay >= cooldownDays`.
Объём: `orderQty = min(targetStockQty - currentStock, maxOrderQty если задан)`.
Если `orderQty <= 0` — заказ не создаётся.

### 7.2. Момент проверки

Правило проверяется после каждой `posted` продажи, меняющей остаток товара, и при ручном запуске проверки. Cooldown (`cooldownDays >= 1`) защищает от циклов; при `cooldownDays = 1` правило срабатывает не более одного раза за игровой день. После успешного заказа запас растёт, деньги уменьшаются.

**Правила автоматизации проверяются только для магазинов в статусе `active`.** Для магазинов в статусе `closed` правила не срабатывают: заказ не создаётся, `AutomationEvent` не пишется, деньги не списываются. Это защищает сверку и не создаёт бессмысленных заказов в приостановленную точку.

### 7.3. Нехватка денег

Если денег недостаточно на полный автоматический заказ: поставка отклоняется целиком; деньги и остаток не меняются; в журнал — `rejected` `supply` с `source: 'automation'`; в `AutomationEvent` — статус `rejected`, сумма, причина, текст; правило не повторяет заказ до следующего игрового дня; игрок видит уведомление и может изменить правило/пополнить кассу.

### 7.4. Журнал автоматизации

Отдельный журнал показывает: дату и игровой день; магазин и товар; сработавшее правило; остаток до проверки; заказанное количество; стоимость; статус (`ordered` / `rejected` / `skipped`); ссылку на связанную операцию. Автоматизация не должна молча менять остатки или деньги.

---

## 8. Адаптация спроса

### 8.1. Цель

Система постепенно корректирует будущий спрос на товары по истории поведения покупателей. Адаптация влияет только на будущую генерацию спроса и никогда не меняет уже проведённые продажи, закупки, остатки и финансовые показатели прошлых периодов.

### 8.2. Источник данных

Для каждого активного товара, магазина и завершённого игрового дня сохраняется `DemandRecord` (в том числе с нулевым спросом): `requestedQty`, `fulfilledQty`, `lostQty = requestedQty - fulfilledQty`. Модель использует `requestedQty`, а не только фактические продажи — это не позволяет ошибочно снизить прогноз спроса на товар, который часто отсутствовал.

### 8.3. Алгоритм первой версии

- окно анализа: последние 7 завершённых игровых дней;
- минимум наблюдений: 3 дня;
- базовый спрос товара на этапе — `Product.baseDailyDemand * STAGE_CONFIG[stage].demandScale`;
- средний запрошенный спрос за доступные дни;
- наблюдаемый коэффициент = `averageRequestedDemand / baselineDailyDemand`;
- сглаживание: `newFactor = 0.7 * oldFactor + 0.3 * observedFactor`;
- ограничение: `demandFactor` в диапазоне `0.5–1.8`;
- если данных меньше 3 дней — коэффициент остаётся `1.0`;
- ожидаемый спрос = `Math.max(0, Math.round(baselineDailyDemand * demandFactor))`;
- фактический спрос дня = ожидаемый спрос с воспроизводимым отклонением `randAround(rng, expected, 0.4)`.

`baselineDailyDemand` в `DemandModel` хранит уже отмасштабированное значение (база × `demandScale` этапа), поэтому при смене этапа базовая линия и наблюдаемый спрос растут вместе, а изученный коэффициент сохраняет смысл.

Случайные значения симуляции зависят от сохранённого seed — одинаковое начальное состояние и seed дают воспроизводимый результат.

**Связь с `Store.dailyCustomerBase`.** Размер потока покупателей — производная величина, а не вход модели: `dailyCustomerBase = round(сумма ожидаемого спроса всех товаров точки / AVG_BASKET_UNITS × FOOTFALL_PER_UNIT × trafficFactorOf(store))`, где `AVG_BASKET_UNITS = 2.55`, `FOOTFALL_PER_UNIT = 1.8` (добавлено в v2.3). Пересчёт выполняет `refreshCustomerBases(state)` после изменения спроса или этапа. Это убирает противоречие ранней редакции SPEC, где `dailyCustomerBase` описывался как независимый параметр магазина и мог разойтись с формулой спроса.

### 8.4. Сброс адаптации

Кнопка «Сбросить адаптацию»: возвращает коэффициенты к `1.0`; очищает только параметры/состояние модели спроса; сохраняет историю операций, продажи, закупки, остатки и `DemandRecord`; не меняет деньги и товары; показывает подтверждение и сообщение о результате.

В аналитике отображаются: базовый спрос, текущий коэффициент, средний фактический запрос, количество дней наблюдений, дата последнего обновления.

---

## 9. Игровой день и детерминизм

### 9.1. Порядок работ дня

День идёт сам, по таймеру, и закрывается кнопкой «Закрыть день». За каждый день:

1. генерация покупателей на основе этапа и базового потока (для магазинов в статусе `active`);
2. для каждого часа: покупатели приходят по `HOUR_TRAFFIC`, каждая покупка — своя операция `sale`;
3. в конце смены продавец присваивает часть товара (`runStaffTheft`), если его рейтинг ниже 10;
4. кражи Visitors списываются с того, что реально стоит на полках, охрана уменьшает потери;
5. запись неудовлетворённого спроса в `DemandRecord`;
6. товаровед докупает товар, автоматические правила срабатывают;
7. списываются аренда, электричество, зарплаты; при нехватке денег — `rejected` и `store.status → 'closed'` (раздел 5.5);
8. обновление модели спроса для будущих дней.

### 9.2. PRNG (зафиксировано)

```ts
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
```

Seed хранится в `GameMeta.simulationSeed` и обновляется при каждой новой игре, чтобы два забега не шли день в день одинаково. Каждый час считается на своём потоке `hourRng(daySeed, hour)`, поэтому прерванный и продолженный день воспроизводится точно.

### 9.3. Ограничения

- Каждая покупка, поставка, расход — отдельная запись в журнале операций.
- Для операций одного покупателя допускается одна продажа с несколькими товарными строками.
- День фиксируется атомарно: успешно завершённый день сохранён целиком; ошибка не оставляет частично обновлённые баланс и остатки.
- Итоги дня: количество покупателей, операций, выручка, себестоимость, расходы, результат периода, число автоматических заказов, неудовлетворённый спрос.

---

## 10. Сохранение прогресса

- Основное хранилище — IndexedDB через `src/storage/adapter.ts` + `indexeddb.ts`.
- Сохраняются: магазины, товары, остатки, цены, операции, личный баланс, правила и события автоматизации, `DemandModel`, `DemandRecord`, seed, игровой день.
- Запись операции + обновление баланса + обновление остатков + обновление `inventoryValue` — в одной транзакции IndexedDB.
- `schemaVersion` и миграции обязательны.
- После перезапуска страницы игра восстанавливается в том же состоянии.
- Если IndexedDB недоступна или запись завершилась ошибкой — игрок получает понятное сообщение; нельзя показывать действие как успешное до подтверждения записи.
- Функция полного сброса игры с подтверждением (отличается от сброса адаптации).
- Экспорт/импорт JSON желателен, но не обязателен для MVP.

---

## 11. Интерфейс

### 11.1. Общая идея

Визуально привлекательный 2D-симулятор. Рекомендуемое направление — чистая стилизованная иллюстрация или изометрическая 2D-сцена без полноценного игрового движка.

### 11.2. Экраны (табы в MVP)

1. **Главная / игровой мир** — текущий магазин, покупатели, заметные показатели, быстрые действия.
2. **Товары и склад** — таблица товаров, остатки, цены, себестоимость, поиск и фильтры.
3. **Поставщики / закупка** — выбор товаров и количеств, сумма заказа, проверка доступных денег, приёмка поставки.
4. **Операции** — журнал закупок, продаж, снятий, пополнений, расходов и переводов.
5. **Финансы** — выручка, COGS, прибыль, расходы, баланс магазина, личные деньги, снятия и пополнения, сверка.
6. **Автоматизация** — создание/редактирование правил и история срабатываний.
7. **Аналитика** — динамика продаж, спрос, коэффициенты адаптации, неудовлетворённый спрос, сброс адаптации.
8. **Развитие** — этапы, условия переходов, новые возможности.
9. **Сеть** — список магазинов и сводные показатели (доступен после открытия второго магазина).

### 11.3. Таблицы

Поддерживают: текстовый поиск; фильтр по магазину; фильтр по типу и статусу операции; фильтр по товару; фильтр по дате/игровому дню; сортировку по основным колонкам; пагинацию (по умолчанию 50 строк); просмотр подробностей строки (товары, количество, цены, сумма, остатки и деньги до/после). При большом объёме нельзя рендерить тысячи строк одновременно; фильтрация и пагинация — по возможности через запросы к IndexedDB.

### 11.4. Обязательные визуальные состояния

Успешная поставка; успешная продажа; отклонённая закупка из-за нехватки денег; попытка продажи при недостатке остатка; срабатывание автоматизации; отклонённый автоматический заказ; изменение коэффициента спроса; доступность следующего этапа; ошибка сверки; **магазин приостановлен из-за неоплаты аренды** (с явным предупреждением и кнопками «Перевести из другой точки» / «Пополнить из личных средств»).

### 11.5. Адаптивность и доступность

Desktop — боковая навигация и рабочая область. Mobile — компактная навигация (нижняя панель или выдвижное меню), карточки показателей, горизонтально прокручиваемые/адаптированные таблицы. Основные действия доступны на сенсорном экране. Интерактивные элементы с понятным фокусом и доступными подписями. Уважать `prefers-reduced-motion`; анимации декоративные и не мешают операциям. Не использовать анимацию как единственный способ сообщить об ошибке или успехе.

---

## 12. Тестирование (Vitest)

### 12.1. Деньги и экономика

- поставка увеличивает запас и уменьшает деньги на правильную сумму;
- поставка увеличивает `inventoryValue` на точную стоимость партии;
- поставка при нехватке денег отклоняется, баланс/запас не меняются;
- продажа уменьшает запас и увеличивает деньги;
- продажа списывает COGS пропорционально (`Math.round(V*q/Q)`), при `q === Q` — `cogs = V`;
- после серии продаж `inventoryValue` при нулевом остатке равен 0 (нет дрейфа);
- **агрегация корзины: `applySale([{productId:'x',qty:2},{productId:'x',qty:3}])` → одна строка `qty=5`, COGS считается один раз**;
- **COGS корзины из нескольких товаров = Σ lineCost по строкам; `operation.cogs` точно равен сумме `lineCost`**;
- продажа сверх остатка отклоняется (ручная);
- симуляция продаёт только доступный запас и записывает потерянный спрос;
- закупка не попадает в расходы периода до продажи;
- снятие уменьшает деньги магазина и увеличивает личный баланс;
- снятие не уменьшает прибыль;
- **пополнение (`player_deposit`) увеличивает деньги магазина и уменьшает личные; не увеличивает прибыль; при `amount > playerWallet.currentBalance` — `rejected` с `insufficient_player_funds`**;
- расход уменьшает деньги и результат периода;
- **неоплата аренды → `expense` `rejected` с `rent_unpaid`, `store.status = 'closed'`**;
- **`stage_upgrade` — одна операция с `cashDelta < 0` и `expenseCategory: 'expansion'`, `meta.fromStage`/`meta.toStage` — строки `BusinessStage` (`'kiosk'`→`'shop'`), отдельного `expense` нет; после неё `store.cashBalance` уменьшен ровно на `cost`**;
- **`opening` + `cash_transfer_out` + `cash_transfer_in` — три операции, сеть теряет ровно 15 000 ₽, новая точка получает 20 000 ₽ через перевод, отдельного `expense` нет**;
- переводы между магазинами не меняют совокупные деньги сети.

### 12.2. Журнал и сверка (главный инвариант)

- `cashAfter = cashBefore + cashDelta` для каждой операции;
- `reconcile()` (вся история) даёт `cashDifference = 0` после последовательности закупок, продаж, расходов, снятий, пополнений, переводов, `stage_upgrade`, `opening`;
- `stockDifference = 0` после поставок, продаж;
- `inventoryValueDifference = 0` после поставок и продаж;
- `walletDifference = 0` после снятий и пополнений;
- **seeded-симуляция ≥ 500 операций → все четыре расхождения = 0** (`cash`, `stock`, `inventoryValue`, `wallet`);
- `reconcile(state, dayFrom, currentGameDay)` для произвольного `dayFrom` даёт те же нулевые расхождения (начальные балансы на начало периода);
- `reconcile(state, dayFrom, historicalDayTo)` где `historicalDayTo < currentGameDay` возвращает `reconciled: null, reason: 'historical_snapshots_not_supported'`;
- отклонённые операции не влияют на расчёты;
- парные переводы имеют одинаковые сумму и `transferId`;
- проведённые операции нельзя изменить обычной командой;
- все денежные поля проходят `Number.isSafeInteger`;
- `rejectionReason` — только из union `RejectionReason`;
- `playerWallet.currentBalance === initialBalance + totalWithdrawn − totalDeposited`;
- в `items` одной продажи каждый `productId` встречается не более одного раза.

### 12.3. Автоматизация и адаптация

- правило срабатывает на пороге;
- cooldown соблюдается: при `cooldownDays = 1` не более раза в день, при `cooldownDays = 3` — не чаще раза в 3 дня;
- заказ восстанавливает остаток до целевого с учётом лимита;
- недостаток денег создаёт отклонённый заказ и событие автоматизации;
- **правило автоматизации не срабатывает для магазина в статусе `'closed'`: заказ не создаётся, `AutomationEvent` не пишется, `cashBalance` и `stockQty` не меняются**;
- спрос адаптируется только после минимума дней (3);
- коэффициент ограничен 0.5–1.8;
- сброс возвращает 1.0 и не меняет историю;
- модель учится на `requestedQty`, а не только на `fulfilledQty` (тест: товар отсутствовал, спрос не падает).

### 12.4. Сохранение и детерминизм
- состояние восстанавливается после повторной загрузки;
- миграция схемы не теряет операции;
- все денежные поля остаются целыми после сериализации/десериализации;
- день с одним seed воспроизводится час за часом;
- сбой одного дня не оставляет частично изменённые деньги и остатки;
- закрытые дни не пересчитываются при адаптации.

### 12.5. Баланс прогрессии

- тест «из старта можно дойти до сети за разумное число дней при разумной стратегии» (например, ≤ 200 игровых дней при стратегии закупки по спросу);
- тест «стоимость открытия точек не делает сеть недостижимой при стартовых 30 000 ₽»;
- тест «пороги 75k/20 → 200k/60 → 300k/80 проходятся при opex 10/50/200/400 без остановки магазина» (стратегия разумная: закупка по спросу, автоматизация со 2-го этапа).

### 12.6. Восстановление приостановленного магазина

- ларёк ушёл в `closed` (нет денег на аренду); игрок вносит `player_deposit` на сумму ≥ `dailyOperatingCost`; при следующем закрытии дня аренда списана, `status = 'active'`, магазин снова принимает покупателей;
- при отсутствии личных денег `player_deposit` отклонён (`insufficient_player_funds`), магазин остаётся `closed`;
- при наличии второй активной точки восстановление через `cash_transfer_in` работает так же, как через `player_deposit`;
- **автоматизация в `closed`-магазине не срабатывает даже при остатке ниже порога (см. 12.3)**.

---

## 13. Сценарий приёмки («Как проверить»)

1. Новая игра: ларёк, 30 000 ₽, каталог, нулевые остатки.
2. Купить товар: запас+, деньги−, запись поставки с ценой, количеством, суммой, балансами до/после, `inventoryValue` вырос.
3. Повторная закупка по другой цене: `inventoryValue` = сумма партий (не среднее × количество).
4. Продать часть: остаток−, деньги+, операция с выручкой и COGS; COGS пропорционален текущей `inventoryValue`.
5. Продать весь остаток: `cogs = V`, `inventoryValue` = 0.
6. **Продать корзину с двумя строками одного товара: строки агрегируются, COGS считается один раз**.
7. Попытка продать больше остатка (ручная): отклонено, остаток и деньги прежние.
8. Попытка закупки дороже денег: отклонено целиком, UI показывает сумму нехватки, баланс и остатки не меняются.
9. Снять часть денег: деньги магазина−, личные+, отдельное отображение снятий, прибыль не уменьшилась.
10. **Пополнить кассу из личных средств (`player_deposit`): личные−, касса+, прибыль не изменилась**.
11. Правило автоматизации: запас до порога → событие, связанная поставка, изменение остатков/денег, cooldown соблюдён.
12. Несколько закрытых дней: число операций, поиск, фильтры, пагинация.
13. Сверка (вся история): нулевые расхождения по деньгам, остаткам, инвентарной стоимости, личному балансу.
14. Сверка за период (dayFrom = 5, dayTo = current): нулевые расхождения; начальные балансы учтены.
15. Накопить данные: коэффициент спроса изменился; следующие дни показывают влияние на спрос.
16. Сброс адаптации: коэффициент 1.0, операции и балансы не изменились.
17. Условия перехода 0→1: **одна операция `stage_upgrade`** с `cashDelta: −8000`, `expenseCategory: 'expansion'`, `meta: { fromStage: 'kiosk', toStage: 'shop', cost: 8000 }`, format `kiosk` → `grocery`, `dailyOperatingCost` обновлён до 50 ₽, отдельного `expense` нет.
18. Условия перехода 1→2: **три операции** — `opening` (−15 000, `expansion`) + `cash_transfer_out` (−20 000) + `cash_transfer_in` (+20 000); новая точка `supermarket`, всего 2 точки; сеть потеряла ровно 15 000 ₽; отдельного `expense` нет.
19. Условия перехода 2→3: то же, всего 3 точки, `dailyOperatingCost` обновлён до 400 ₽ у всех.
20. **Нехватка денег на аренду ларька: `expense` `rejected` с `rent_unpaid`, `store.status = 'closed'`, покупателей нет; правило автоматизации в `closed` не срабатывает; восстановление через `player_deposit` (личные→касса); на следующем закрытии дня аренда списана, `status = 'active'`**.
21. Перезагрузка страницы: прогресс, журнал, настройки, адаптация сохранились.

**Проверки v2.1** (добавлены к списку выше, все покрыты тестами `tests/unit/customers-staff.test.ts`):

22. Пустая полка: покупатель уходит, репутация −1; при репутации 0 поток падает до 35 %.
23. Чистый день: репутация +2 (+3 при нанятом продавце), но не выше 100.
24. План дня: в `crowd` только известные типы покупателей, детей нет ночью (до 8 и после 21).
25. Режим 18+, без продавца: ребёнок покупает взрослый товар → `expense` с `fine: 'underage_sale'`,
    `status = 'closed'`, `closedUntilDay = currentGameDay + 3`; в дни закрытия аренда,
    электричество и зарплаты не списываются; после срока магазин открывается сам.
26. Режим без 18+: взрослых товаров в каталоге нет, штрафы невозможны.
27. Найм продавца на ларьке невозможен; на магазине — списание 2 000 ₽, повторный наём — ошибка,
    увольнение бесплатно; при нехватке денег операция `rejected` с `insufficient_funds`.
28. Зарплаты по этапам (250/500/900 у продавца, 300/600/1000 у товароведа) списываются в конце дня
    и попадают в `DayReport.staffWages`.
29. Товаровед докупает товар с остатком ниже 2 дней спроса до 3 дней; без товароведа — ничего.
30. `closeDay({ fromHour: 12 })` после прогона часов 0–11 даёт те же деньги и остатки, что полное закрытие.

Для автоматизированной приёмки допускается тестовая команда/seed, ускоряющая выполнение условий. В UI она явно обозначена как тестовый режим и не включается незаметно.

---

## 14. Репозиторий и сдаваемые материалы

- исходный код приложения;
- `SPEC.md` — этот контракт;
- `README.md`: установка/запуск/сборка/тесты, механики, финансовые формулы, сигналы адаптации, начальные параметры, правила изменения, ограничения (включая ограничение целых рублей и инвентарной стоимости), где хранится состояние, как сбросить прогресс и как сбросить адаптацию;
- скриншоты основных экранов (desktop и mobile);
- `AI_WORKLOG.md`: модель, дата, задача/промпт, изменённые файлы, решение, результат проверки;
- тесты и команда запуска;
- список внешних ассетов и лицензий (если используются).

Рекомендуемые команды:

```bash
npm install
npm run dev
npm run build
npm run test
```

Фактические команды должны соответствовать `package.json`.

---

## 15. Правила совместной работы нескольких ИИ

1. Все ИИ получают один и тот же `SPEC.md` и одну версию исходного проекта.
2. Каждый ИИ кратко подтверждает понимание требований и отмечает неоднозначности.
3. Каждая модель получает отдельную ограниченную задачу или отдельную ветку Git. Одновременная перезапись одного набора файлов запрещена.
4. Для сравнения — один и тот же сценарий приёмки (раздел 13).
5. Сравниваются работающий код, тесты, визуальный результат, корректность сверки, качество архитектуры, отсутствие регрессий.
6. Шкала оценки:
   - корректность экономики и данных — 30%;
   - выполнение функциональных требований — 25%;
   - прохождение тестов и сценария приёмки — 20%;
   - качество архитектуры и поддерживаемость — 10%;
   - интерфейс и адаптивность — 10%;
   - документация и воспроизводимость — 5%.
7. Каждая модель может критиковать свой и чужой код. Решение — по проверяемым результатам, не по авторству.
8. Принятые изменения фиксируются в Git-коммитах и `AI_WORKLOG.md`.

---

## 16. Что не входит в первую версию (MVP)

- серверная часть, регистрация, облачная синхронизация;
- многопользовательская игра;
- реальные платежи и интеграция с настоящими поставщиками;
- налоги, кредиты, проценты, сложная бухгалтерия;
- полноценная 3D-графика и физическая симуляция;
- свободное перемещение персонажа;
- сложная логистика между городами;
- Vue Router (экраны как табы);
- Dexie и `fake-indexeddb` (нативный IndexedDB + тонкая обёртка);
- товарные переводы между точками (`stock_transfer_*`) — после приёмки; в MVP только денежные переводы;
- копейки и дробные деньги — валюта только целые рубли;
- исторические снапшоты для сверки закрытых периодов (reconcile работает для периода, заканчивающегося текущим днём);
- серверная аналитика поведения игроков и телеметрия.

**Что входит в MVP и не откладывается:** `player_deposit` (нужен для восстановления приостановленного магазина, особенно первого ларька), инвентарная стоимость, пропорциональный COGS, сверка-уравнение, запрет автоматизации для `closed`-магазинов.

Эти возможности могут быть добавлены после прохождения основной приёмки, но не должны мешать обязательным требованиям.

### 16.1. Что добавлено в v2.0

Список выше относился к v1.x. В v2.0 перечисленное ниже вошло в поставку, хотя в замороженной v1.x его не было:

- игровые часы 0–23 с почасовым профилем потока покупателей;
- автосимуляция дня по таймеру, с ручным «Закрыть день» как альтернативой;
- аренда и электричество отдельными статьями расходов;
- кражи как операция журнала и охрана, снижающая процент потерь;
- проверка возраста 18+ при первом запуске;
- финал по чистым активам без ограничения по дням;
- экраны главного меню, настроек, обучения и цели;
- SVG-графика товаров, покупателей и здания вместо эмодзи.

Полное описание — в разделе 18.

### 16.2. Что добавлено в v2.1

- покупатели шести типов и репутация магазина, управляющая размером потока;
- торговля только потоком покупателей — ручной продажи в интерфейсе нет;
- штраф и закрытие магазина за продажу алкоголя/табака ребёнку в режиме 18+;
- сотрудники (продавец, товаровед) с этапа «Магазин» и зарплата отдельной статьёй;
- кнопка «Меню» вместо паузы и автопауза при открытии меню;
- масштаб интерфейса 50–300 % и настройка дней закрытия;
- свои скроллбары, чекбоксы, слайдеры, списки и поля ввода «−/+».

Полное описание — в разделе 19.

---

## 17. Критерий готовности

- все обязательные сценарии раздела 13 выполняются;
- автоматические тесты проходят;
- после перезапуска данные сохраняются;
- сверка денег, остатков, инвентарной стоимости и личного баланса — нулевые расхождения;
- личные деньги игрока не смешиваются с деньгами магазинов и прибылью;
- автоматизация и адаптация имеют видимые журналы и настройки;
- интерфейс содержит игровую сцену и адаптирован для desktop/mobile;
- README, скриншоты и `AI_WORKLOG.md` в репозитории.

---

## 18. Системы, добавленные в v2.0

Разделы 1–17 описывают заморозку v1.6 и сохранены как есть: они фиксируют договорённости, на которых игра принималась. Ниже — системы, которых в v1.6 не было. Где v2.0 расходится с ранним разделом, побеждает v2.0; расхождения помечены в каждом подразделе.

### 18.1. Игровые часы и почасовой поток покупателей

В v1.6 день был неделимой единицей: нажали кнопку — случился следующий день. В v2.0 день разложен на 24 часа.

| Константа | Значение | Назначение |
|---|---|---|
| `HOURS_PER_DAY` | 24 | Часов в игровом дне |
| `HOUR_TRAFFIC` | 24 весовых коэффициента | Доля дневного потока приходящаяся на час |
| `HOUR_TRAFFIC_SUM` | предвычисленная сумма | Знаменатель для почасового деления |

Профиль `HOUR_TRAFFIC` задаёт ритм суток: ночь почти пуста (0.02–0.04 в 00–05), утренний подъём начинается в 06 (0.16) и растёт до обеда, пик приходится на вечерние часы 18–19 (0.96 и 1.00), к полуночи поток падает до 0.16.

**Как считается почасовое число покупателей.** Дневное число покупателей делится на `HOUR_TRAFFIC_SUM`, каждая часовая доля умножается на этот квант, а остаток от деления распределяется по часам по методу наибольших остатков (largest remainder). Метод выбран не случайно: наивное округление каждого часа независимо даёт расхождение — сумма почасовых значений перестаёт равняться дневному, и сверка журнала начинает врать.

**Детерминизм.** **Детерминизм.** Поток каждого часа выводится из `hourRng(daySeed, hour)` — от номера дня и номера часа, а не от общего счётчика вызовов. Это значит, что день можно пересчитать в любом порядке и получить тот же результат, а тесты не зависят от порядка выполнения.

**Поле `meta.currentHour`** хранит текущий час в диапазоне 0–23 и переживает перезагрузку.

### 18.2. Ход времени и автосимуляция

Часы идут сами. Интервал одного игрового часа настраивается игроком:

| Параметр | Значение |
|---|---|
| `MIN_HOUR_MS` | 10 000 мс (10 секунд за час) |
| `MAX_HOUR_MS` | 600 000 мс (10 минут за час) |
| Значение по умолчанию | 60 000 мс (1 минута за час, сутки ≈ 24 минуты реального времени) |

Значение за пределами диапазона зажимается, а не отбрасывается — иначе сохранённая настройка могла бы вывести таймер за разумные пределы.

**Пауза.** `settings.paused` останавливает тикание. Отдельного игрового эффекта пауза не имеет: это чисто темповый переключатель.

**Ручное закрытие дня сохранено осознанно.** По требованию заказчика переключение на следующий день можно оставить, чтобы игрок сам решил, что на сегодня всё. Кнопка «Закрыть день» вызывает ту же `closeDay`, что и автоматический переход: это не отдельная ветка логики, а второй вход в неё. Развести их — значит получить два пути, которые расходятся при изменениях.

**Запись настроек** живёт в `localStorage` под ключом `kiosk-to-chain.settings.v1` и **намеренно не лежит в сейве игры**. Настройки — свойство машины и игрока, а не мира: два сейва на одной машине должны наследовать общую скорость времени, а не тянуть её из прошлого забега.

### 18.3. Аренда и электричество

В v1.6 постоянные расходы были одной статьёй. В v2.0 они разделены, потому что ведут себя по-разному: аренда не зависит от того, торговал ли магазин, электричество — зависит.

| Этап | `dailyRent` | `electricityBase` | `electricityPerUnit` |
|---|---|---|---|
| `kiosk` | 10 ₽/день | 2 ₽ | 0.01 ₽ |
| `shop` | 50 ₽/день | 12 ₽ | 0.02 ₽ |
| `supermarket` | 200 ₽/день | 45 ₽ | 0.03 ₽ |
| `chain` | 400 ₽/день | 90 ₽ | 0.04 ₽ |

Электричество считается как `electricityBase + electricityPerUnit × units`, где `units` — объём проданного товара за день. Обе статьи — операции журнала с собственными типами, а не строки внутри другой операции: игрок должен видеть в таблице, сколько ушло за аренду и сколько за свет, и сверка обязана находить расхождения именно по ним.

### 18.4. Кражи и охрана

| Этап | `theftRate` | `securityCost` | `securityReduction` |
|---|---|---|---|
| `kiosk` | 0 | 0 | 0 |
| `shop` | 2 % | 300 ₽/день | 60 % |
| `supermarket` | 5 % | 800 ₽/день | 70 % |
| `chain` | 7 % | 1 500 ₽/день | 75 % |

Краж на ларьке не бывает — это требование заказчика и одновременно честная модель: у ларька нечего охранять.

Эффективная ставка считается как `theftRate × (1 − securityReduction)` при найтой охране и как `theftRate` без неё.

**Кража — это операция типа `theft`**, а не поле-счётчик в состоянии. Её `meta` несёт `lostValue`, `units`, `baseRate` и `preventedRate`. Решение принято по двум причинам: во-первых, журнал остаётся единственным источником правды и сверка видит потери; во-вторых, счётчик пришлось бы рассинхронизировать при загрузке сейва, а операция переживает перезагрузку сама.

**Важно для чтения кода:** `Operation.meta` — объединение (union) по всем типам операций, поэтому поля кражи сужаются проверкой `'lostValue' in meta`, а не по `op.type`. Тип `op.type` не переносится в `meta`, и проверка по нему не компилируется.

**Сводка потерь** собирается функцией `theftTotals(state, storeId?)` в `src/domain/selectors.ts`, которая читает журнал, а не кэшированный счётчик.

### 18.5. Проверка возраста 18+

При первом запуске игрок отвечает на вопрос о возрасте. Ответ записывается в `meta.adultContent` и действует на весь забег.

- **«Да, мне 18+»** — в каталоге доступны товары с флагом `adult: true`;
- **«Нет, без алкоголя»** — эти товары не появляются совсем.

Флаг `adult` стоит на 4 позициях: пиво и сигареты (с этапа `shop`), водка и вино (с этапа `supermarket`). Это единственный механизм ограничения ассортимента: скрытие выполняется на уровне каталога, а не блокировкой покупки, поэтому такой товар не попадёт ни в заказы, ни в правила автоматизации, ни в статистику спроса.

### 18.6. Финал по чистым активам

**Условие победы — два условия одновременно:**

1. достигнут этап `chain` (`FINAL_STAGE`);
2. чистые активы ≥ **1 000 000 ₽** (`GOAL_NET_WORTH`).

**Чистые активы** — сумма трёх источников:

```
netWorth = касса точек + инвентарная стоимость товара по себестоимости + личный кошелёк игрока
```

Ограничения по дням **нет**. Заказчик явно снял это требование: игра может идти хоть тысячу дней, а фиксируется день, на который цель была достигнута. После победы игра продолжается как песочница.

**Почему активы, а не выручка.** Выручка — метрика оборота: её можно раздуть оборачиваемостью и обнулением кассы. Активы не растут от того, что игрок переложил деньги из точки в кошелёк. Отдельный тест проверяет, что `applyWithdraw` не меняет `netWorth`: иначе цель можно было бы «пройти», выведя кассу на руки.

**Вердикт идемпотентен.** `judgeGoal(state)` — no-op, если `meta.goalResult` уже установлен. Это принципиально: `closeDay` может вызываться многократно, и повторный вердикт не должен перезаписывать зафиксированный результат.

**Порядок внутри `closeDay`:** сначала инкрементируется день, потом выносится вердикт. Поэтому забег, пройденный на 7-й день, записывает `judgedOnDay: 8`. Это согласованное поведение, а не ошибка, и зафиксировано тестом.

**`SeasonResult`** содержит `judgedOnDay`, `outcome` (`'win' | 'loss'`), `startNetWorth`, `endNetWorth`, `message`. Точка отсчёта `goalStartNetWorth` фиксируется один раз — при переходе на финальный этап.

### 18.7. Экраны и навигация

В v1.6 экраны были табами внутри одного интерфейса. В v2.0 добавлены:

| Экран | Назначение |
|---|---|
| `menu` | Главное меню: новая игра, продолжить, обучение, настройки |
| `tutorial` | Правила игры — подробно, но без занудства |
| `settings` | Скорость времени, пауза |
| `goal` | Прогресс к победе, условия, статистика забега, итог |
| `staff` | Сотрудники точки: продавец и товаровед, найм, увольнение, зарплаты (добавлено в v2.1) |

Пункт меню «Цель» подсвечивается золотым после победы (`is-goal-won`), чтобы результат забега оставался видимым.

**Оверлей победы** показывается один раз за забег. Условие: `goalResult !== null && judgedOnDay === gameDay`. Гейт по дню нужен потому, что `goalResult` лежит в сейве: без него оверлей повторялся бы при каждой загрузке сохранённой победной игры.

### 18.8. Графика

Все эмодзи из интерфейса удалены (в `src` их ноль — проверено сканером по диапазонам Unicode). Вместо них — SVG-строки в реестре `src/assets/art.ts`: `PRODUCT_ART` для товаров, `ICON_ART` для иконок интерфейса, `buildingSvg` и `personSvg` для сцены.

Реестр хранит **только тела фигур**; обёртку `<svg>` с `viewBox` навешивает функция `wrap()`. Так `viewBox` живёт в одном месте, а любой потребитель задаёт размер через CSS, не повторяя `width`/`height`.

Стиль — простой мультяшный с отдельными деталями: не «для трёхлеток» и не фотореализм. Изображения заменяемые: чтобы поменять товар, достаточно заменить его запись в реестре.

### 18.9. Ховеры и курсоры

Каждая форма курсора означает ровно одно и не переиспользуется:

| Курсор | Значение |
|---|---|
| `pointer` | нажатие что-то делает |
| `help` | есть объяснение, наведи чтобы прочитать |
| `text` | здесь можно печатать |
| `not-allowed` | действие заблокировано, причина в подсказке |
| `progress` | идёт расчёт, подождать |

Правила написаны по типам элементов через `:where(button, [role='button'], input, select, textarea)`, а не по классам: новый компонент наследует поведение, не забывая его подключить.

Показатели в топбаре помечены `has-hint`, а не `pointer`: они не кликабельны, и стрелка на них вводила бы в заблуждение.

### 18.10. Версия схемы данных

`SCHEMA_VERSION` поднят с 1 до **2**. Изменения в модели данных:

- `GameMeta` += `currentHour`, `adultContent`, `goalStartNetWorth`, `goalResult`;
- `Store` += `dailyRent`, `electricityBase`, `electricityPerUnit`, `hasSecurity`;
- `OperationType` += `'theft'`;
- `Product` — поле `icon` **удалено**: иконки берутся из реестра по `id`, а дублирование их в данных означало бы две точки правды.

**Сейвы v1 в v2 не мигрируются.** Игрок начинает новый забег. Это принято осознанно: миграция потребовала бы выводить четыре поля состояния, которых в старом сейве просто нет, а цена ошибки — молча испорченный журнал.
---

## 19. Системы, добавленные в v2.1

### 19.1. Покупатели разного типа и репутация магазина

Покупатель в плане дня — не абстрактное число, а конкретный человек типа
`CustomerKind = 'man' | 'woman' | 'child' | 'senior' | 'homeless' | 'drunk'`.
Доли типов заданы в `CUSTOMER_MIX` (женщины 26, мужчины 24, дети 15, старики 13,
бомжи 9, алкаши 13). Дети не ходят ночью: тип `child` исключается вне
`CHILD_HOURS = { from: 8, to: 21 }`. Тип влияет на внешний вид (силуэт в сцене) и на
возможность запросить взрослый товар, но не на корзину: спрос по-прежнему считается
через `DemandModel`.

**Ручная продажа убрана из интерфейса.** Кнопки «Продать» на экранах «Обзор» и
«Инвентарь» удалены: торговля идёт только потоком покупателей по часам. Доменная
функция `applySale` остаётся — она используется симуляцией и тестами.

**Репутация** `Store.reputation` — целое 0..100, старт `REPUTATION.start = 100`.
Каждый покупатель, ушедший без покупки (нужного товара нет на полке), снижает
репутацию на `lossPerTurnedAway = 1`. «Чистый» день без потерь восстанавливает
`gainPerCleanDay = 2`, а при нанятом продавце — ещё `gainPerSellerBonus = 1`.

Репутация управляет размером потока:

```
trafficFactorOf(store) = minTrafficFactor + (1 - minTrafficFactor) × reputation / 100
                       = 0.35 + 0.65 × reputation / 100
```

Множитель применяется к числу покупателей в `refreshCustomerBases`, `planDay` и
`forecastDay`. При нулевой репутации людей приходит на 65 % меньше, но поток не
исчезает совсем. Репутация меняется в `applyReputationDay` в конце дня и попадает
в `DayReport.reputation`.

### 19.2. Штраф за продажу несовершеннолетнему (режим 18+)

Действует только при `meta.adultContent === true` и только на товары с флагом
`adult` (пиво, сигареты, водка, вино).

- Ребёнок с вероятностью `CHILD_ADULT_ATTEMPT_CHANCE = 0.1` просит взрослый товар
  из ассортимента точки. Дальше всё решает тот, кто за прилавком: продавец смотрит
  документ с вероятностью `rating / 10` (`checkedChildAge`). Проверил — покупки не
  происходит; не проверил, а товар есть на полке — продажа случается и
  `applyUnderageFine` пишет операцию `expense` с `expenseCategory: 'fine'`,
  `meta: { amount, fine: 'underage_sale' }`.
- **Штраф** — `UNDERAGE_FINE = 25 000 ₽`, но не больше остатка в кассе точки
  (`min(касса, 25 000)`): штраф не уводит кассу в минус.
- **Закрытие.** Магазин получает `status = 'closed'` и
  `closedUntilDay = currentGameDay + underageCloseDays`. В дни штрафного закрытия
  `chargeDailyCosts` возвращает 0 до расчёта аренды: аренда, электричество и
  зарплаты не списываются. Когда `currentGameDay > closedUntilDay`, закрытие
  снимается автоматически.
- **Число дней закрытия** настраивается: `settings.underageCloseDays` в диапазоне
  1..14, по умолчанию `DEFAULT_UNDERAGE_CLOSE_DAYS = 3`. Настройка копируется в
  `GameMeta.underageCloseDays`, чтобы сейв нёс правила, с которыми он создан.
- **Продавец со 100% проверкой** (`rating = 10`) не пропускает ни одного ребёнка,
  поэтому штрафов не бывает вовсе. Продавец с рейтингом 1★ проверяет раз из десяти.

### 19.3. Сотрудники

На этапе `kiosk` всё делает сам хозяин — наём недоступен (`canHireStaff(state)`).
С этапа `shop` можно нанять до двух сотрудников на точку
(`Store.staff = { seller: StaffMember | null, buyer: StaffMember | null }`):

| Роль | Что делает | Найм | Зарплата shop / supermarket / chain |
|---|---|---|---|
| `seller` «Продавец» | Проверяет документы ребёнка (чем выше рейтинг, тем чаще); +1 к восстановлению репутации в чистый день | 2 000 ₽ | 250 / 500 / 900 ₽/день |
| `buyer` «Товаровед» | Вечером докупает товары с остатком ниже 2 дней спроса до 3 дней, держит резерв `dailyRent × 5` | 3 000 ₽ | 300 / 600 / 1 000 ₽/день |

#### Рейтинг 1–10 звёзд

```ts
type StaffTier = 'cheap' | 'normal' | 'top';

interface StaffMember {
  rating: number;      // 1..10
  tier: StaffTier;
  hiredOnDay: number;
}
```

Три тарифа найма (`STAFF_TIERS`), человек приходит с рейтингом из диапазона тарифа:

| Тариф | Зарплата | Рейтинг |
|---|---|---|
| «Эконом» | × 0.6 от ставки этапа | 1–4 ★ |
| «Обычный» | × 1.0 | 4–7 ★ |
| «Профи» | × 1.7 | 7–10 ★ |

Рейтинг выдаётся один раз при найме (`drawStaffRating`, детерминированный хэш от дня
и места) и больше не меняется. Что он решает:

- **Штрафы за продажу ребёнку** — вероятность проверки `rating / 10` (см. 19.2).
- **Воровство продавца** — `runStaffTheft` в конце дня: `(10 − rating) × 0.004` от
  запаса, 1–3 единицы одного-двух товаров. Операция `theft` с
  `meta.staff = 'seller'`, потери идут в `DayReport.theftValue`.
- **Переплата товароведа** — `(10 − rating) × 0.004` от суммы заказа; отдельная
  операция `expense` с `expenseCategory: 'overpay'` (`applyStaffOverpay`).
- **Репутация** — продавец на месте даёт `gainPerSellerBonus` независимо от рейтинга.

Так дешёвый сотрудник экономит на зарплате, но теряет на штрафах, воровстве и
переплатах: игрок выбирает, что для него дороже.

- Наём — `applySetStaff(state, storeId, role, tier)`, увольнение — `tier = null`:
  разовая операция `expense` с `expenseCategory: 'wages'` и `meta: { amount, staff: role }`.
  При нехватке денег операция отклоняется с `insufficient_funds`. Повторный наём,
  увольнение пустого места и наём на ларьке — ошибка. Увольнение бесплатно
  (`cashDelta = 0`).
- Зарплата не хранится в сейве: `staffWageOf` считает её как ставку этапа × коэффициент
  тарифа, поэтому переход на новый этап поднимает зарплату всем сразу.
- Зарплата — отдельная операция `expense` в конце дня (`applyStaffWage`), статья
  «Зарплаты» (`wages`), сумма копится в `DayReport.staffWages` и входит в `opex`.
- Закупка товароведа идёт через `applySupply(..., { source: 'automation', auto: true })`
  и видна в журнале автоматизации под правилом `staff-buyer` (`src/domain/staff.ts`).
- Старое сохранение с флагами `seller: true/false` загружается как сотрудник тарифа
  «Обычный» (`staffFromFlag` в `validate.ts`).

### 19.4. Меню вместо паузы

В верхней панели во время игры вместо кнопки «Пауза/Пуск» стоит кнопка «Меню».
`openMenu()` ставит часы на паузу, сбрасывает активный экран на `dashboard` и
переключает `appScreen` в `'menu'`. В боковой навигации есть кнопка «В главное
меню» с той же логикой.

Экраны меню (`tutorial`, `settings`) открываются через `openMenuScreen(screen)` —
они не меняют `appScreen` на `'game'`. Кнопка обучения «Понятно, играем →»
вызывает `enterGame()`: переключает `appScreen` в `'game'`, выставляет экран и
запускает часы (`syncClock`). Это исправляет баг, когда кнопка «В главное меню»
на экране «Как играть» ничего не делала.

### 19.5. Настройки интерфейса

- **Масштаб интерфейса** `settings.uiScale`, 50..300 %, по умолчанию 100 %.
  Применяется как CSS `zoom` на корневом элементе `.app` (`zoom: uiScale / 100`),
  поэтому масштабируются все px-размеры сразу: текст, кнопки, таблицы, сцена.
  В настройках — слайдер с шагом 10 и быстрые кнопки «Обычный размер» (100),
  «Крупнее» (150), «Очень крупно» (200).
- **Ширина интерфейса** `settings.gameWidth`, 640..1600 px по умолчанию 1000,
  `0` — «на весь экран». Ограничение живёт в инлайн-стиле `.app`
  (`max-width: gameWidth / (uiScale / 100)`), поэтому в реальных пикселях экрана
  колонка остаётся заявленной ширины при любом масштабе; `.app` центрируется.
  Слайдер с шагом 20 и быстрые кнопки «1000 px», «Широко» (1280), «На весь экран».
- **Дни закрытия за продажу ребёнку** `settings.underageCloseDays`, 1..14, по
  умолчанию 3. Слайдер с шагом 1; изменения синхронизируются с
  `meta.underageCloseDays` и сохраняются в сейв.
- **Проходимость людей** `settings.trafficScale`, `0.5..5` с шагом `0.1`, по
  умолчанию `FOOTFALL_PER_UNIT = 1.8`. Это множитель потока людей к числу корзин
  (см. 19.11): `0.5×` — тихая улица, `5×` — рынок в выходной. Значение
  синхронизируется с `GameMeta.footfallScale` и считается доменом через
  `footfallOf(state)`; при смене пересчитываются `dailyCustomerBase` и план дня.
  Слайдер с позиционными метками `0.5× / 1.8× / 5×` и быстрыми кнопками.
- Все настройки лежат в `localStorage` (`kiosk-to-chain.settings.v1`) и
  зажимаются в диапазон при загрузке (`clampUiScale`, `clampGameWidth`,
  `clampUnderageDays`, `clampTrafficScale`).

### 19.6. Стилизованные элементы управления

Системные элементы браузера заменены игровыми:

- **Скроллбары** — `scrollbar-color`/`scrollbar-width` для Firefox и
  `::-webkit-scrollbar` (11 px, дорожка, градиентный ползунок с рамкой и hover).
- **Стрелки «больше/меньше»** — спиннеры `input[type=number]` скрыты
  (`appearance: textfield`), вместо них компонент `NumberField.vue`: кнопки «−»/«+»
  с SVG-иконками, шаг `step`, зажим в `min..max`, пустое значение при `nullable`.
  Переведены поля экранов «Обзор», «Инвентарь», «Операции», «Финансы», «Автоматизация».
- **Списки `select`** — `appearance: none`, свой SVG-шеврон, тёмные опции.
- **Чекбоксы** — `appearance: none`, квадрат с галочкой-псевдоэлементом.
- **Ползунки `range`** — своя дорожка и круглый бегунок для WebKit и Firefox.
- **Отступы**: увеличены зазоры между панелями, кнопками, подсказками и списками
  (`.page`, `.panel`, `.grid`, `.row`, `.list`, `.topbar__actions`), добавлены
  правила для соседних `.panel__hint`/`.row`/`.check`, чтобы блоки не слипались.

### 19.7. Графика: покупатели и здания

- `personSvg(kind)` в `src/assets/art.ts` рисует шесть разных силуэтов
  (`man`, `woman`, `child`, `senior`, `homeless`, `drunk`); `CustomerPerson`
  в арте зеркалит доменный `CustomerKind`. В сцене `ShopScene.vue` покупатели
  берутся из `store.hourCrowd` и рисуются по типу.
- `buildingSvg(stage)` даёт разный фасад для ларька, магазина, супермаркета и
  торговой сети: ларёк — палатка с красным козырьком и окошком, магазин — две
  витрины и дверь с синей вывеской, супермаркет — широкое здание с двумя рядами
  больших окон и зелёной вывеской, торговая сеть — длинный фасад с рядом витрин.
- Иконки сотрудников (`seller`, `buyer`), штрафа (`fine`), `users`, `menu`,
  `plus`, `minus` добавлены в `ICON_ART`.

### 19.8. Модель данных (изменения v2.1)

`SCHEMA_VERSION` остаётся 2; старые сейвы дозаполняются в `normalizeLoadedState`
(`src/domain/validate.ts`) без миграции журнала:

- `Store` += `reputation`, `closedUntilDay?`, `staff: { seller: StaffMember | null, buyer: StaffMember | null }`;
- `GameMeta` += `underageCloseDays`;
- `ExpenseCategory` += `'wages'`, `'fine'`, `'overpay'`;
- `OperationMetaMap.expense` += `fine?: 'underage_sale'`, `staff?: StaffRole`;
- `OperationMetaMap.theft` += `staff?: StaffRole` — воровство персонала;
- `DayReport` += `staffWages`, `finePaid`, `reputation`, `closedByFine`;
- интерфейса `SimulationBatch` и поля `GameState.batches` больше нет: режим
  прокрутки нескольких дней удалён вместе с кнопкой на экране «Обзор».

### 19.9. Тесты v2.1

Добавлен `tests/unit/customers-staff.test.ts` (30 тестов): репутация и множитель
потока, план покупателей по типам и часы детей, штраф и закрытие на 3 дня без
аренды/электричества с последующим открытием, разница штрафов у продавца 1★ и 10★,
наём/увольнение/нехватка денег, попадание рейтинга в диапазон тарифа, зарплата
дешёвого и дорогого тарифа, зарплаты по этапам, воровство продавца и переплата
товароведа по рейтингу, `closeDay({ fromHour })` на свежем дне,
`normalizeLoadedState` для старых сейвов (в том числе флаг продавца → «Обычный»).

Итого: **105 тестов в 5 файлах**, `vue-tsc --noEmit` чистый, `npm run build` ок.

### 19.10. Правки перед публикацией v2.2

- Убран жаргон «втриши» из обучения, добавлены отступы между блоками полноширинных
  экранов (`.screen`, `.panel__text`, списки).
- Режим «Симуляция большого потока операций» удалён: панель на «Обзоре»,
  `simulationDays`/`simulate`/`batches` в сторе, `runSimulation`/`SimulationOptions`/
  `SimulationBatch`/`GameState.batches` в домене и связанные тесты.
- У сотрудников появились тарифы найма и рейтинг 1–10 звёзд (19.3), экран
  «Сотрудники» показывает звёзды, последствия рейтинга и диалог выбора тарифа.
- Ширина интерфейса ограничена и настраивается (19.5).
- Экран «Главное меню» больше не задаёт вопрос 18+ повторно, если сохранение уже
  есть: ответ берётся из `meta.adultContent`.

### 19.11. Правки v2.3

**Проходимость.** `FOOTFALL_PER_UNIT = 1.8` (`schema.ts`) — множитель потока людей к
числу корзин: `покупатели = round(спрос / AVG_BASKET_UNITS × FOOTFALL_PER_UNIT ×
trafficFactorOf(store))`. Применяется в `planDay`, `forecastDay` и
`refreshCustomerBases`. Масштабы спроса по этапам (`demandScale` 1 / 1.8 / 2.8 / 4)
не менялись.

**Исходы визитов.** `types.ts`: `CustomerOutcome = 'walked' | 'empty' | 'partial' |
'served'`, `CustomerVisit { kind, outcome }`. `runStoreHour` заполняет
`HourResult.visits`: нет корзины — `walked`; пришёл за товаром, но на полках ничего
нет (или продажа не прошла) — `empty`; купил меньше, чем просил — `partial`; купил
всё — `served`. `closeDay` возвращает `visits: HourVisits[]` (`{ storeId, hour,
visits }`). Стор хранит `lastVisits` и отдаёт `hourVisits` только для текущего
магазина; `ShopScene` рисует по ним толпу (до 12 фигур), иначе — прежний `hourCrowd`.

**Значки над покупателями.** `art.ts`: `faceSvg(mood)` (🙂 купил всё, прямой рот —
купил не всё, ☹ товара не было) и `coinSvg()` (₽ у купивших). `walked` — без значка.
Под сценой легенда значений.

**Подсказки.** `ui/HintBubble.vue` — «?» с `title` и `aria-label`; в `MetricCard`
проп `hint` дублируется в `title` карточки. Подсказки проставлены на экранах
обзора, финансов, склада (в том числе в заголовках колонок таблицы), сверки,
адаптации, развития, операций, автоматизации, цели и сотрудников.

**Обучение.** Добавлены панели «Деньги: касса, кошелёк и прибыль», «Склад и
инвентарь», «Адаптация спроса», «Развитие, сверка и журнал», абзац про значки
покупателей.

**Настройки.** Подписи шкал слайдеров расставляются по значению (`tickPercent`), а не
равномерно: метка «100%» стоит на 25% шкалы 50–300%, как и сам бегунок.

**Сообщения домена.** Ошибки, достижимые из интерфейса, на русском: «В закупке нет
ни одной позиции» (`applySupply`), «В продаже нет ни одной позиции» (`applySale`),
«Распродавать нечего: на полках нет товара» (`applyLiquidation`). Кнопка «Докупить
дефицит» на «Обзоре» не вызывает закупку с пустым списком — показывает тост.

Итого: **107 тестов в 5 файлах**, `vue-tsc --noEmit` чистый.

### 19.12. Правки v2.4

**Смайлики покупателей.** `faceSvg(mood)` в `art.ts` перерисован под размер 18 px:
крупные глаза с бликом, брови, передающие настроение (приподняты у довольного,
прямые у нейтрального, домиком у грустного), широкая улыбка/прямой рот/дуга вниз,
слеза у `empty`. `coinSvg()` — монетка с ₽ и светлым ободком. В `ShopScene` пузырёк
над головой получил тёмную плашку со скруглением и хвостиком вниз, значки
увеличены до 18 px, легенда — до 16 px.

**Настройка проходимости.** `FOOTFALL_MIN = 0.5`, `FOOTFALL_MAX = 5` в `schema.ts`;
`GameMeta.footfallScale` (по умолчанию `FOOTFALL_PER_UNIT`) — значение живёт в сейве,
как `underageCloseDays`. Домен читает его через `footfallOf(state)` в `planDay`,
`forecastDay` и `refreshCustomerBases`. В `settings.ts` — `trafficScale` с
`clampTrafficScale` (шаг 0.1), `setTrafficScale`, сброс в дефолт. Стор `game.ts`
копирует настройку в `meta.footfallScale`, пересчитывает `dailyCustomerBase` и
сбрасывает кэш планов; `normalizeLoadedState` подставляет дефолт старым сейвам.
В настройках — панель «Проходимость людей» со слайдером и кнопками `0.5× / 1.8× / 5×`.

Итого: **108 тестов в 5 файлах**, `vue-tsc --noEmit` чистый.
