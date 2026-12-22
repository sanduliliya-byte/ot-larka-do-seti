<script setup lang="ts">
import { computed, ref } from 'vue';
import { iconSvg } from '../../assets/art.js';
import ProductIcon from '../ui/ProductIcon.vue';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import { decimal, num } from '../../utils/format';
import { DEMAND_ADAPTATION } from '../../domain/schema.js';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const rows = computed(() => store.adaptation);

const search = ref('');
const onlyDrifted = ref(false);

const visible = computed(() => {
  let list = rows.value;
  const query = search.value.trim().toLowerCase();
  if (query) {
    list = list.filter((r) => r.productName.toLowerCase().includes(query));
  }
  if (onlyDrifted.value) {
    list = list.filter((r) => r.demandFactor !== DEMAND_ADAPTATION.defaultFactor);
  }
  return [...list].sort((a, b) => a.demandFactor - b.demandFactor);
});

const learned = computed(() =>
  rows.value.filter((r) => r.sampleDays >= DEMAND_ADAPTATION.minSampleDays),
);

const avgFactor = computed(() => {
  if (rows.value.length === 0) return 1;
  return Math.round((rows.value.reduce((acc, r) => acc + r.demandFactor, 0) / rows.value.length) * 100) / 100;
});

const totalBaseline = computed(() =>
  Math.round(rows.value.reduce((acc, r) => acc + r.baselineDailyDemand, 0) * 10) / 10,
);

const totalExpected = computed(() =>
  rows.value.reduce((acc, r) => acc + r.expectedDailyDemand, 0),
);

const totalRequested = computed(() =>
  Math.round(rows.value.reduce((acc, r) => acc + r.averageRequestedDemand, 0) * 10) / 10,
);

function factorTone(factor: number): string {
  if (factor >= 1.2) return 'good';
  if (factor <= 0.8) return 'bad';
  return '';
}

function factorLabel(factor: number): string {
  if (factor > 1.05) return 'спрос выше базового';
  if (factor < 0.95) return 'спрос ниже базового';
  return 'около базового';
}

function barWidth(factor: number): number {
  // Map the 0.5–1.8 range onto 0–100% of the bar.
  const { minFactor, maxFactor } = DEMAND_ADAPTATION;
  return Math.max(2, Math.min(100, ((factor - minFactor) / (maxFactor - minFactor)) * 100));
}

const learning = computed(() => {
  const ready = learned.value.length;
  const total = rows.value.length;
  return { ready, total, percent: total > 0 ? Math.round((ready / total) * 100) : 0 };
});

