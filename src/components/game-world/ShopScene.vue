<script setup lang="ts">
// The shop scene: a drawn facade that changes with the stage, shelves that empty out,
// and shoppers walking past according to the hour. Everything here is derived from
// real state — nothing is decorative guesswork.
//
// The crowd is not a random animation: it is the actual hourly footfall from
// HOUR_TRAFFIC, so at 03:00 the street is empty and at 19:00 it is busy.

import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import { money } from '../../utils/format';
import {
  buildingSvg, coinSvg, faceSvg, iconSvg, personSvg, type CustomerPerson,
} from '../../assets/art.js';
import type { CustomerOutcome } from '../../domain/types.js';
import ProductIcon from '../ui/ProductIcon.vue';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const stage = computed(() => store.stage);

/** The facade is drawn art, swapped per stage. */
const facade = computed(() => buildingSvg(stage.value));

const shelves = computed(() => {
  if (!currentStore.value) return [];
  return store.assortment(currentStore.value.id).slice(0, 12).map((row) => {
    const fill = row.expected > 0
      ? Math.min(100, Math.round((row.sp.stockQty / (row.expected * 3)) * 100))
      : (row.sp.stockQty > 0 ? 100 : 0);
    return {
      id: row.sp.productId,
      name: row.product.name,
      qty: row.sp.stockQty,
      price: row.sp.salePrice,
      fill,
      empty: row.sp.stockQty === 0,
      low: row.low,
    };
  });
});

const fillPercent = computed(() => {
  if (shelves.value.length === 0) return 0;
  const total = shelves.value.reduce((acc, s) => acc + s.fill, 0);
  return Math.round(total / shelves.value.length);
});

const closed = computed(() => currentStore.value?.status === 'closed');

/** Shut by a fine (has an end day) rather than suspended for unpaid rent. */
const closedByFine = computed(
  () => closed.value && currentStore.value?.closedUntilDay !== undefined,
);

/**
 * Shoppers on screen.
 *
 * Once an hour has traded the scene draws the people who actually walked in during
 * it, each with the outcome of their visit: bought everything, bought part of it,
 * found the shelves empty, or came in and bought nothing. Before the first hour of
 * the day runs there is nothing to report yet, so the plan's crowd is drawn instead.
 *
 * Capped so a large crowd stays readable; each walker gets its own pace.
 */
const customers = computed(() => {
  if (!currentStore.value || closed.value) return [];

  const played = store.hourVisits;
  const crowd: Array<{ kind: CustomerPerson; outcome: CustomerOutcome | null }> = played
    ? played.map((visit) => ({ kind: visit.kind as CustomerPerson, outcome: visit.outcome }))
    : store.hourCrowd.map((kind) => ({ kind: kind as CustomerPerson, outcome: null }));

  if (crowd.length === 0) {
    // Quiet hour: nothing to draw, the placeholder text explains why.
    return [];
  }

  const cap = 12;
  const step = Math.max(1, Math.ceil(crowd.length / cap));
  const picked = crowd.filter((_, i) => i % step === 0).slice(0, cap);

  return picked.map((person, i) => ({
    id: i,
    kind: person.kind,
    outcome: person.outcome,
    delay: (i * 0.8) % 6,
    duration: 6 + (i % 3),
  }));
});

/** How many of this hour's shoppers the street is not showing. */
const hiddenCustomers = computed(() => {
  const played = store.hourVisits;
  const total = played ? played.length : store.hourCrowd.length;
  return Math.max(0, total - customers.value.length);
});

/** What the caption under the street should say about the crowd being drawn. */
const crowdCaption = computed(() => {
  const played = store.hourVisits;
  if (!played) return 'покупатели этого часа';
  const hour = String(store.gameHour === 0 ? 23 : store.gameHour - 1).padStart(2, '0');
  return `прошли за час ${hour}:00`;
});

/** The face a shopper carries: only those who asked for something get one. */
function moodOf(outcome: CustomerOutcome | null): 'served' | 'partial' | 'empty' | null {
  if (outcome === 'served' || outcome === 'partial' || outcome === 'empty') return outcome;
  return null;
}

/** Hover text for the bubble over a shopper's head. */
function bubbleHint(outcome: CustomerOutcome | null): string {
  if (outcome === 'served') return 'Купил всё, за чем пришёл — доволен';
  if (outcome === 'partial') return 'Купил не всё: части товара не хватило — так себе';
  if (outcome === 'empty') return 'Пришёл за покупкой, но товара не было — ушёл ни с чем';
  return 'Пришёл, но ничего покупать не стал';
}

