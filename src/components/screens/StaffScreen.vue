<script setup lang="ts">
// Staff screen. A kiosk is run by the owner alone; from the grocery store up the
// player can hire a seller (checks ages, keeps customers happy) and a buyer (restocks
// every evening). Every person arrives with a 1..10 star rating drawn from the band
// the player picked, and the rating is what decides fines, theft and overpaying.
import { computed, ref } from 'vue';
import { useGameStore } from '../../stores/game';
import HintBubble from '../ui/HintBubble.vue';
import { iconSvg } from '../../assets/art.js';
import { money } from '../../utils/format';
import { STAFF_CONFIG, STAFF_TIERS } from '../../domain/schema.js';
import type { StaffRole, StaffTier } from '../../domain/types.js';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const list = computed(() => store.staffList);

/** Seat whose hiring dialog is open, null when nothing is being hired. */
const hiring = ref<StaffRole | null>(null);

const hiringInfo = computed(() =>
  hiring.value ? list.value.find((item) => item.role === hiring.value) ?? null : null,
);
const hiringOptions = computed(() =>
  hiring.value ? store.tierOptions(hiring.value) : [],
);

function roleIcon(role: StaffRole): string {
  return role === 'seller' ? 'seller' : 'buyer';
}

function stars(rating: number): string {
  return '★'.repeat(rating) + '☆'.repeat(10 - rating);
}

function ratingClass(rating: number): string {
  if (rating >= 8) return 'stars--good';
  if (rating >= 5) return 'stars--mid';
  return 'stars--bad';
}

function openHire(role: StaffRole): void {
  hiring.value = role;
}

function closeHire(): void {
  hiring.value = null;
}

async function hire(role: StaffRole, tier: StaffTier): Promise<void> {
  closeHire();
  await store.setStaff(role, tier);
}

async function fire(role: StaffRole): Promise<void> {
  await store.setStaff(role, null);
}
</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Сотрудники</h1>
        <p class="page__subtitle">
          Точка «{{ currentStore.name }}» · этап «{{ store.stageConfig.label }}»
        </p>
      </div>
    </div>

    <div class="note note--info">
      <span class="note__icon" v-html="iconSvg('star')" aria-hidden="true" />
      <div>
        <strong>У каждого сотрудника есть рейтинг от 1 до 10 звёзд.</strong> Дешёвый
        кандидат дешевле в день, но реже проверяет документы, присваивает товар и
        переплачивает поставщику. Дорогой работает аккуратно и почти не создаёт потерь.
        Рейтинг даётся при найме и больше не меняется — захотите другого, увольняйте.
      </div>
    </div>

    <div v-if="!store.hiringAvailable" class="note note--info">
      <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
      <div>
        <strong>На этапе ларька всё делаете вы сами:</strong> продаёте, выкладываете товар
        и следите за порядком. Нанимать сотрудников можно будет с этапа «Магазин».
      </div>
    </div>

    <div class="grid grid--2">
      <section
        v-for="item in list"
        :key="item.role"
        class="panel staff"
        :class="{ 'staff--hired': item.hired, 'staff--locked': !item.available }"
      >
        <div class="panel__head">
          <span class="staff__icon" v-html="iconSvg(roleIcon(item.role))" aria-hidden="true" />
          <span class="panel__title">{{ item.label }}</span>
          <span class="panel__spacer"></span>
          <span v-if="item.hired" class="pill pill--good">
            {{ item.tier ? STAFF_TIERS[item.tier].label : '' }}
          </span>
          <span v-else class="pill">Свободен</span>
        </div>

        <p class="panel__text">{{ item.description }}</p>

        <div v-if="item.hired && item.rating !== null" class="staff__rating">
          <span class="staff__num-label">Рейтинг</span>
          <span class="stars" :class="ratingClass(item.rating)">{{ stars(item.rating) }}</span>
          <span class="staff__rating-num">{{ item.rating }} / 10</span>
        </div>

        <ul v-if="item.effects.length > 0" class="staff__effects">
          <li v-for="effect in item.effects" :key="effect">{{ effect }}</li>
        </ul>

        <div class="staff__numbers">
          <div>
            <span class="staff__num-label">
              Найм
              <HintBubble
                text="Разовая плата при приёме на работу. Увольнение бесплатное — можно нанять другого, если рейтинг не устроил."
                label="Стоимость найма"
              />
            </span>
            <span class="staff__num-value">{{ money(item.hireCost) }}</span>
          </div>
          <div>
            <span class="staff__num-label">
              Зарплата
              <HintBubble
                text="Списывается каждый игровой день вместе с арендой. Зависит от выбранного тарифа и растёт при переходе на новый этап."
                label="Ежедневная зарплата"
              />
            </span>
            <span class="staff__num-value">
              {{ item.available ? `${money(item.wage)} / день` : 'с этапа «Магазин»' }}
            </span>
          </div>
        </div>

        <button
          v-if="item.hired"
          type="button"
          class="btn btn--block btn--danger"
          title="Уволить: зарплата больше не списывается, место останется пустым"
          @click="fire(item.role)"
        >
          Уволить
        </button>
        <button
          v-else
          type="button"
          class="btn btn--block btn--primary"
          :disabled="!item.available"
          :title="
            item.available
              ? `Выбрать, кого именно нанимать`
              : 'Найм откроется с этапа «Магазин»'
          "
          @click="openHire(item.role)"
        >
          Нанять
        </button>
      </section>
    </div>

    <div class="panel">
      <div class="panel__head">
        <span class="panel__title">Расходы на персонал</span>
      </div>
      <p class="panel__hint">
        Зарплата списывается каждый игровой день вместе с арендой и электричеством.
        Сейчас на этой точке:
        <strong>{{ money(store.staffWages) }}</strong> / день.
      </p>
      <p class="panel__hint">
        Найм стоит один раз при приёме на работу ({{ money(STAFF_CONFIG.seller.hireCost) }} ₽
        и {{ money(STAFF_CONFIG.buyer.hireCost) }} ₽ соответственно), увольнение бесплатно.
        Смена этапа повышает зарплату у всех сразу.
      </p>
    </div>

    <!-- Hiring dialog: pick the band, see what it costs and what it is worth. -->
    <div v-if="hiringInfo" class="modal" role="dialog" aria-modal="true" @click.self="closeHire">
      <div class="modal__box">
        <div class="panel__head">
          <span class="staff__icon" v-html="iconSvg(roleIcon(hiringInfo.role))" aria-hidden="true" />
          <span class="panel__title">Кого нанимаем: {{ hiringInfo.label }}</span>
        </div>

        <p class="panel__hint">
          Разовый взнос {{ money(hiringInfo.hireCost) }} при любом тарифе. Рейтинг
          выбирается случайно внутри диапазона и остаётся навсегда.
        </p>

        <div class="stack">
          <button
            v-for="option in hiringOptions"
            :key="option.tier"
            type="button"
            class="tier"
            :class="`tier--${option.tier}`"
            @click="hire(hiringInfo.role, option.tier)"
          >
            <span class="tier__head">
              <span class="tier__label">{{ option.label }}</span>
              <span class="tier__range">{{ option.ratingRange }}</span>
              <span class="tier__price">{{ money(option.wage) }} / день</span>
            </span>
            <span class="tier__hint">{{ option.hint }}</span>
          </button>
        </div>

        <button type="button" class="btn btn--block" @click="closeHire">Отмена</button>
      </div>
    </div>
  </div>

  <div v-else class="page"><div class="panel"><h2>Нет точки</h2></div></div>
