<script setup lang="ts">
import { computed, ref } from 'vue';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import NumberField from '../ui/NumberField.vue';
import { money, num, OPERATION_LABELS } from '../../utils/format';

const store = useGameStore();

const scope = ref<'day' | 'all'>('all');
const periodFrom = ref<number | null>(null);
const periodTo = ref<number | null>(null);

const summary = computed(() => {
  if (scope.value === 'day') return store.financeToday;
  if (periodFrom.value !== null || periodTo.value !== null) {
    const from = periodFrom.value ?? 1;
    const to = periodTo.value ?? store.gameDay;
    return store.financeRange(from, to);
  }
  return store.financeAll;
});

const series = computed(() => store.series);
const peak = computed(() => Math.max(1, ...series.value.map((d) => d.revenue)));

const categoryMax = computed(() =>
  Math.max(1, ...(summary.value?.byCategory ?? []).map((c) => c.amount)),
);

const margin = computed(() => {
  const s = summary.value;
  if (!s || s.revenue === 0) return 0;
  return Math.round((s.grossProfit / s.revenue) * 1000) / 10;
});

const byStore = computed(() => summary.value?.byStore ?? []);
</script>

<template>
  <div class="page">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Финансы</h1>
        <p class="page__subtitle">
          Прибыль ≠ изменение кассы: закупка бьёт по кассе сразу, а в прибыль попадает
          через себестоимость проданного. Снятие и вклад денег не влияют на прибыль.
        </p>
      </div>
      <div class="row">
        <button class="btn btn--sm" :class="{ 'btn--primary': scope === 'day' }" @click="scope = 'day'">
          Текущий день
        </button>
        <button class="btn btn--sm" :class="{ 'btn--primary': scope === 'all' }" @click="scope = 'all'">
          Всё время
        </button>
      </div>
    </div>

    <section class="panel" v-if="scope === 'all'">
      <div class="panel__head">
        <span class="panel__title">Период</span>
        <span class="panel__hint">Пусто — с первого дня до текущего</span>
      </div>
      <div class="row">
        <div class="field">
          <label class="field__label">С дня</label>
          <NumberField v-model="periodFrom" :min="1" nullable style="width: 116px" />
        </div>
        <div class="field">
          <label class="field__label">По день</label>
          <NumberField v-model="periodTo" :min="1" nullable style="width: 116px" />
        </div>
      </div>
    </section>

    <div class="grid grid--4" v-if="summary">
      <MetricCard
        label="Выручка"
        :value="money(summary.revenue)"
        :note="`продаж: ${num(summary.salesCount)} · маржа ${margin}%`"
        tone="good"
        icon="coin"
        hint="Все деньги, которые покупатели заплатили за товар за период. Ещё не прибыль: из неё надо вычесть себестоимость проданного и расходы на содержание."
      />
      <MetricCard
        label="Валовая прибыль"
        :value="money(summary.grossProfit)"
        :note="`выручка − себестоимость ${money(summary.cogs)}`"
        :tone="summary.grossProfit >= 0 ? '' : 'bad'"
        icon="chart"
        hint="Выручка минус закупочная стоимость проданного товара (себестоимость). Показывает, сколько приносит сама торговля до аренды, электричества и зарплат."
      />
      <MetricCard
        label="Операционные расходы"
        :value="money(summary.operatingExpenses + summary.expansionExpenses)"
        :note="summary.expansionExpenses > 0 ? `включая расширение ${money(summary.expansionExpenses)}` : 'аренда, зарплата, прочее'"
        tone="warn"
        icon="doc"
        hint="Всё, что точка тратит каждый день: аренда, электричество, зарплаты, охрана, штрафы и переплаты. Отдельно показаны разовые траты на расширение."
      />
      <MetricCard
        label="Чистая прибыль"
        :value="money(summary.netProfit)"
        :note="`денежный поток ${money(summary.cashFlow)}`"
        :tone="summary.netProfit >= 0 ? 'good' : 'bad'"
        icon="trophy"
        hint="Валовая прибыль минус все расходы периода. В отличие от денежного потока не учитывает закупку товара на склад: закупка — это обмен денег на товар, а не потеря."
      />
    </div>

    <div class="grid grid--2" v-if="summary">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Выручка и прибыль по дням</span>
        </div>
        <div class="chart" v-if="series.length > 0">
          <div
            v-for="day in series"
            :key="day.gameDay"
            class="chart__col has-hint"
            :title="`День ${day.gameDay}: выручка ${money(day.revenue)}, расходы ${money(day.expenses)}`"
          >
            <div class="chart__bar" :style="{ height: Math.max(2, (day.revenue / peak) * 100) + '%' }"></div>
            <span class="chart__label">{{ day.gameDay }}</span>
          </div>
        </div>
        <div v-else class="table-empty">Нет закрытых дней</div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Расходы по категориям</span>
        </div>
        <div class="stack" v-if="summary.byCategory.length > 0">
          <div v-for="cat in summary.byCategory" :key="cat.category" class="cat-row">
            <span class="cat-row__label">{{ cat.label }}</span>
            <div class="bar" style="flex: 1">
              <div class="bar__fill is-warn" :style="{ width: (cat.amount / categoryMax) * 100 + '%' }"></div>
            </div>
            <span class="cat-row__value">{{ money(cat.amount) }}</span>
          </div>
        </div>
        <div v-else class="table-empty">Расходов в периоде не было</div>
      </section>
    </div>

    <section class="panel" v-if="byStore.length > 0">
      <div class="panel__head">
        <span class="panel__title">По точкам</span>
        <span class="panel__hint">Проверка итогов: сумма строк = итог периода</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Точка</th>
              <th class="num">Выручка</th>
              <th class="num">Себестоимость</th>
              <th class="num">Валовая прибыль</th>
              <th class="num">Расходы</th>
              <th class="num">Чистая прибыль</th>
              <th class="num">Денежный поток</th>
              <th class="num">Продаж</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in byStore" :key="s.storeId">
              <td class="strong">{{ s.storeName }}</td>
              <td class="num">{{ money(s.revenue) }}</td>
              <td class="num dim">{{ money(s.cogs) }}</td>
              <td class="num" :class="s.grossProfit >= 0 ? 'good' : 'bad'">{{ money(s.grossProfit) }}</td>
              <td class="num warn">{{ money(s.operatingExpenses + s.expansionExpenses) }}</td>
              <td class="num strong" :class="s.netProfit >= 0 ? 'good' : 'bad'">{{ money(s.netProfit) }}</td>
              <td class="num dim">{{ money(s.cashFlow) }}</td>
              <td class="num dim">{{ num(s.salesCount) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td class="strong">Итого</td>
              <td class="num strong">{{ money(summary?.revenue ?? 0) }}</td>
              <td class="num strong">{{ money(summary?.cogs ?? 0) }}</td>
              <td class="num strong" :class="(summary?.grossProfit ?? 0) >= 0 ? 'good' : 'bad'">
                {{ money(summary?.grossProfit ?? 0) }}
              </td>
              <td class="num strong warn">
                {{ money((summary?.operatingExpenses ?? 0) + (summary?.expansionExpenses ?? 0)) }}
              </td>
              <td class="num strong" :class="(summary?.netProfit ?? 0) >= 0 ? 'good' : 'bad'">
                {{ money(summary?.netProfit ?? 0) }}
              </td>
              <td class="num strong">{{ money(summary?.cashFlow ?? 0) }}</td>
              <td class="num strong">{{ num(summary?.salesCount ?? 0) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>

    <div class="grid grid--2" v-if="summary">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Выручка: разбивка</span>
        </div>
        <div class="stack">
          <div class="list__item">
            <span class="pill pill--good">основная</span>
            <span>Продажи покупателям: <strong>{{ money(summary.coreRevenue) }}</strong></span>
          </div>
          <div class="list__item">
            <span class="pill pill--warn">слив</span>
            <span>
              Распродажа остатков поставщику:
              <strong>{{ money(summary.liquidationRevenue) }}</strong>
              <span class="faint">(исключена из порогов развития)</span>
            </span>
          </div>
          <div class="hr"></div>
          <div class="list__item">
            <span class="pill">итого</span>
            <span>Всего выручки: <strong>{{ money(summary.revenue) }}</strong></span>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Операции по типам</span>
        </div>
        <div class="table-wrap" v-if="summary.byType.length > 0">
          <table>
            <thead>
              <tr>
                <th>Тип</th>
                <th class="num">Кол-во</th>
                <th class="num">Сумма</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in summary.byType" :key="t.type">
                <td>{{ OPERATION_LABELS[t.type] ?? t.type }}</td>
                <td class="num dim">{{ num(t.count) }}</td>
                <td class="num">{{ money(t.amount) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="table-empty">Операций в периоде нет</div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.chart {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 150px;
  overflow-x: auto;
}

.chart__col {
  flex: 1;
  min-width: 14px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 3px;
  height: 100%;
  border-radius: 4px;
  transition: background 0.12s ease;
}

/* The column is the hover target rather than the bar, so a short day is still
   easy to hit: the whole strip lights up. */
.chart__col:hover { background: rgba(77, 163, 255, 0.1); }
.chart__col:hover .chart__bar { filter: brightness(1.15); }

.chart__bar {
  width: 100%;
  background: linear-gradient(180deg, var(--good), #237a46);
  border-radius: 2px 2px 0 0;
  transition: height 0.3s ease;
}

.chart__label { font-size: 10px; color: var(--text-faint); }

.cat-row { display: flex; align-items: center; gap: 10px; font-size: 12.5px; }
.cat-row__label { width: 150px; color: var(--text-dim); flex-shrink: 0; }
.cat-row__value { width: 100px; text-align: right; font-variant-numeric: tabular-nums; }

tfoot .totals-row td {
  background: var(--panel-2);
  border-top: 2px solid var(--line);
}
</style>