async function resetOne(productId: string): Promise<void> {
  if (!currentStore.value) return;
  await store.resetAdaptation(currentStore.value.id, productId);
}
</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Адаптация спроса</h1>
        <p class="page__subtitle">
          Система учится по накопленным данным: сравнивает базовый спрос товара с тем,
          что реально спрашивали покупатели, и корректирует прогноз на будущее.
          Прошлые операции при этом не переписываются.
        </p>
      </div>
      <button class="btn btn--warn" @click="store.resetAllAdaptationAction()">
        ↺ Сбросить всю адаптацию
      </button>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Средний коэффициент"
        :value="decimal(avgFactor, 2)"
        :note="`диапазон ${DEMAND_ADAPTATION.minFactor}–${DEMAND_ADAPTATION.maxFactor}`"
        :tone="avgFactor >= 1.05 ? 'good' : avgFactor <= 0.95 ? 'bad' : ''"
        icon="brain"
        hint="Адаптация — это поправка, которую игра сама подбирает к спросу: если товар покупают чаще ожидаемого, коэффициент растёт, если реже — падает. Среднее по всем товарам точки."
      />
      <MetricCard
        label="Базовый спрос"
        :value="`${decimal(totalBaseline, 1)} шт/день`"
        note="по формуле этапа"
        icon="chart"
        hint="Спрос «по паспорту»: базовое потребление товара, умноженное на масштаб этапа. Адаптация ещё не учтена."
      />
      <MetricCard
        label="Ожидаемый спрос"
        :value="`${num(totalExpected)} шт/день`"
        :note="`наблюдается в среднем ${decimal(totalRequested, 1)} шт`"
        tone="good"
        icon="cart"
        hint="Прогноз на день: базовый спрос, умноженный на коэффициент адаптации. Именно от этой цифры считается, сколько товара держать на полке."
      />
      <MetricCard
        label="Обучено"
        :value="`${learning.ready} / ${learning.total}`"
        :note="`нужно минимум ${DEMAND_ADAPTATION.minSampleDays} дня наблюдений`"
        :tone="learning.percent === 100 ? 'good' : 'warn'"
        icon="brain"
        hint="Сколько товаров уже накопили достаточно дней наблюдений, чтобы игра могла уверенно подстроить их спрос. Пока дней мало, коэффициент держится на 1.0."
      />
    </div>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Как считается прогноз</span>
      </div>
      <div class="formula">
        <code class="formula__expr">
          ожидаемый спрос = round( базовыйСпрос × коэффициентАдаптации )
        </code>
        <div class="formula__parts">
          <div class="formula__part">
            <span class="pill">базовый</span>
            <span>
              <code>baseDailyDemand</code> товара ×
              <code>demandScale</code> этапа «{{ store.stageConfig.label }}»
              ({{ decimal(store.stageConfig.demandScale, 1) }})
            </span>
          </div>
          <div class="formula__part">
            <span class="pill">коэффициент</span>
            <span>
              сглаживание <code>{{ DEMAND_ADAPTATION.smoothingOld }}</code> старого +
              <code>{{ DEMAND_ADAPTATION.smoothingObserved }}</code> наблюдаемого,
              окно <code>{{ DEMAND_ADAPTATION.windowDays }}</code> дн.
            </span>
          </div>
        </div>
        <div class="note note--info">
          <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
          <span>
            Обучение идёт по <strong>запрошенному</strong> количеству, а не по проданному:
            товар, которого не хватало на полке, не получает заниженный прогноз.
          </span>
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Модели по товарам</span>
        <span class="panel__spacer"></span>
        <div class="field">
          <input v-model="search" class="input input--sm" placeholder="Поиск товара…" />
        </div>
        <label class="checkbox">
          <input v-model="onlyDrifted" type="checkbox" />
          только изученные
        </label>
      </div>

      <div class="table-wrap">
        <table v-if="visible.length > 0">
          <thead>
            <tr>
              <th>Товар</th>
              <th class="num">Базовый</th>
              <th class="num">Наблюдается</th>
              <th class="num">Ожидаемый</th>
              <th>Коэффициент</th>
              <th class="num">Дней выборки</th>
              <th>Действие</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visible" :key="row.productId">
              <td>
                <div class="cell-name">
                  <ProductIcon :product-id="row.productId" :size="18" />
                  <span class="strong">{{ row.productName }}</span>
                </div>
              </td>
              <td class="num dim">{{ decimal(row.baselineDailyDemand, 1) }}</td>
              <td class="num">{{ decimal(row.averageRequestedDemand, 1) }}</td>
              <td class="num strong">{{ num(row.expectedDailyDemand) }}</td>
              <td>
                <div class="factor">
                  <div class="bar" style="width: 90px">
                    <div
                      class="bar__fill"
                      :class="factorTone(row.demandFactor) === 'good' ? 'is-good' : factorTone(row.demandFactor) === 'bad' ? 'is-bad' : ''"
                      :style="{ width: barWidth(row.demandFactor) + '%' }"
                    ></div>
                  </div>
                  <span class="factor__value" :class="factorTone(row.demandFactor)">
                    {{ decimal(row.demandFactor, 2) }}
                  </span>
                  <span class="faint" style="font-size: 11px">{{ factorLabel(row.demandFactor) }}</span>
                </div>
              </td>
              <td class="num dim">
                {{ row.sampleDays }}
                <span v-if="row.sampleDays < DEMAND_ADAPTATION.minSampleDays" class="faint">
                  (мало)
                </span>
              </td>
              <td>
                <button class="btn btn--sm" @click="resetOne(row.productId)">Сбросить</button>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="totals-row">
              <td class="strong">Итого</td>
              <td class="num strong">{{ decimal(totalBaseline, 1) }}</td>
              <td class="num strong">{{ decimal(totalRequested, 1) }}</td>
              <td class="num strong">{{ num(totalExpected) }}</td>
              <td colspan="3" class="dim">средний коэффициент {{ decimal(avgFactor, 2) }}</td>
            </tr>
          </tfoot>
        </table>
        <div v-else class="table-empty">
          Моделей нет. Они создаются автоматически для каждого товара на полке.
        </div>
      </div>
    </section>

    <section class="panel" v-if="learning.ready < learning.total && learning.total > 0">
      <div class="note note--warn">
        <span class="note__icon" v-html="iconSvg('clock')" aria-hidden="true" />
        <span>
          {{ learning.total - learning.ready }} товар(ов) ещё не набрали
          {{ DEMAND_ADAPTATION.minSampleDays }} дня наблюдений — их коэффициент остаётся
          {{ DEMAND_ADAPTATION.defaultFactor }}. Прокрутите несколько дней, чтобы система
          начала учиться.
        </span>
      </div>
    </section>
  </div>

  <div v-else class="page"><div class="panel"><h2>Нет точки</h2></div></div>
</template>

<style scoped>
.formula { display: flex; flex-direction: column; gap: 10px; }

.formula__expr {
  display: block;
  padding: 10px 12px;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  font-family: var(--mono);
  font-size: 13px;
  color: var(--accent);
}

.formula__parts { display: flex; flex-direction: column; gap: 7px; }

.formula__part {
  display: flex;
  gap: 9px;
  align-items: flex-start;
  font-size: 12.5px;
  color: var(--text-dim);
}

.formula__part code {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--text);
  background: var(--panel-2);
  padding: 1px 4px;
  border-radius: 3px;
}

.cell-name { display: flex; align-items: center; gap: 7px; }

.factor { display: flex; align-items: center; gap: 7px; }
.factor__value {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  min-width: 34px;
}
.factor__value.good { color: var(--good); }
.factor__value.bad { color: var(--bad); }

tfoot .totals-row td {
  background: var(--panel-2);
  border-top: 2px solid var(--line);
}
</style>