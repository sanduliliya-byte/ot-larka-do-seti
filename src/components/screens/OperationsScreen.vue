<script setup lang="ts">
import { computed, ref } from 'vue';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import NumberField from '../ui/NumberField.vue';
import { money, num, OPERATION_LABELS, SOURCE_LABELS } from '../../utils/format';
import { isLiquidation } from '../../domain/selectors.js';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);

const search = ref('');
const typeFilter = ref('all');
const statusFilter = ref<'all' | 'posted' | 'rejected'>('all');
const sourceFilter = ref('all');
const dayFrom = ref<number | null>(null);
const dayTo = ref<number | null>(null);
const onlySelectedStore = ref(true);
const limit = ref(150);

const allOps = computed(() =>
  store.storeAllOperations(onlySelectedStore.value ? currentStore.value?.id : undefined),
);

const filtered = computed(() => {
  let list = allOps.value;

  if (typeFilter.value !== 'all') list = list.filter((op) => op.type === typeFilter.value);
  if (statusFilter.value !== 'all') list = list.filter((op) => op.status === statusFilter.value);
  if (sourceFilter.value !== 'all') list = list.filter((op) => op.source === sourceFilter.value);

  if (dayFrom.value !== null) {
    const from = dayFrom.value;
    list = list.filter((op) => op.gameDay >= from);
  }
  if (dayTo.value !== null) {
    const to = dayTo.value;
    list = list.filter((op) => op.gameDay <= to);
  }

  const query = search.value.trim().toLowerCase();
  if (query) {
    list = list.filter((op) => {
      if (op.note?.toLowerCase().includes(query)) return true;
      if (String(op.id).toLowerCase().includes(query)) return true;
      return op.items.some(
        (item) =>
          item.productNameSnapshot.toLowerCase().includes(query) ||
          String(item.productId).toLowerCase().includes(query),
      );
    });
  }

  return list;
});

const visible = computed(() => filtered.value.slice(0, limit.value));

/** Totals over the FILTERED set, so the player can check the numbers on screen. */
const totals = computed(() => {
  const list = filtered.value;
  const posted = list.filter((op) => op.status === 'posted');
  return {
    count: list.length,
    posted: posted.length,
    rejected: list.length - posted.length,
    revenue: posted.reduce((acc, op) => acc + op.revenue, 0),
    cogs: posted.reduce((acc, op) => acc + op.cogs, 0),
    expenses: posted
      .filter((op) => op.type === 'expense' || op.type === 'stage_upgrade' || op.type === 'opening')
      .reduce((acc, op) => acc + op.amount, 0),
    cashDelta: posted.reduce((acc, op) => acc + op.cashDelta, 0),
    units: posted.reduce((acc, op) => acc + op.items.reduce((a, i) => a + i.quantity, 0), 0),
  };
});

const typeOptions = computed(() => {
  const used = new Set(allOps.value.map((op) => op.type));
  return [...used].map((type) => ({ value: type, label: OPERATION_LABELS[type] ?? type }));
});

function opTitle(op: (typeof filtered.value)[number]): string {
  const label = OPERATION_LABELS[op.type] ?? op.type;
  if (op.type === 'sale' && isLiquidation(op)) return `${label} (слив остатков)`;
  return label;
}

function opTone(op: (typeof filtered.value)[number]): string {
  if (op.status === 'rejected') return 'bad';
  if (op.cashDelta > 0) return 'good';
  if (op.cashDelta < 0) return 'warn';
  return 'dim';
}

function itemsSummary(op: (typeof filtered.value)[number]): string {
  if (op.items.length === 0) return op.note ?? '—';
  return op.items
    .map((item) => `${item.productNameSnapshot} × ${item.quantity}`)
    .join(', ');
}

function resetFilters(): void {
  search.value = '';
  typeFilter.value = 'all';
  statusFilter.value = 'all';
  sourceFilter.value = 'all';
  dayFrom.value = null;
  dayTo.value = null;
}

const hasFilters = computed(
  () =>
    search.value !== '' ||
    typeFilter.value !== 'all' ||
    statusFilter.value !== 'all' ||
    sourceFilter.value !== 'all' ||
    dayFrom.value !== null ||
    dayTo.value !== null,
);

const rejectedOps = computed(() => filtered.value.filter((op) => op.status === 'rejected'));
</script>