const clock = computed(() => `${String(store.gameHour).padStart(2, '0')}:00`);

/** A short human label for the current part of the day. */
const dayPart = computed(() => {
  const h = store.gameHour;
  if (h < 6) return 'ночь — почти пусто';
  if (h < 10) return 'утро — поток растёт';
  if (h < 12) return 'утро — самое время';
  if (h < 14) return 'день — обеденный пик';
  if (h < 17) return 'день — спокойное время';
  if (h < 21) return 'вечер — пик покупателей';
  return 'поздний вечер — народ уходит';
});
</script>

<template>
  <section class="scene panel" v-if="currentStore">
    <div class="scene__head">
      <div>
        <h2 class="scene__title">{{ currentStore.name }}</h2>
        <p class="scene__hint">
          {{ clock }} · {{ dayPart }} · заполненность полок
          <strong :class="fillPercent < 25 ? 'bad' : fillPercent < 55 ? 'warn' : 'good'">
            {{ fillPercent }}%
          </strong>
          <span
            class="has-hint"
            :title="`Столько людей проходит мимо магазина за день. Зависит от спроса на товары, этапа и репутации: при пустых полках репутация падает и поток убывает.`"
          >покупателей в день ≈ {{ currentStore.dailyCustomerBase }}</span>
          <span
            class="scene__rep has-hint"
            :class="store.reputationInfo.value >= 70 ? 'good' : store.reputationInfo.value >= 40 ? 'warn' : 'bad'"
            :title="`Репутация ${store.reputationInfo.value} из 100. Покупатели возвращаются с охотой на ${store.reputationInfo.percent}% от полного потока. Пустые полки снижают репутацию.`"
          >
            · репутация {{ store.reputationInfo.value }}/100 (поток {{ store.reputationInfo.percent }}%)
          </span>
        </p>
      </div>
      <div class="scene__badges">
        <span v-if="closedByFine" class="pill pill--bad">
          <span class="pill__icon" v-html="iconSvg('fine')" aria-hidden="true" />
          Закрыт по штрафу до дня {{ currentStore.closedUntilDay }}
        </span>
        <span v-else-if="closed" class="pill pill--bad">
          <span class="pill__icon" v-html="iconSvg('alert')" aria-hidden="true" />
          Приостановлен: аренда не оплачена
        </span>
        <span v-else class="pill pill--good">
          <span class="pill__icon" v-html="iconSvg('check')" aria-hidden="true" />
          Работает
        </span>
        <span
          v-if="currentStore.staff.seller"
          class="pill pill--good"
          :title="`Продавец ${currentStore.staff.seller.rating}★: документы у ребёнка проверяет с шансом ${currentStore.staff.seller.rating * 10}%`"
        >
          Продавец
        </span>
        <span
          v-if="currentStore.staff.buyer"
          class="pill pill--good"
          title="Товаровед вечером докупает товары на полки"
        >
          Товаровед
        </span>
        <span class="pill" :title="`Деньги в кассе этой точки`">
          Касса: {{ money(currentStore.cashBalance) }}
        </span>
        <span
          class="pill"
          :title="`Аренда ${money(currentStore.dailyRent)}/день + электричество от ${money(currentStore.electricityBase)}/день`"
        >
          Расходы: {{ money(currentStore.dailyRent + currentStore.electricityBase) }}/дн
        </span>
        <span
          v-if="store.theftInfo.hasSecurity"
          class="pill pill--good"
          title="Охрана нанята, кражи снижены"
        >
          Охрана
        </span>
      </div>
    </div>

    <div class="scene__stage" :class="{ 'is-closed': closed, [`is-${stage}`]: true }">
      <div class="scene__sky" :class="`sky--${store.gameHour < 6 ? 'night' : store.gameHour < 18 ? 'day' : 'evening'}`" />

      <div class="scene__building" v-html="facade" aria-hidden="true" />

      <div class="street">
        <div
          v-for="customer in customers"
          :key="customer.id"
          class="customer"
          :class="[`customer--${customer.kind}`, { 'has-bubble': moodOf(customer.outcome) !== null }]"
          :style="{ animationDelay: customer.delay + 's', animationDuration: customer.duration + 's' }"
        >
          <span
            v-if="moodOf(customer.outcome)"
            class="customer__bubble"
            :class="{ 'is-paid': customer.outcome === 'served' || customer.outcome === 'partial' }"
            :title="bubbleHint(customer.outcome)"
          >
            <span v-if="customer.outcome === 'served' || customer.outcome === 'partial'" class="customer__coin" v-html="coinSvg()" />
            <span class="customer__face" v-html="faceSvg(moodOf(customer.outcome) ?? 'served')" />
          </span>
          <span class="customer__body" v-html="personSvg(customer.kind)" aria-hidden="true" />
        </div>

        <span v-if="hiddenCustomers > 0 && !closed" class="street__more has-hint" :title="`Ещё ${hiddenCustomers} покупателей в этот час`">
          +{{ hiddenCustomers }}
        </span>

        <div v-if="closedByFine" class="street__closed">
          <div>
            <strong>Магазин закрыт по штрафу</strong>
            <div class="faint">
              Продажа алкоголя или табака ребёнку. Работа возобновится на день
              {{ (currentStore.closedUntilDay ?? 0) + 1 }}.
            </div>
          </div>
        </div>

        <div v-else-if="closed" class="street__closed">
          <div>
            <strong>Магазин закрыт</strong>
            <div class="faint">
              Покупатели не приходят. Пополните кассу, чтобы восстановить работу.
            </div>
          </div>
        </div>

        <div v-else-if="customers.length === 0" class="street__quiet">
          Сейчас в магазине пусто — в {{ clock }} сюда почти никто не заходит
        </div>
      </div>
    </div>

    <div class="shelves">
      <div
        v-for="shelf in shelves"
        :key="shelf.id"
        class="shelf"
        :class="{ 'is-empty': shelf.empty, 'is-low': shelf.low && !shelf.empty }"
        :title="`${shelf.name}: ${shelf.qty} шт по ${money(shelf.price)}`"
      >
        <ProductIcon :product-id="shelf.id" :size="22" :muted="shelf.empty" />
        <div class="shelf__bar">
          <div
            class="shelf__fill"
            :class="{ 'is-low': shelf.low, 'is-empty': shelf.empty }"
            :style="{ height: Math.max(4, shelf.fill) + '%' }"
          ></div>
        </div>
        <span class="shelf__qty">{{ shelf.qty }}</span>
      </div>

      <div v-if="shelves.length === 0" class="shelves__empty">
        Полки пусты — сделайте первую закупку
      </div>
    </div>

    <div class="scene__legend">
      <span class="legend"><i class="legend__swatch is-good"></i> полка в норме</span>
      <span class="legend"><i class="legend__swatch is-warn"></i> остаток на исходе</span>
      <span class="legend"><i class="legend__swatch is-bad"></i> полка пуста — потери спроса</span>
    </div>
    <div class="scene__legend scene__legend--moods">
      <span class="faint">{{ crowdCaption }}:</span>
      <span class="legend" :title="bubbleHint('served')">
        <span class="legend__face" v-html="faceSvg('served')" aria-hidden="true" />
        купил всё — доволен
      </span>
      <span class="legend" :title="bubbleHint('partial')">
        <span class="legend__face" v-html="faceSvg('partial')" aria-hidden="true" />
        купил не всё
      </span>
      <span class="legend" :title="bubbleHint('empty')">
        <span class="legend__face" v-html="faceSvg('empty')" aria-hidden="true" />
        товара не хватило
      </span>
      <span class="legend" :title="bubbleHint('walked')">
        без значка — прошёл мимо
      </span>
    </div>
  </section>
