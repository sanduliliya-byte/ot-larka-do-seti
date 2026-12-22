<script setup lang="ts">
// Settings screen. Everything here is a browser preference, not game state: the
// speed survives restarting the run and is stored separately from the save file.
import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import {
  useSettingsStore, SPEED_PRESETS, formatDuration,
  MAX_UI_SCALE, MIN_UI_SCALE, MAX_UNDERAGE_CLOSE_DAYS, MIN_UNDERAGE_CLOSE_DAYS,
} from '../../stores/settings.js';
import { goalDescription } from '../../domain/goal.js';
import { GOAL_NET_WORTH, UNDERAGE_FINE } from '../../domain/schema.js';

const store = useGameStore();
const settings = useSettingsStore();

const money = new Intl.NumberFormat('ru-RU');
const goal = goalDescription();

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
        <span class="slider__scale">
          <span>{{ MIN_UI_SCALE }}%</span>
          <span>100%</span>
          <span>{{ MAX_UI_SCALE }}%</span>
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
        <span class="slider__scale">
          <span>{{ MIN_UNDERAGE_CLOSE_DAYS }} дн.</span>
          <span>3 дн.</span>
          <span>{{ MAX_UNDERAGE_CLOSE_DAYS }} дн.</span>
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