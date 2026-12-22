<script setup lang="ts">
// The goal and the finish card.
//
// Two things are recorded here: how far the run is from the win condition, and —
// once the condition is met — the day it was met on. The game does not stop at the
// finish: the verdict is written once and the business keeps running.
import { computed } from 'vue';
import { iconSvg } from '../../assets/art.js';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import { money, num, decimal } from '../../utils/format';
import { theftTotals } from '../../domain/selectors.js';

const store = useGameStore();

const goal = computed(() => store.goal);
const worth = computed(() => store.worth);

/** Net worth split into the three parts that make it up. */
const parts = computed(() => [
  { key: 'cash', label: 'Касса точек', value: store.networkCash, icon: 'coin',
    hint: 'Деньги во всех кассах. Из них платят аренду и закупки.' },
  { key: 'stock', label: 'Товар на полках', value: store.networkInventory, icon: 'box',
    hint: 'Остатки по себестоимости, а не по розничной цене.' },
  { key: 'wallet', label: 'Личный кошелёк', value: store.wallet.currentBalance, icon: 'wallet',
    hint: 'Снятые, но не потраченные деньги владельца. Тоже ваши активы.' },
]);

const progressPercent = computed(() => Math.round(goal.value.progress * 100));

/** The two conditions, phrased the same way so they read as one checklist. */
const conditions = computed(() => [
  {
    key: 'stage',
    label: 'Статус «Торговая сеть»',
    met: goal.value.finalStageReached,
    current: store.stageConfig.label,
    required: 'Торговая сеть',
    hint: goal.value.finalStageReached
      ? 'Финальный этап достигнут.'
      : 'Поднимитесь по этапам до торговой сети — вкладка «Развитие».',
  },
  {
    key: 'worth',
    label: 'Чистые активы',
    met: worth.value >= goal.value.target,
    current: money(worth.value),
    required: money(goal.value.target),
    percent: goal.value.progress,
    hint: 'Активы — это касса, товар и кошелёк вместе. Выручку накрутить нельзя, активы нельзя.',
  },
]);

const result = computed(() => goal.value.result);
const theft = computed(() => theftTotals(store.state));
const financeAll = computed(() => store.financeAll);

/** Growth since the run started, for the finish card. */
const growth = computed(() => {
  if (!result.value) return null;
  const delta = result.value.endNetWorth - result.value.startNetWorth;
  const base = result.value.startNetWorth;
  return {
    delta,
    percent: base > 0 ? (delta / base) * 100 : 0,
  };
});

function conditionProgress(met: boolean, percentValue?: number): number {
  if (met) return 100;
  if (percentValue === undefined) return 0;
  return Math.max(0, Math.min(100, Math.round(percentValue * 100)));
}
</script>

