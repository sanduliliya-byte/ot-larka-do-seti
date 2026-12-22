<script setup lang="ts">
import { computed, ref } from 'vue';
import { iconSvg } from '../../assets/art.js';
import ProductIcon from '../ui/ProductIcon.vue';
import NumberField from '../ui/NumberField.vue';
import { useGameStore } from '../../stores/game';
import ShopScene from '../game-world/ShopScene.vue';
import MetricCard from '../ui/MetricCard.vue';
import { money, num } from '../../utils/format';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const finance = computed(() => store.financeToday);
const allFinance = computed(() => store.financeAll);
const series = computed(() => store.series);

/** Forecast for the selected store only; the domain returns one entry per store. */
const forecast = computed(() =>
  store.forecast.find((f) => f.storeId === currentStore.value?.id) ?? null,
);

/** Average realised sale price, used to value the forecasted lost units. */
const avgSalePrice = computed(() => {
  if (!currentStore.value) return 0;
  const rows = store.assortment(currentStore.value.id).filter((r) => r.sp.salePrice > 0);
  if (rows.length === 0) return 0;
  return Math.round(rows.reduce((acc, r) => acc + r.sp.salePrice, 0) / rows.length);
});

const lostRevenue = computed(() => (forecast.value?.expectedLostUnits ?? 0) * avgSalePrice.value);

// Largest daily revenue in the visible window, to scale the sparkline bars.
const peakRevenue = computed(() =>
  Math.max(1, ...series.value.map((d) => Math.max(d.revenue, 1))),
);

