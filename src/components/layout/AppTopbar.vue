<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import { useSettingsStore, formatDuration } from '../../stores/settings.js';
import { money, shortTime } from '../../utils/format';
import { iconSvg } from '../../assets/art.js';

const store = useGameStore();
const settings = useSettingsStore();

const saveLabel = computed(() => {
  const s = store.saveStatus;
  switch (s.status) {
    case 'saved':
      return s.savedAt ? `Сохранено ${shortTime(s.savedAt)}` : 'Сохранено';
    case 'saving':
      return 'Сохраняю…';
    case 'memory-only':
      return 'Только в памяти';
    case 'error':
      return 'Ошибка сохранения';
    default:
      return 'Ещё не сохранялось';
  }
});

const saveTone = computed(() => {
  switch (store.saveStatus.status) {
    case 'saved': return 'pill--good';
    case 'error': return 'pill--bad';
    case 'memory-only': return 'pill--warn';
    default: return '';
  }
});

const validation = computed(() => store.validation);

/** Two-digit clock, so the topbar does not jump around as the hour changes. */
const clock = computed(() => `${String(store.gameHour).padStart(2, '0')}:00`);

const clockHint = computed(() => {
  if (settings.hourMs === 0) return 'Часы выключены в настройках';
  return `1 час = ${formatDuration(settings.hourMs)}`;
});

/** Progress toward the 1M goal, for the pill's tooltip. */
const goalHint = computed(() => {
  const g = store.goal;
  if (g.result) return `Пройдено за ${g.result.judgedOnDay} дн.`;
  return g.missing.length > 0
    ? `Цель: ${g.missing.join('; ')}`
    : 'Цель достигнута';
});
</script>

<template>
  <header class="topbar">
    <div class="topbar__brand">
      <span class="topbar__logo" v-html="iconSvg('cart')" aria-hidden="true" />
      <span>От ларька до торговой сети</span>
    </div>

    <div class="topbar__metrics">
      <!-- These are readouts, not controls: the tooltip carries the explanation, so
           the cursor asks for a hover rather than promising a click. -->
      <span class="pill pill--accent has-hint" :title="`День ${store.gameDay}`">
        День {{ store.gameDay }}
      </span>
      <span class="pill pill--clock has-hint" :title="clockHint">
        <span class="pill__icon" v-html="iconSvg('clock')" aria-hidden="true" />
        {{ clock }}
      </span>
      <span class="pill pill--gold has-hint" :title="`Формат: ${store.stageConfig.label}`">
        {{ store.stageConfig.label }}
      </span>
      <span class="pill has-hint" :title="`Касса точек: ${money(store.networkCash)}`">
        <span class="pill__icon" v-html="iconSvg('coin')" aria-hidden="true" />
        {{ money(store.networkCash) }}
      </span>
      <span
        class="pill has-hint"
        :class="{ 'pill--good': store.goal.progress >= 1 }"
        :title="goalHint"
      >
        Активы {{ money(store.worth) }}
      </span>
      <span class="pill" :class="validation.valid ? 'pill--good' : 'pill--bad'">
        {{ validation.valid ? 'Баланс сходится' : `Расхождений: ${validation.issues.length}` }}
      </span>
      <span class="pill has-hint" :class="saveTone" :title="store.saveStatus.error ?? undefined">
        {{ saveLabel }}
      </span>
    </div>

    <div class="topbar__actions">
      <button
        class="btn btn--sm"
        title="Открыть главное меню: игра автоматически встанет на паузу"
        @click="store.openMenu()"
      >
        <span class="btn__icon" v-html="iconSvg('menu')" aria-hidden="true" />
        Меню
      </button>
      <button
        class="btn btn--primary"
        :disabled="!store.currentStore"
        title="Закрыть день прямо сейчас: списать расходы и перейти к следующему"
        @click="store.nextDay()"
      >
        Закрыть день
      </button>
    </div>
  </header>
</template>

<style scoped>
.topbar__logo {
  display: inline-flex;
  width: 20px;
  height: 20px;
  flex: none;
  line-height: 0;
}

.topbar__logo :deep(svg) {
  width: 100%;
  height: 100%;
}

.pill__icon {
  display: inline-flex;
  width: 13px;
  height: 13px;
  line-height: 0;
  vertical-align: -2px;
  margin-right: 3px;
}

.pill__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.pill--clock {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
}

.topbar__actions {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
</style>