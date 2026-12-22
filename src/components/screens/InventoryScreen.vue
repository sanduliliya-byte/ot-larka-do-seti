<script setup lang="ts">
import { computed, ref } from 'vue';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import HintBubble from '../ui/HintBubble.vue';
import ProductIcon from '../ui/ProductIcon.vue';
import NumberField from '../ui/NumberField.vue';
import { money, num, percent } from '../../utils/format';
import { inventoryValue } from '../../domain/selectors.js';
import { STAGE_CONFIG } from '../../domain/schema.js';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const search = ref('');
const stockFilter = ref<'all' | 'low' | 'empty' | 'unlocked'>('all');
const sortKey = ref<'name' | 'stock' | 'value' | 'margin'>('name');

const rows = computed(() => {
  if (!currentStore.value) return [];
  let list = store.assortment(currentStore.value.id);

  const query = search.value.trim().toLowerCase();
  if (query) {
    list = list.filter(
      (r) =>
        r.product.name.toLowerCase().includes(query) ||
        r.product.category.toLowerCase().includes(query),
    );
  }

  if (stockFilter.value === 'low') list = list.filter((r) => r.low && r.sp.stockQty > 0);
  if (stockFilter.value === 'empty') list = list.filter((r) => r.sp.stockQty === 0);
  if (stockFilter.value === 'unlocked') list = list.filter((r) => !r.low);

  const sorted = [...list];
  sorted.sort((a, b) => {
    switch (sortKey.value) {
      case 'stock': return b.sp.stockQty - a.sp.stockQty;
      case 'value': return b.sp.inventoryValue - a.sp.inventoryValue;
      case 'margin': return b.marginPercent - a.marginPercent;
      default: return a.product.name.localeCompare(b.product.name, 'ru');
    }
  });
  return sorted;
});

const totals = computed(() => {
  const list = rows.value;
  return {
    positions: list.length,
    units: list.reduce((acc, r) => acc + r.sp.stockQty, 0),
    value: list.reduce((acc, r) => acc + r.sp.inventoryValue, 0),
    retail: list.reduce((acc, r) => acc + r.sp.stockQty * r.sp.salePrice, 0),
    cost: list.reduce((acc, r) => acc + r.sp.stockQty * r.sp.supplierUnitCost, 0),
    lowCount: list.filter((r) => r.low).length,
    emptyCount: list.filter((r) => r.sp.stockQty === 0).length,
  };
});

const potentialProfit = computed(() => totals.value.retail - totals.value.cost);

// Per-row quick order form: productId -> quantity
const orderQty = ref<Record<string, number>>({});
const defaultQty = ref(10);

function applyDefaultQty(value: number | null): void {
  const next = Math.max(1, Math.round(value ?? 1));
  defaultQty.value = next;
  for (const row of rows.value) orderQty.value[row.sp.productId] = next;
}

function qtyFor(productId: string): number {
  return orderQty.value[productId] ?? defaultQty.value;
}

function setQty(productId: string, value: number | null): void {
  orderQty.value[productId] = Math.max(1, Math.round(value ?? 1));
}

async function buy(row: { sp: { productId: string } }): Promise<void> {
  if (!currentStore.value) return;
  await store.supply(currentStore.value.id, row.sp.productId, qtyFor(row.sp.productId));
}

async function dumpAll(row: { sp: { productId: string; stockQty: number } }): Promise<void> {
  if (!currentStore.value || row.sp.stockQty === 0) return;
  await store.liquidate(currentStore.value.id, row.sp.productId, row.sp.stockQty);
}

async function buyEverything(): Promise<void> {
  if (!currentStore.value) return;
  const lines = rows.value
    .filter((r) => r.sp.stockQty === 0 || r.low)
    .map((r) => ({ productId: r.sp.productId, quantity: Math.max(10, qtyFor(r.sp.productId)) }));
  if (lines.length === 0) {
    store.pushToast('Видимых строк для закупки нет', 'info');
    return;
  }
  await store.supplyMany(currentStore.value.id, lines);
}

const lockedRows = computed(() =>
  store.lockedCatalogue.map((p) => ({
    product: p,
    stageLabel: STAGE_CONFIG[p.availableFromStage].label,
  })),
);