</template>

<style scoped>
.scene__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.scene__title { font-size: 16px; }
.scene__hint { color: var(--text-dim); font-size: 12.5px; margin-top: 2px; }
.scene__badges { display: flex; gap: 6px; flex-wrap: wrap; margin-left: auto; }

.scene__stage {
  position: relative;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid var(--line);
  min-height: 230px;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}

.scene__stage.is-closed { filter: saturate(0.35) brightness(0.75); }

.scene__sky {
  position: absolute;
  inset: 0;
  pointer-events: none;
  transition: background 1s ease;
}

/* The sky follows the in-game clock: night is dark, evening is warm. */
.sky--night {
  background: linear-gradient(180deg, #0a0f1a 0%, #131a28 60%, #1a2233 100%);
}

.sky--day {
  background: linear-gradient(180deg, #2a4266 0%, #3a5578 55%, #2a3348 100%);
}

.sky--evening {
  background: linear-gradient(180deg, #3a2f4a 0%, #5a4152 55%, #2a3348 100%);
}

.scene__building {
  position: relative;
  z-index: 2;
  width: min(420px, 100%);
  margin: 0 auto;
  line-height: 0;
}

.scene__building :deep(svg) {
  width: 100%;
  height: auto;
  /* A larger business is a larger building on screen. */
  transform-origin: bottom center;
}

.scene__stage.is-kiosk .scene__building { width: min(300px, 80%); }
.scene__stage.is-shop .scene__building { width: min(340px, 88%); }
.scene__stage.is-supermarket .scene__building { width: min(400px, 96%); }
.scene__stage.is-chain .scene__building { width: min(440px, 100%); }

.street {
  position: relative;
  height: 78px;
  background: linear-gradient(180deg, #343d52 0%, #2b3345 100%);
  border-top: 2px dashed rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: flex-end;
  gap: 6px;
  padding: 0 10px 4px;
  overflow: hidden;
  z-index: 3;
}

.customer {
  position: relative;
  width: 22px;
  flex: none;
  line-height: 0;
  animation: walk 7s linear infinite;
  will-change: transform;
}

.customer__body {
  display: block;
}

.customer__body :deep(svg) {
  width: 100%;
  height: auto;
}

/*
 * The bubble floats above the walker and does not inherit the figure's width.
 * It carries its own dark plate with a tail: on a bright facade a bare 18px face
 * disappears, a plate keeps the mood readable at any hour.
 */
.customer__bubble {
  position: absolute;
  bottom: calc(100% + 1px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 2px 4px;
  background: rgba(15, 20, 32, 0.74);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 10px;
  pointer-events: none;
  filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.5));
}

.customer__bubble::after {
  content: '';
  position: absolute;
  top: 100%;
  left: 50%;
  transform: translateX(-50%);
  border: 4px solid transparent;
  border-top-color: rgba(15, 20, 32, 0.74);
}

.customer__coin,
.customer__face {
  display: block;
  width: 18px;
  height: 18px;
  line-height: 0;
}

.customer__coin :deep(svg),
.customer__face :deep(svg) {
  width: 100%;
  height: 100%;
}

@keyframes walk {
  0% { transform: translateX(-40px); opacity: 0; }
  8% { opacity: 1; }
  85% { opacity: 1; }
  100% { transform: translateX(360px); opacity: 0; }
}

.street__closed,
.street__quiet {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  color: var(--text-dim);
  padding-bottom: 8px;
}

.street__more {
  margin-left: auto;
  align-self: center;
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-dim);
  background: rgba(0, 0, 0, 0.35);
  border-radius: 999px;
  padding: 2px 8px;
}

.scene__rep {
  font-weight: 600;
  border-bottom: 1px dotted currentColor;
  cursor: help;
}

.shelves {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
  gap: 6px;
  margin-top: 10px;
}

.shelves__empty {
  grid-column: 1 / -1;
  text-align: center;
  color: var(--text-faint);
  font-size: 12px;
  padding: 18px 8px;
}

.shelf {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 5px 2px;
  border-radius: 5px;
  background: rgba(0, 0, 0, 0.18);
  cursor: help;
  transition: background 0.2s ease, transform 0.12s ease;
}

.shelf:hover {
  background: rgba(77, 163, 255, 0.12);
  transform: translateY(-2px);
}

.shelf.is-low { background: rgba(240, 168, 60, 0.16); }
.shelf.is-empty { background: rgba(239, 95, 95, 0.14); }

.shelf__bar {
  width: 100%;
  height: 20px;
  background: rgba(0, 0, 0, 0.35);
  border-radius: 2px;
  display: flex;
  align-items: flex-end;
  overflow: hidden;
}

.shelf__fill {
  width: 100%;
  background: var(--good);
  transition: height 0.4s ease, background 0.3s;
}

.shelf__fill.is-low { background: var(--warn); }
.shelf__fill.is-empty { background: var(--bad); }

.shelf__qty {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--text-dim);
}

.scene__legend {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--text-faint);
}

.legend { display: flex; align-items: center; gap: 5px; }

.legend__swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  display: inline-block;
}

.legend__swatch.is-good { background: var(--good); }
.legend__swatch.is-warn { background: var(--warn); }
.legend__swatch.is-bad { background: var(--bad); }

.scene__legend--moods { margin-top: 6px; }

.legend__face {
  display: inline-block;
  width: 16px;
  height: 16px;
  line-height: 0;
  vertical-align: -4px;
}

.legend__face :deep(svg) { width: 100%; height: 100%; }

@media (max-width: 620px) {
  .scene__badges { margin-left: 0; }
  .shelves { grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); }
}

@media (prefers-reduced-motion: reduce) {
  .customer { animation: none; transform: translateX(20px); }
  .scene__sky { transition: none; }
}
</style>