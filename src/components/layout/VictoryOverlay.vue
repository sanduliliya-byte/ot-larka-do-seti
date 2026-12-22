<script setup lang="ts">
// The finish overlay.
//
// Shown only on the day the verdict was recorded. `goalResult` lives in the save, so
// gating on the day is what keeps the overlay from reappearing after a reload: the
// player who returns the next day gets the Goal screen, not a repeated celebration.
import { computed, ref } from 'vue';
import { iconSvg } from '../../assets/art.js';
import { useGameStore } from '../../stores/game';
import { money, num } from '../../utils/format';

const store = useGameStore();

const dismissed = ref(false);

const result = computed(() => store.goal.result);

const show = computed(
  () => result.value !== null && !dismissed.value && result.value.judgedOnDay === store.gameDay,
);

function close(): void {
  dismissed.value = true;
}

function openGoal(): void {
  dismissed.value = true;
  store.goTo('goal');
}
</script>

<template>
  <div v-if="show && result" class="overlay" role="dialog" aria-modal="true" aria-labelledby="win-title">
    <div class="overlay__card">
      <span class="overlay__icon" v-html="iconSvg('trophy')" aria-hidden="true" />
      <h2 id="win-title" class="overlay__title">Игра пройдена</h2>
      <p class="overlay__lead">
        {{ num(result.judgedOnDay) }} игровых дней и {{ money(result.endNetWorth) }} чистых активов.
      </p>
      <p class="overlay__note">
        Ограничения по дням в игре нет, поэтому забег не заканчивается: бизнес продолжает работать.
        Результат сохранён и виден на экране «Цель».
      </p>

      <div class="overlay__actions">
        <button class="btn btn--primary" @click="openGoal">Посмотреть итог</button>
        <button class="btn" @click="close">Продолжить играть</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(8, 11, 18, 0.72);
  backdrop-filter: blur(2px);
}

.overlay__card {
  max-width: 420px;
  padding: 24px;
  text-align: center;
  background: var(--panel);
  border: 1px solid var(--gold);
  border-radius: var(--radius);
  box-shadow: var(--shadow);
  animation: pop-in 0.22s ease;
}

.overlay__icon {
  display: inline-block;
  width: 56px;
  height: 56px;
  line-height: 0;
}

.overlay__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.overlay__title {
  margin-top: 10px;
  color: var(--gold);
  font-size: 20px;
}

.overlay__lead {
  margin-top: 8px;
  font-size: 14px;
  color: var(--text);
}

.overlay__note {
  margin-top: 8px;
  font-size: 12.5px;
  color: var(--text-dim);
}

.overlay__actions {
  display: flex;
  gap: 10px;
  margin-top: 18px;
}

.overlay__actions .btn {
  flex: 1;
}

@keyframes pop-in {
  from { opacity: 0; transform: scale(0.96); }
  to { opacity: 1; transform: scale(1); }
}

@media (max-width: 520px) {
  .overlay__actions { flex-direction: column; }
}
</style>