const storeValue = computed(() =>
  currentStore.value ? inventoryValue(store.state, currentStore.value.id) : 0,
);
</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Инвентарь · {{ currentStore.name }}</h1>
        <p class="page__subtitle">
          Остатки, цены и закупка. Стоимость считается по методу средней себестоимости:
          при продаже списывается пропорция остатка, поэтому итог не «уплывает».
        </p>
      </div>
      <button class="btn btn--primary" @click="buyEverything()">Докупить всё дефицитное</button>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Позиций в фильтре"
        :value="num(totals.positions)"
        :note="`из ${store.assortment(currentStore.id).length}`"
        icon="doc"
        hint="Сколько товарных позиций подходит под выбранные поиск и фильтр. Всего позиций в ассортименте точки — справа."
      />
      <MetricCard
        label="Единиц на полках"
        :value="num(totals.units)"
        :note="`пусто: ${totals.emptyCount}`"
        icon="chart"
        hint="Сколько штук товара сейчас лежит на полках. Пустые позиции — те, что уже полностью раскупили: каждая такая полка теряет покупателей."
      />
      <MetricCard
        label="Стоимость остатков"
        :value="money(totals.value)"
        note="по себестоимости"
        icon="doc"
        hint="Сколько стоили бы все остатки, если закупить их заново. Эти деньги уже вложены в товар и входят в чистые активы — но не лежат в кассе."
      />
      <MetricCard
        label="Потенциальная прибыль"
        :value="money(potentialProfit)"
        :note="`розница ${money(totals.retail)} − закуп ${money(totals.cost)}`"
        tone="good"
        icon="box"
        hint="Сколько заработаете, если распродадите всё, что сейчас на полках, по текущим ценам: выручка по рознице минус закупочная стоимость остатка."
      />
    </div>

    <section class="panel">
      <div class="panel__head">
        <div class="field">
          <label class="field__label">Поиск</label>
          <input v-model="search" class="input" placeholder="Название или категория…" />
        </div>
        <div class="field">
          <label class="field__label">Остаток</label>
          <select v-model="stockFilter" class="select">
            <option value="all">Все позиции</option>
            <option value="low">На исходе</option>
            <option value="empty">Пустые полки</option>
            <option value="unlocked">В норме</option>
          </select>
        </div>
        <div class="field">
          <label class="field__label">Сортировка</label>
          <select v-model="sortKey" class="select">
            <option value="name">По названию</option>
            <option value="stock">По остатку</option>
            <option value="value">По стоимости</option>
            <option value="margin">По марже</option>
          </select>
        </div>
        <div class="field">
          <label class="field__label">Кол-во по умолчанию</label>
          <NumberField
            :model-value="defaultQty"
            :min="1"
            style="width: 120px"
            title="Применяется ко всем видимым строкам"
            @update:model-value="applyDefaultQty"
          />
        </div>
        <span class="panel__spacer"></span>
        <span class="panel__hint">
          Стоимость всех остатков точки: <strong>{{ money(storeValue) }}</strong>
        </span>
      </div>

      <div class="table-wrap">
        <table v-if="rows.length > 0">
          <thead>
            <tr>
              <th>Товар</th>
              <th class="num">
                Остаток
                <HintBubble text="Сколько штук этого товара сейчас на полке. Ноль — полка пуста, и покупатели уходят ни с чем." label="Остаток" />
              </th>
              <th class="num">
                Ожид./день
                <HintBubble text="Ожидаемый спрос: сколько таких товаров в среднем покупают за день. Игра учится на ваших продажах, поэтому число меняется." label="Ожидаемый спрос" />
              </th>
              <th class="num">
                Хватит на
                <HintBubble text="На сколько дней хватит текущего остатка при сегодняшнем спросе. Меньше двух — пора закупаться." label="Дней запаса" />
              </th>
              <th class="num">
                Закуп
                <HintBubble text="Цена одной единицы у поставщика. Сколько спишется с кассы при закупке." label="Закупочная цена" />
              </th>
              <th class="num">
                Продажа
                <HintBubble text="Цена одной единицы для покупателя. Именно она идёт в выручку." label="Цена продажи" />
              </th>
              <th class="num">
                Маржа
                <HintBubble text="Разница между ценой продажи и закупом с одной штуки товара. Чем выше маржа, тем быстрее отбиваются аренда и электричество." label="Маржа" />
              </th>
              <th class="num">
                Стоимость
                <HintBubble text="Сколько вложено в этот остаток по себестоимости (закуп × остаток). Входит в чистые активы точки." label="Стоимость остатка" />
              </th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.sp.id">
              <td>
                <div class="cell-name">
                  <ProductIcon :product-id="row.product.id" :size="20" :muted="row.sp.stockQty === 0" />
                  <div>
                    <div class="strong">{{ row.product.name }}</div>
                    <div class="faint" style="font-size: 11.5px">{{ row.product.category }}</div>
                  </div>
                  <span v-if="row.sp.stockQty === 0" class="pill pill--bad">пусто</span>
                  <span v-else-if="row.low" class="pill pill--warn">мало</span>
                </div>
              </td>
              <td class="num" :class="{ 'bad': row.sp.stockQty === 0, 'warn': row.low && row.sp.stockQty > 0 }">
                {{ num(row.sp.stockQty) }} шт
              </td>
              <td class="num dim">{{ num(row.expected) }}</td>
              <td class="num dim">
                {{ row.daysOfCover === null ? '—' : `${row.daysOfCover} дн.` }}
              </td>
              <td class="num">{{ money(row.sp.supplierUnitCost) }}</td>
              <td class="num">{{ money(row.sp.salePrice) }}</td>
              <td class="num" :class="row.marginPercent >= 40 ? 'good' : row.marginPercent >= 20 ? '' : 'warn'">
                {{ money(row.margin) }} ({{ percent(row.marginPercent) }})
              </td>
              <td class="num">{{ money(row.sp.inventoryValue) }}</td>
              <td>
                <div class="row" style="gap: 4px">
                  <NumberField
                    :model-value="qtyFor(row.sp.productId)"
                    :min="1"
                    small
                    style="width: 92px"
                    @update:model-value="(v) => setQty(row.sp.productId, v)"
                  />
                  <button class="btn btn--sm btn--primary" @click="buy(row)">Купить</button>
                  <button
                    class="btn btn--sm btn--danger"
                    :disabled="row.sp.stockQty === 0"
                    title="Распродажа поставщику по 50% себестоимости"
                    @click="dumpAll(row)"
                  >Слив</button>
                </div>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td class="strong">Итого</td>
              <td class="num strong">{{ num(totals.units) }} шт</td>
              <td class="num dim">{{ num(rows.reduce((a, r) => a + r.expected, 0)) }}</td>
              <td></td>
              <td></td>
              <td></td>
              <td></td>
              <td class="num strong">{{ money(totals.value) }}</td>
              <td></td>
            </tr>
          </tfoot>
        </table>
        <div v-else class="table-empty">Ничего не найдено. Измените фильтр или поиск.</div>
      </div>
    </section>

    <section class="panel" v-if="lockedRows.length > 0">
      <div class="panel__head">
        <span class="panel__title">Ещё не открыто</span>
        <span class="panel__hint">Эти товары появятся при повышении этапа</span>
      </div>
      <div class="locked">
        <div v-for="row in lockedRows" :key="row.product.id" class="locked__item">
          <ProductIcon :product-id="row.product.id" :size="20" muted />
          <div>
            <div class="strong" style="font-size: 12.5px">{{ row.product.name }}</div>
            <div class="faint" style="font-size: 11px">
              с этапа «{{ row.stageLabel }}» · спрос {{ row.product.baseDailyDemand }} шт/день
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>

  <div v-else class="page"><div class="panel"><h2>Нет точки</h2></div></div>
</template>

<style scoped>
.cell-name { display: flex; align-items: center; gap: 8px; }
.cell-name__icon { font-size: 18px; }

tfoot .totals-row td {
  background: var(--panel-2);
  border-top: 2px solid var(--line);
  font-weight: 600;
}

.locked {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px;
}

.locked__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 1px dashed var(--line);
  border-radius: var(--radius-sm);
  background: var(--bg-soft);
  opacity: 0.75;
}

.locked__icon { font-size: 18px; filter: grayscale(0.7); }
</style>