</template>

<style scoped>
.staff {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.staff--hired {
  border-color: rgba(142, 208, 138, 0.45);
}

.staff--locked {
  opacity: 0.6;
}

.staff__icon {
  display: inline-flex;
  width: 24px;
  height: 24px;
  flex: none;
  line-height: 0;
}

.staff__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.staff__rating {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.staff__rating-num {
  font-size: 12px;
  color: var(--text-faint);
  font-variant-numeric: tabular-nums;
}

.stars {
  font-size: 15px;
  letter-spacing: 1px;
  line-height: 1;
}

.stars--good { color: #8ed08a; }
.stars--mid { color: #e8c37a; }
.stars--bad { color: #e08a7a; }

.staff__effects {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}

.staff__numbers {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  padding: 10px 12px;
  background: var(--panel-2);
  border-radius: var(--radius-sm);
}

.staff__num-label {
  display: block;
  font-size: 11px;
  color: var(--text-faint);
}

.staff__num-value {
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.modal {
  position: fixed;
  inset: 0;
  background: rgba(6, 8, 14, 0.66);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 40;
}

.modal__box {
  width: min(520px, 100%);
  max-height: 80vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
}

.tier {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 10px 12px;
  text-align: left;
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  color: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
}

.tier:hover {
  border-color: var(--accent);
  transform: translateY(-1px);
}

.tier__head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}

.tier__label {
  font-weight: 700;
  font-size: 14px;
}

.tier__range {
  font-size: 12px;
  color: var(--text-dim);
  letter-spacing: 1px;
}

.tier__price {
  margin-left: auto;
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.tier__hint {
  font-size: 12px;
  color: var(--text-dim);
  line-height: 1.5;
}

.tier--top .tier__label { color: #8ed08a; }
.tier--cheap .tier__label { color: #e08a7a; }
</style>