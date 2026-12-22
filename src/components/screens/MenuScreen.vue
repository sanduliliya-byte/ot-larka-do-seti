<script setup lang="ts">
// The title screen. Shown before a run starts, so it is the only place where the
// 18+ question is asked: the answer is baked into the run and stored in the save.
import { computed, ref } from 'vue';
import { useGameStore } from '../../stores/game';
import { buildingSvg } from '../../assets/art.js';
import { GOAL_NET_WORTH } from '../../domain/schema.js';

const store = useGameStore();

/**
 * null = not asked yet; true/false = the player's answer.
 *
 * The gate only makes sense before a run exists. Coming back from the game must not
 * ask again, so a save on disk means the answer is already known and is taken from it.
 */
const knownAdultContent = computed(() => (store.hasSave ? store.state.meta.adultContent : null));
const ageChoice = ref<boolean | null>(knownAdultContent.value);
const showAgeGate = ref(knownAdultContent.value === null);

const canStart = computed(() => ageChoice.value !== null);

const money = new Intl.NumberFormat('ru-RU');

function choose(value: boolean): void {
  ageChoice.value = value;
  showAgeGate.value = false;
}

async function startNew(): Promise<void> {
  await store.newGame(ageChoice.value === true);
}

async function resume(): Promise<void> {
  await store.continueGame();
}
</script>

<template>
  <div class="menu">
    <div class="menu__sky" aria-hidden="true" />

    <div class="menu__card">
      <div class="menu__art" v-html="buildingSvg('kiosk')" aria-hidden="true" />

      <h1 class="menu__title">От ларька до торговой сети</h1>
      <p class="menu__sub">
        Экономическая игра: построй сеть из ларька, магазина, супермаркета и торговой
        сети. Цель — {{ money.format(GOAL_NET_WORTH) }} ₽ чистых активов.
      </p>

      <div v-if="showAgeGate" class="gate">
        <p class="gate__q">Всем ли игрокам есть 18 лет?</p>
        <p class="gate__hint">
          Если да — на полках появятся пиво, сигареты, водка и вино. Если нет — их
          не будет вовсе. Ответ сохраняется в игре и больше не спрашивается.
        </p>
        <div class="gate__row">
          <button type="button" class="btn btn--primary" @click="choose(true)">
            Да, мне 18+
          </button>
          <button type="button" class="btn" @click="choose(false)">Нет, без алкоголя</button>
        </div>
      </div>

      <div v-else class="menu__actions">
        <button
          type="button"
          class="btn btn--primary btn--wide"
          :disabled="!canStart"
          @click="startNew"
        >
          Новая игра
        </button>

        <button
          v-if="store.hasSave"
          type="button"
          class="btn btn--wide"
          @click="resume"
        >
          Продолжить — день {{ store.gameDay }}
        </button>

        <button type="button" class="btn btn--wide" @click="store.openMenuScreen('tutorial')">
          Как играть
        </button>

        <button type="button" class="btn btn--wide" @click="store.openMenuScreen('settings')">
          Настройки
        </button>
      </div>

      <p v-if="!showAgeGate" class="menu__note">
        {{ ageChoice ? 'Алкоголь и табак доступны' : 'Алкоголь и табак отключены' }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.menu {
  position: relative;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  overflow: auto;
}

.menu__sky {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse at 50% 120%, rgba(77, 163, 255, 0.18), transparent 60%),
    linear-gradient(180deg, #0b0f18, #131a28);
  pointer-events: none;
}

.menu__card {
  position: relative;
  width: 100%;
  max-width: 460px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 26px 24px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
}

.menu__art :deep(svg) {
  width: 100%;
  height: auto;
  max-height: 150px;
}

.menu__title {
  margin: 0;
  font-size: 22px;
  line-height: 1.25;
  text-align: center;
  color: var(--text);
}

.menu__sub {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
  color: var(--text-dim);
}

.gate {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.gate__q {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
}

.gate__hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-dim);
}

.gate__row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.menu__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.menu__note {
  margin: 0;
  font-size: 11px;
  text-align: center;
  color: var(--text-dim);
}

@media (max-width: 560px) {
  .menu__card { padding: 20px 16px; }
  .menu__title { font-size: 19px; }
}
</style>