<template>
  <div class="page">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Журнал операций</h1>
        <p class="page__subtitle">
          Журнал только дополняется: проведённые записи не меняются задним числом.
          Исправление — отдельная корректирующая операция.
        </p>
      </div>
      <label class="checkbox">
        <input v-model="onlySelectedStore" type="checkbox" />
        Только выбранная точка
      </label>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Операций в выборке"
        :value="num(totals.count)"
        :note="`проведено ${totals.posted}, отклонено ${totals.rejected}`"
        icon="doc"
        hint="Сколько записей попало под фильтры. Проведённые — это реально случившиеся события, отклонённые — попытки, которым что-то помешало (например, не хватило денег)."
      />
      <MetricCard
        label="Выручка по выборке"
        :value="money(totals.revenue)"
        :note="`себестоимость ${money(totals.cogs)}`"
        tone="good"
        icon="coin"
        hint="Сумма всех продаж в выборке. Себестоимость — сколько товар стоил компании при закупке."
      />
      <MetricCard
        label="Расходы по выборке"
        :value="money(totals.expenses)"
        tone="warn"
        icon="chart"
        hint="Все траты выборки: закупка товара, аренда, электричество, зарплаты, охрана, штрафы и переплаты."
      />
      <MetricCard
        label="Изменение кассы"
        :value="`${totals.cashDelta >= 0 ? '+' : '−'}${money(Math.abs(totals.cashDelta))}`"
        :tone="totals.cashDelta >= 0 ? 'good' : 'bad'"
        icon="coin"
        hint="Насколько изменились деньги в кассе из-за выбранных операций: поступления минус списания. Закупка товара уменьшает кассу, но не является убытком — это обмен денег на товар."
      />
    </div>

    <section class="panel">
      <div class="panel__head">
        <div class="field">
          <label class="field__label">Поиск</label>
          <input v-model="search" class="input" placeholder="Товар, примечание, id…" />
        </div>
        <div class="field">
          <label class="field__label">Тип</label>
          <select v-model="typeFilter" class="select">
            <option value="all">Все типы</option>
            <option v-for="opt in typeOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>
        <div class="field">
          <label class="field__label">Статус</label>
          <select v-model="statusFilter" class="select">
            <option value="all">Любой</option>
            <option value="posted">Проведено</option>
            <option value="rejected">Отклонено</option>
          </select>
        </div>
        <div class="field">
          <label class="field__label">Источник</label>
          <select v-model="sourceFilter" class="select">
            <option value="all">Любой</option>
            <option value="player">Игрок</option>
            <option value="automation">Авто</option>
            <option value="simulation">Симуляция</option>
            <option value="system">Система</option>
          </select>
        </div>
        <div class="field">
          <label class="field__label">Дни с</label>
          <NumberField v-model="dayFrom" :min="1" nullable style="width: 102px" />
        </div>
        <div class="field">
          <label class="field__label">по</label>
          <NumberField v-model="dayTo" :min="1" nullable style="width: 102px" />
        </div>
        <span class="panel__spacer"></span>
        <button class="btn btn--sm" :disabled="!hasFilters" @click="resetFilters()">Сбросить</button>
      </div>

      <div class="table-wrap">
        <div class="table-scroll">
          <table v-if="visible.length > 0">
            <thead>
              <tr>
                <th class="mono">#</th>
                <th>День</th>
                <th>Операция</th>
                <th>Позиции</th>
                <th class="num">Сумма</th>
                <th class="num">Δ кассы</th>
                <th class="num">Касса после</th>
                <th>Источник</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="op in visible" :key="op.id" :class="{ 'is-rejected': op.status === 'rejected' }">
                <td class="mono faint">{{ op.sequence }}</td>
                <td class="nowrap dim">{{ op.gameDay }}</td>
                <td class="nowrap">
                  <span class="strong">{{ opTitle(op) }}</span>
                  <div v-if="op.status === 'rejected'" class="faint" style="font-size: 11px">
                    {{ op.note }}
                  </div>
                </td>
                <td class="dim" style="max-width: 260px">
                  <div class="cell-items">{{ itemsSummary(op) }}</div>
                </td>
                <td class="num" :class="op.type === 'sale' ? 'good' : ''">
                  {{ op.revenue > 0 ? money(op.revenue) : op.amount > 0 ? money(op.amount) : '—' }}
                </td>
                <td class="num" :class="opTone(op)">
                  {{ op.cashDelta === 0 ? '—' : `${op.cashDelta > 0 ? '+' : '−'}${money(Math.abs(op.cashDelta))}` }}
                </td>
                <td class="num dim">{{ money(op.cashAfter) }}</td>
                <td><span class="pill">{{ SOURCE_LABELS[op.source] ?? op.source }}</span></td>
                <td>
                  <span class="pill" :class="op.status === 'posted' ? 'pill--good' : 'pill--bad'">
                    {{ op.status === 'posted' ? 'проведено' : 'отклонено' }}
                  </span>
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="totals-row">
                <td colspan="4" class="strong">Итого по выборке ({{ num(filtered.length) }})</td>
                <td class="num strong">{{ money(totals.revenue) }}</td>
                <td class="num strong" :class="totals.cashDelta >= 0 ? 'good' : 'bad'">
                  {{ totals.cashDelta >= 0 ? '+' : '−' }}{{ money(Math.abs(totals.cashDelta)) }}
                </td>
                <td colspan="3" class="dim">
                  продано {{ num(totals.units) }} ед. · расходы {{ money(totals.expenses) }}
                </td>
              </tr>
            </tfoot>
          </table>
          <div v-else class="table-empty">Под фильтры ничего не попало</div>
        </div>
      </div>

      <div class="row mt-1" v-if="filtered.length > visible.length">
        <span class="panel__hint">Показано {{ visible.length }} из {{ num(filtered.length) }}</span>
        <button class="btn btn--sm" @click="limit += 150">Показать ещё</button>
      </div>
    </section>

    <section class="panel" v-if="rejectedOps.length > 0">
      <div class="panel__head">
        <span class="panel__title">Отклонённые попытки</span>
        <span class="panel__hint">
          Отказ не «тихий»: намерение сохранено, но деньги и остатки не тронуты
        </span>
      </div>
      <div class="stack">
        <div v-for="op in rejectedOps.slice(0, 8)" :key="op.id" class="list__item is-rejected">
          <span class="pill pill--bad">день {{ op.gameDay }}</span>
          <span>
            <strong>{{ OPERATION_LABELS[op.type] }}</strong> — {{ itemsSummary(op) }}.
            {{ op.note }}
          </span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.cell-items {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

tr.is-rejected { background: rgba(239, 95, 95, 0.06); }

tfoot .totals-row td {
  background: var(--panel-2);
  border-top: 2px solid var(--line);
}
</style>