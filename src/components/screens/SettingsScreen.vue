<script setup lang="ts">
// Settings screen. Everything here is a browser preference, not game state: the
// speed survives restarting the run and is stored separately from the save file.
import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import {
  useSettingsStore, SPEED_PRESETS, formatDuration,
  MAX_UI_SCALE, MIN_UI_SCALE, MAX_GAME_WIDTH, MIN_GAME_WIDTH,
  MAX_UNDERAGE_CLOSE_DAYS, MIN_UNDERAGE_CLOSE_DAYS,
  MIN_TRAFFIC_SCALE, MAX_TRAFFIC_SCALE, DEFAULT_TRAFFIC_SCALE,
} from '../../stores/settings.js';
import { goalDescription } from '../../domain/goal.js';
import { GOAL_NET_WORTH, UNDERAGE_FINE } from '../../domain/schema.js';

const store = useGameStore();
const settings = useSettingsStore();

const money = new Intl.NumberFormat('ru-RU');
const goal = goalDescription();

/**
 * Where a tick belongs on a linear slider, in percent of the track.
 *
 * The scale captions used to be spread evenly, so "100%" sat in the middle of the
 * track while the handle for 100% sits at a fifth of it — the label and the handle
 * disagreed. Positioning them by value keeps the numbers honest.
 */
function tickPercent(value: number, min: number, max: number): number {
  if (max === min) return 0;
  return Math.round(((value - min) / (max - min)) * 1000) / 10;
}

/** "3 дня" / "5 дней": the label follows the Russian plural rules. */
function pluralDays(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'день';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'дня';
  return 'дней';
}

const dayLabel = computed(() => {
  if (settings.hourMs === 0) return 'день закрывается вручную';
  const total = settings.dayMs / 1000;
  if (total < 60) return `день ≈ ${Math.round(total)} секунд`;
  return `день ≈ ${Math.round(total / 60)} минут`;
});

async function reset(): Promise<void> {
  if (settings.confirmReset && !window.confirm('Удалить сохранение и начать заново?')) {
    return;
  }
  await store.resetGame();
}
</script>