<template>
  <div class="page">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Цель и итог</h1>
        <p class="page__subtitle">{{ store.goalText }}</p>
      </div>
      <span v-if="result" class="pill pill--gold">
        <span class="pill__icon" v-html="iconSvg('trophy')" aria-hidden="true" />
        Пройдено за {{ result.judgedOnDay }} дн.
      </span>
      <span v-else class="pill pill--accent">
        <span class="pill__icon" v-html="iconSvg('target')" aria-hidden="true" />
        {{ progressPercent }}%
      </span>
    </div>

    <!-- The finish card. Shown only once the verdict is recorded. -->
    <section v-if="result" class="panel panel--win">
      <div class="win">
        <span class="win__icon" v-html="iconSvg('trophy')" aria-hidden="true" />
        <div class="win__text">
          <h2 class="win__title">Игра пройдена</h2>
          <p class="win__note">
            Условие выполнено на {{ result.judgedOnDay }}-м игровом дне. Бизнес продолжает работать —
            можно расти дальше, а за новый рекорд по дням начинать отдельный забег.
          </p>
        </div>
      </div>

      <div class="grid grid--4 mt-2">
        <MetricCard
          label="Дней понадобилось"
          :value="num(result.judgedOnDay)"
          note="чем меньше, тем лучше"
          tone="gold"
          icon="clock"
          hint="На какой день забега вы набрали статус торговой сети и 1 000 000 ₽ активов. Это ваш рекорд: можно продолжать играть дальше."
        />
        <MetricCard
          label="Активы на финише"
          :value="money(result.endNetWorth)"
          :note="`цель ${money(goal.target)}`"
          tone="good"
          icon="coin"
          hint="Чистые активы в момент победы: касса всех точек + товар по себестоимости + личный кошелёк."
        />
        <MetricCard
          label="Активы на старте"
          :value="money(result.startNetWorth)"
          note="зафиксировано при создании игры"
          icon="wallet"
          hint="Сколько активов было в первый день. По разнице видно, насколько вырос бизнес за забеги."
        />
        <MetricCard
          v-if="growth"
          label="Прирост активов"
          :value="money(growth.delta)"
          :note="`+${decimal(growth.percent, 0)}% к старту`"
          tone="good"
          icon="trend"
          hint="Насколько активы выросли с момента старта забега — и в рублях, и в процентах."
        />
      </div>
    </section>

    <!-- Where the goal stands right now. -->
    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Прогресс по активам</span>
        <span class="panel__spacer" />
        <span class="panel__hint">
          {{ money(worth) }} из {{ money(goal.target) }}
        </span>
      </div>

      <div class="goalbar">
        <div class="bar bar--lg">
          <div
            class="bar__fill"
            :class="goal.won ? 'is-good' : ''"
            :style="{ width: progressPercent + '%' }"
          ></div>
        </div>
        <div class="goalbar__scale">
          <span>0</span>
          <span>{{ money(goal.target) }}</span>
        </div>
      </div>

      <div class="grid grid--3 mt-2">
        <MetricCard
          v-for="p in parts"
          :key="p.key"
          :label="p.label"
          :value="money(p.value)"
          :icon="p.icon"
          :hint="p.hint"
        />
      </div>
    </section>

    <div class="grid grid--2">
      <!-- The two conditions. -->
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Условия победы</span>
          <span class="panel__spacer" />
          <span class="panel__hint">
            {{ conditions.filter((c) => c.met).length }} из {{ conditions.length }}
          </span>
        </div>

        <div v-for="c in conditions" :key="c.key" class="criterion">
          <div class="criterion__label">
            <span
              class="criterion__tick has-hint"
              :class="c.met ? 'good' : 'faint'"
              :title="c.hint"
              v-html="iconSvg(c.met ? 'check' : 'circle')"
              aria-hidden="true"
            />
            {{ c.label }}
          </div>
          <div class="criterion__value" :class="c.met ? 'good' : ''">
            {{ c.current }} <span class="faint">/ {{ c.required }}</span>
          </div>
          <div class="criterion__bar">
            <div class="bar">
              <div
                class="bar__fill"
                :class="c.met ? 'is-good' : ''"
                :style="{ width: conditionProgress(c.met, c.percent) + '%' }"
              ></div>
            </div>
          </div>
        </div>

        <div v-if="goal.missing.length > 0" class="stack mt-1">
          <div v-for="m in goal.missing" :key="m" class="note note--warn">
            <span class="note__icon" v-html="iconSvg('alert')" aria-hidden="true" />
            <span>Осталось: {{ m }}</span>
          </div>
        </div>
        <div v-else class="note note--good mt-1">
          <span class="note__icon" v-html="iconSvg('check')" aria-hidden="true" />
          <span>Оба условия выполнены — забеги засчитаны.</span>
        </div>
      </section>

      <!-- Run statistics, all read back from the journal. -->
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Статистика забега</span>
          <span class="panel__spacer" />
          <span class="panel__hint">операций в журнале: {{ num(store.state.operations.length) }}</span>
        </div>

        <div class="grid grid--2">
          <MetricCard
            label="Игровой день"
            :value="num(store.gameDay)"
            note="ограничений по дням нет"
            icon="clock"
            hint="Какой по счёту игровой день вы сейчас проходите. Дедлайна нет: можно играть сколько угодно и гнаться за рекордом по дням."
          />
          <MetricCard
            label="Точек в сети"
            :value="String(store.state.stores.length)"
            :note="`этап: ${store.stageConfig.label}`"
            icon="store"
            hint="Сколько магазинов у вас работает и на каком этапе бизнеса вы находитесь."
          />
          <MetricCard
            label="Выручка за всё время"
            :value="money(financeAll.revenue)"
            :note="`продаж: ${num(financeAll.salesCount)}`"
            tone="good"
            icon="chart"
            hint="Все деньги, полученные от покупателей с первого дня. Себестоимость товара и расходы в эту цифру не вычитаются."
          />
          <MetricCard
            label="Потери от краж"
            :value="money(theft.lostValue)"
            :note="`${num(theft.units)} ед. в ${num(theft.incidents)} случаях`"
            :tone="theft.lostValue > 0 ? 'warn' : ''"
            icon="theft"
            hint="Товар, который унесли покупатели и ваши же продавцы. Охрана и аккуратный продавец снижают эти потери."
          />
        </div>

        <div class="note note--info mt-1">
          <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
          <span>
            Кражи бывают только со второго этапа. В ларьке их нет вовсе; в магазине — редки,
            в супермаркете и сети их больше, пока не нанята охрана.
          </span>
        </div>
      </section>
    </div>

    <div class="grid grid--2">
      <button class="btn btn--block" title="Вернуться к обзору бизнеса" @click="store.goTo('dashboard')">
        К обзору
      </button>
      <button
        class="btn btn--block"
        title="Вернуться в главное меню. Текущий забег сохраняется."
        @click="store.openMenu()"
      >
        В главное меню
      </button>
    </div>
  </div>
</template>

<style scoped>
.panel--win {
  border-color: var(--gold);
  background: linear-gradient(180deg, rgba(242, 193, 78, 0.14), rgba(27, 35, 52, 0) 70%);
}

.win {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}

.win__icon {
  flex: none;
  width: 42px;
  height: 42px;
  line-height: 0;
}

.win__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.win__title {
  color: var(--gold);
  font-size: 17px;
}

.win__note {
  margin-top: 4px;
  color: var(--text-dim);
  font-size: 13px;
}

.goalbar__scale {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

.bar--lg {
  height: 14px;
}
</style>