const topSellers = computed(() => {
  const totals = new Map<string, { name: string; productId: string; units: number; revenue: number }>();
  for (const op of store.storeAllOperations(currentStore.value?.id)) {
    if (op.type !== 'sale' || op.status !== 'posted') continue;
    for (const item of op.items) {
      const key = item.productId;
      const entry = totals.get(key) ?? {
        name: item.productNameSnapshot,
        productId: key,
        units: 0,
        revenue: 0,
      };
      entry.units += item.quantity;
      entry.revenue += item.lineRevenue ?? 0;
      totals.set(key, entry);
    }
  }
  return [...totals.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
});

const criticalStock = computed(() => {
  if (!currentStore.value) return [];
  return store.assortment(currentStore.value.id).filter((r) => r.sp.stockQty === 0 || r.low);
});

const wallet = computed(() => store.wallet);
const lossTomorrow = computed(() => forecast.value?.expectedLostUnits ?? 0);

const quickSupplyQty = ref(10);
const quickWithdraw = ref(5000);
const quickDeposit = ref(5000);

/** Products that are empty or nearly empty, capped at six lines per order. */
function deficitLines(): Array<{ productId: string; quantity: number }> {
  if (!currentStore.value) return [];
  return store.assortment(currentStore.value.id)
    .filter((r) => r.sp.stockQty === 0 || r.low)
    .slice(0, 6)
    .map((r) => ({
      productId: r.sp.productId,
      quantity: Math.max(5, quickSupplyQty.value),
    }));
}

async function quickSupply(): Promise<void> {
  if (!currentStore.value) return;
  const lines = deficitLines();
  // The domain rejects an empty order; say so in plain words instead of an error.
  if (lines.length === 0) {
    store.pushToast('Все полки в норме — докупать нечего', 'info');
    return;
  }
  await store.supplyMany(currentStore.value.id, lines);
}


</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Обзор бизнеса</h1>
        <p class="page__subtitle">
          Этап «{{ store.stageConfig.label }}» ·
          {{ store.state.stores.length }} {{ store.state.stores.length === 1 ? 'точка' : 'точки' }} ·
          операций в журнале: {{ store.state.operations.length }}
        </p>
      </div>
      <div class="row">
        <button
          class="btn btn--sm has-hint"
          :title="`Докупить пустые и заканчивающиеся позиции — не больше 6 строк за раз, по ${Math.max(5, quickSupplyQty)} шт каждая`"
          @click="quickSupply()"
        >
          Докупить дефицит
        </button>
      </div>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Выручка за день"
        :value="money(finance.revenue)"
        :note="`Продаж: ${finance.salesCount} · себестоимость ${money(finance.cogs)}`"
        tone="good"
        icon="coin"
        hint="Сколько денег принесли продажи за последний закрытый день. Это ещё не прибыль: из выручки надо вычесть закупку товара, аренду, свет и зарплаты."
      />
      <MetricCard
        label="Валовая прибыль"
        :value="money(finance.grossProfit)"
        :note="`За всё время: ${money(allFinance.grossProfit)}`"
        :tone="finance.grossProfit >= 0 ? '' : 'bad'"
        icon="trend"
        hint="Выручка минус закупочная стоимость проданного товара. Главный показатель того, есть ли смысл в торговле: если он около нуля, после аренды точка работает в убыток."
      />
      <MetricCard
        label="Касса точки"
        :value="money(currentStore.cashBalance)"
        :note="`Аренда ${money(currentStore.dailyRent)}/день`"
        :tone="currentStore.cashBalance < currentStore.dailyRent * 3 ? 'warn' : ''"
        icon="coin"
        hint="Деньги именно этой точки: с них оплачиваются закупки, аренда, электричество и зарплаты. Из кассы можно снять излишек в кошелёк владельца. Не хватило на аренду — точка встаёт."
      />
      <MetricCard
        label="Личные деньги"
        :value="money(wallet.currentBalance)"
        :note="`Внесено ${money(wallet.totalDeposited)} · снято ${money(wallet.totalWithdrawn)}`"
        tone="gold"
        icon="wallet"
        hint="Кошелёк владельца: деньги, вынутые из кассы и хранящиеся вне бизнеса. Они входят в чистые активы и в условие победы, но платить за товар их нельзя — сначала сделайте вклад в кассу."
      />
    </div>

    <ShopScene />

    <div class="grid grid--2">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Динамика выручки</span>
          <span class="panel__spacer"></span>
          <span class="panel__hint">последние {{ series.length }} дн.</span>
        </div>

        <div class="chart" v-if="series.length > 0">
          <div
            v-for="day in series"
            :key="day.gameDay"
            class="chart__col has-hint"
            :title="`День ${day.gameDay}: выручка ${money(day.revenue)}, прибыль ${money(day.grossProfit)}`"
          >
            <div class="chart__stack">
              <div
                class="chart__bar chart__bar--revenue"
                :style="{ height: Math.max(2, (day.revenue / peakRevenue) * 100) + '%' }"
              ></div>
              <div
                class="chart__bar chart__bar--profit"
                :style="{ height: Math.max(0, (day.grossProfit / peakRevenue) * 100) + '%' }"
              ></div>
            </div>
            <span class="chart__label">{{ day.gameDay }}</span>
          </div>
        </div>
        <div v-else class="table-empty">Продавайте товары — здесь появится динамика</div>

        <div class="row mt-1" style="gap: 14px">
          <span class="legend"><i class="legend__swatch is-good"></i> выручка</span>
          <span class="legend"><i class="legend__swatch is-accent"></i> валовая прибыль</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Требует внимания</span>
        </div>

        <div class="stack">
          <div v-if="currentStore.status === 'closed'" class="note note--bad">
            <span class="note__icon" v-html="iconSvg('alert')" aria-hidden="true" />
            <div>
              <strong>Магазин приостановлен</strong> — не хватило на аренду. Пополните кассу
              вкладом владельца или распродайте остатки поставщику.
            </div>
          </div>

          <div v-if="criticalStock.length > 0" class="note note--warn">
            <span class="note__icon" v-html="iconSvg('chart')" aria-hidden="true" />
            <div>
              <strong>{{ criticalStock.length }} поз.</strong> на исходе или пусты:
              {{ criticalStock.slice(0, 4).map((r) => r.product.name).join(', ') }}
              {{ criticalStock.length > 4 ? '…' : '' }}
            </div>
          </div>

          <div v-if="lossTomorrow > 0" class="note note--info">
            <span class="note__icon" v-html="iconSvg('brain')" aria-hidden="true" />
            <div>
              Прогноз на завтра: спрос ~{{ num(forecast?.expectedUnits ?? 0) }} шт,
              не хватит ~{{ num(lossTomorrow) }} шт на
              {{ money(lostRevenue) }} упущенной выручки.
            </div>
          </div>

          <div v-if="store.readyRules.length > 0" class="note note--good">
            <span class="note__icon" v-html="iconSvg('robot')" aria-hidden="true" />
            <div>
              Автоматизация готова сделать {{ store.readyRules.length }} заказ(ов).
              <button class="btn btn--sm" @click="store.runRulesNow()">Запустить</button>
            </div>
          </div>

          <div v-if="criticalStock.length === 0 && store.readyRules.length === 0" class="note note--good">
            <span class="note__icon" v-html="iconSvg('check')" aria-hidden="true" />
            <div>Всё в порядке: полки заполнены, правила автоматизации не требуют действия.</div>
          </div>

          <div class="hr"></div>

          <div class="row">
            <div class="field" style="flex: 1">
              <label class="field__label">Количество для докупки</label>
              <NumberField v-model="quickSupplyQty" :min="1" />
            </div>
          </div>
        </div>
      </section>
    </div>

    <div class="grid grid--2">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Топ товаров по выручке</span>
        </div>
        <div class="table-wrap" v-if="topSellers.length > 0">
          <table>
            <thead>
              <tr>
                <th>Товар</th>
                <th class="num">Продано</th>
                <th class="num">Выручка</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in topSellers" :key="row.name">
                <td>
                  <span class="cell-name">
                    <ProductIcon :product-id="row.productId" :size="18" />
                    {{ row.name }}
                  </span>
                </td>
                <td class="num">{{ num(row.units) }} шт</td>
                <td class="num strong">{{ money(row.revenue) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="table-empty">Продаж ещё не было</div>
      </section>

    </div>

    <div class="panel">
      <div class="panel__head">
        <span class="panel__title">Движение денег владельца</span>
        <span class="panel__hint">Отдельно от кассы бизнеса</span>
      </div>
      <div class="grid grid--4">
        <MetricCard label="Начальный капитал" :value="money(wallet.initialBalance)" icon="coin" />
        <MetricCard label="Снято из кассы" :value="money(wallet.totalWithdrawn)" icon="wallet" />
        <MetricCard label="Внесено личных" :value="money(wallet.totalDeposited)" icon="coin" />
        <MetricCard
          label="Инвариант кошелька"
          :value="wallet.invariantHolds ? 'выполняется' : 'нарушен'"
          :tone="wallet.invariantHolds ? 'good' : 'bad'"
          icon="scale"
        />
      </div>
      <div class="row mt-1">
        <div class="field">
          <label class="field__label">Сумма снятия</label>
          <NumberField v-model="quickWithdraw" :min="1" style="width: 160px" />
        </div>
        <button class="btn btn--warn" @click="store.withdraw(quickWithdraw)">
          Снять из кассы
        </button>
        <div class="field">
          <label class="field__label">Сумма пополнения</label>
          <NumberField v-model="quickDeposit" :min="1" style="width: 160px" />
        </div>
        <button class="btn btn--good" @click="store.deposit(quickDeposit)">
          Внести личные деньги
        </button>
      </div>
    </div>
  </div>

  <div v-else class="page">
    <div class="panel">
      <h2>Нет ни одной точки</h2>
      <p class="dim mt-1">Начните новую игру, чтобы открыть ларёк.</p>
      <button class="btn btn--primary mt-1" @click="store.resetGame()">Начать заново</button>
    </div>
  </div>
</template>

<style scoped>
.chart {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 150px;
  padding: 6px 0;
  overflow-x: auto;
}

.chart__col {
  flex: 1;
  min-width: 16px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  height: 100%;
  border-radius: 4px;
  transition: background 0.12s ease;
}

/* The column is the hover target rather than the bar, so a short day is still
   easy to hit: the whole strip lights up. */
.chart__col:hover { background: rgba(77, 163, 255, 0.1); }
.chart__col:hover .chart__bar { filter: brightness(1.15); }

.chart__stack {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: flex-end;
  gap: 2px;
}

.chart__bar {
  flex: 1;
  border-radius: 2px 2px 0 0;
  transition: height 0.3s ease;
}

.chart__bar--revenue { background: var(--good); opacity: 0.55; }
.chart__bar--profit { background: var(--accent); }

.chart__label {
  font-size: 10px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

.legend { display: flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--text-faint); }
.legend__swatch { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.legend__swatch.is-good { background: var(--good); opacity: 0.55; }
.legend__swatch.is-accent { background: var(--accent); }
</style>