<template>
  <section class="screen">
    <header class="screen__head">
      <h1>Настройки</h1>
      <p class="screen__sub">
        Скорость и таймер — настройки браузера, они переживут перезапуск партии.
      </p>
    </header>

    <div class="panel">
      <h2 class="panel__title">Скорость игры</h2>
      <p class="panel__hint">
        Один игровой час длится {{ formatDuration(settings.hourMs) }}.
        {{ dayLabel }}.
      </p>

      <div class="presets">
        <button
          v-for="p in SPEED_PRESETS"
          :key="p.id"
          type="button"
          class="preset"
          :class="{ 'preset--on': settings.activePreset === p.id }"
          :title="p.hint"
          @click="settings.applyPreset(p.id)"
        >
          <span class="preset__label">{{ p.label }}</span>
          <span class="preset__hint">{{ p.hint }}</span>
        </button>
      </div>

      <label class="slider">
        <span class="slider__label">Точная настройка: час = {{ formatDuration(settings.hourMs) }}</span>
        <input
          type="range"
          :min="10"
          :max="600"
          step="10"
          :value="Math.round(settings.hourMs / 1000)"
          @input="settings.setHourMs(Number(($event.target as HTMLInputElement).value) * 1000)"
        />
        <span class="slider__scale">
          <span>10 секунд</span>
          <span>10 минут</span>
        </span>
      </label>

      <div class="row">
        <label class="check">
          <input
            type="checkbox"
            :checked="!settings.paused"
            @change="settings.setPaused(!($event.target as HTMLInputElement).checked)"
          />
          <span>Часы идут автоматически</span>
        </label>
        <span class="row__note">
          Снимите галочку, чтобы поставить время на паузу. Кнопка «Закрыть день»
          работает в любой момент.
        </span>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel__title">Проходимость людей</h2>
      <p class="panel__hint">
        Сколько людей проходит мимо двери на одну единицу спроса. {{ DEFAULT_TRAFFIC_SCALE }}× —
        обычная улица, {{ MIN_TRAFFIC_SCALE }}× — глухой переулок, {{ MAX_TRAFFIC_SCALE }}× —
        рынок в выходной. Масштаб действует на все точки сети и сохраняется в партии.
      </p>

      <label class="slider">
        <span class="slider__label">
          Проходимость: {{ settings.trafficScale.toFixed(1) }}×
          (сейчас в день ≈ {{ store.currentStore ? store.currentStore.dailyCustomerBase : 0 }} чел.)
        </span>
        <input
          type="range"
          :min="MIN_TRAFFIC_SCALE"
          :max="MAX_TRAFFIC_SCALE"
          step="0.1"
          :value="settings.trafficScale"
          @input="settings.setTrafficScale(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="slider__scale slider__scale--ticks">
          <span class="slider__tick" style="left: 0%">{{ MIN_TRAFFIC_SCALE }}×</span>
          <span
            class="slider__tick"
            :style="{
              left: tickPercent(DEFAULT_TRAFFIC_SCALE, MIN_TRAFFIC_SCALE, MAX_TRAFFIC_SCALE) + '%',
            }"
          >{{ DEFAULT_TRAFFIC_SCALE }}×</span>
          <span class="slider__tick" style="left: 100%">{{ MAX_TRAFFIC_SCALE }}×</span>
        </span>
      </label>

      <div class="row row--inline">
        <button type="button" class="btn btn--sm" @click="settings.setTrafficScale(MIN_TRAFFIC_SCALE)">
          0.5× — тихо
        </button>
        <button
          type="button"
          class="btn btn--sm"
          @click="settings.setTrafficScale(DEFAULT_TRAFFIC_SCALE)"
        >
          1.8× — обычно
        </button>
        <button type="button" class="btn btn--sm" @click="settings.setTrafficScale(MAX_TRAFFIC_SCALE)">
          5× — людно
        </button>
      </div>
      <p class="panel__hint">
        Влияет только на поток: чем больше людей, тем больше визитов и тем быстрее
        растит выручку и репутацию. Спрос на товары не меняется.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Интерфейс</h2>
      <p class="panel__hint">
        Размер текста и всего интерфейса: {{ settings.uiScale }}% от обычного.
        300% — крупный шрифт для слабовидящих.
      </p>

      <label class="slider">
        <span class="slider__label">
          Масштаб: {{ settings.uiScale }}%
        </span>
        <input
          type="range"
          :min="MIN_UI_SCALE"
          :max="MAX_UI_SCALE"
          step="10"
          :value="settings.uiScale"
          @input="settings.setUiScale(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="slider__scale slider__scale--ticks">
          <span class="slider__tick" style="left: 0%">{{ MIN_UI_SCALE }}%</span>
          <span
            class="slider__tick"
            :style="{ left: tickPercent(100, MIN_UI_SCALE, MAX_UI_SCALE) + '%' }"
          >100%</span>
          <span class="slider__tick" style="left: 100%">{{ MAX_UI_SCALE }}%</span>
        </span>
      </label>

      <div class="row row--inline">
        <button type="button" class="btn btn--sm" @click="settings.setUiScale(100)">
          Обычный размер
        </button>
        <button type="button" class="btn btn--sm" @click="settings.setUiScale(150)">
          Крупнее
        </button>
        <button type="button" class="btn btn--sm" @click="settings.setUiScale(200)">
          Очень крупно
        </button>
      </div>

      <div class="hr"></div>

      <p class="panel__hint">
        Ширина игры: {{ settings.gameWidth > 0 ? `${settings.gameWidth} px` : 'на весь экран' }}.
        Ограничение держит таблицы в удобной колонке на широком мониторе.
      </p>

      <label class="slider">
        <span class="slider__label">
          Ширина: {{ settings.gameWidth > 0 ? `${settings.gameWidth} px` : 'авто' }}
        </span>
        <input
          type="range"
          :min="MIN_GAME_WIDTH"
          :max="MAX_GAME_WIDTH"
          step="20"
          :value="settings.gameWidth > 0 ? settings.gameWidth : MAX_GAME_WIDTH"
          @input="settings.setGameWidth(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="slider__scale slider__scale--ticks">
          <span class="slider__tick" style="left: 0%">{{ MIN_GAME_WIDTH }} px</span>
          <span
            class="slider__tick"
            :style="{ left: tickPercent(1000, MIN_GAME_WIDTH, MAX_GAME_WIDTH) + '%' }"
          >1000 px</span>
          <span class="slider__tick" style="left: 100%">{{ MAX_GAME_WIDTH }} px</span>
        </span>
      </label>

      <div class="row row--inline">
        <button type="button" class="btn btn--sm" @click="settings.setGameWidth(1000)">
          1000 px
        </button>
        <button type="button" class="btn btn--sm" @click="settings.setGameWidth(1280)">
          Широко
        </button>
        <button type="button" class="btn btn--sm" @click="settings.setGameWidth(0)">
          На весь экран
        </button>
      </div>

      <div class="hr"></div>

      <label class="check">
        <input v-model="settings.showTutorialOnStart" type="checkbox" />
        <span>Показывать обучение при новой игре</span>
      </label>
      <label class="check">
        <input v-model="settings.confirmReset" type="checkbox" />
        <span>Спрашивать подтверждение перед сбросом</span>
      </label>
    </div>

    <div class="panel">
      <h2 class="panel__title">Правила режима 18+</h2>
      <p class="panel__hint">
        В режиме 18+ на полках есть алкоголь и табак. Если ребёнок купит их, а продавца
        нет — магазин получит штраф {{ money.format(UNDERAGE_FINE) }} ₽ и закроется.
      </p>

      <label class="slider">
        <span class="slider__label">
          Закрытие за продажу ребёнку: {{ settings.underageCloseDays }}
          {{ pluralDays(settings.underageCloseDays) }}
        </span>
        <input
          type="range"
          :min="MIN_UNDERAGE_CLOSE_DAYS"
          :max="MAX_UNDERAGE_CLOSE_DAYS"
          step="1"
          :value="settings.underageCloseDays"
          @input="settings.setUnderageCloseDays(Number(($event.target as HTMLInputElement).value))"
        />
        <span class="slider__scale slider__scale--ticks">
          <span class="slider__tick" style="left: 0%">{{ MIN_UNDERAGE_CLOSE_DAYS }} дн.</span>
          <span
            v-if="3 > MIN_UNDERAGE_CLOSE_DAYS && 3 < MAX_UNDERAGE_CLOSE_DAYS"
            class="slider__tick"
            :style="{
              left: tickPercent(3, MIN_UNDERAGE_CLOSE_DAYS, MAX_UNDERAGE_CLOSE_DAYS) + '%',
            }"
          >3 дн.</span>
          <span class="slider__tick" style="left: 100%">{{ MAX_UNDERAGE_CLOSE_DAYS }} дн.</span>
        </span>
      </label>

      <p class="panel__hint">
        На этапе «Магазин» и выше можно нанять продавца — он проверяет возраст и не
        допускает продажу детям.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Цель игры</h2>
      <p class="panel__text">{{ goal }}</p>
      <p class="panel__hint">
        Сейчас активов: {{ money.format(store.worth) }} ₽
        из {{ money.format(GOAL_NET_WORTH) }} ₽.
      </p>
    </div>

    <div class="panel panel--danger">
      <h2 class="panel__title">Опасная зона</h2>
      <p class="panel__hint">
        Сохранение лежит в IndexedDB этого браузера. Сброс удалить его безвозвратно.
      </p>
      <button type="button" class="btn btn--danger" @click="reset">
        Начать игру заново
      </button>
    </div>

    <div class="panel">
      <h2 class="panel__title">Сброс настроек</h2>
      <p class="panel__hint">
        Вернуть скорость, масштаб, ширину, проходимость и дни закрытия к значениям по
        умолчанию. Сохранение игры и адаптация не затрагиваются.
      </p>
      <button type="button" class="btn" @click="settings.restoreDefaults()">
        ↺ Сбросить настройки
      </button>
    </div>

    <button type="button" class="btn" @click="store.openMenu()">← В главное меню</button>
  </section>
</template>

<style scoped>
.presets {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
  margin: 12px 0 16px;
}

.preset {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  text-align: left;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: 9px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, transform 0.1s ease;
}

.preset:hover {
  border-color: var(--accent);
  transform: translateY(-1px);
}

.preset--on {
  background: rgba(77, 163, 255, 0.12);
  border-color: var(--accent);
}

.preset__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}

.preset__hint {
  font-size: 11px;
  line-height: 1.4;
  color: var(--text-dim);
}

.slider {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 14px;
}

.slider__label {
  font-size: 12px;
  color: var(--text-dim);
}

.slider input {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}

.slider__scale {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: var(--text-dim);
}

/* Captions placed by value, so a label sits under its own position on the track. */
.slider__scale--ticks {
  position: relative;
  display: block;
  height: 13px;
}

.slider__tick {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  white-space: nowrap;
}

.slider__tick:first-child { transform: none; }
.slider__tick:last-child { transform: translateX(-100%); }

.row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.row__note {
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-dim);
}

.row--inline {
  flex-direction: row;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 0;
  border-top: none;
}

.panel--danger {
  border-color: rgba(226, 91, 91, 0.4);
}

@media (max-width: 560px) {
  .presets { grid-template-columns: 1fr; }
}
</style>