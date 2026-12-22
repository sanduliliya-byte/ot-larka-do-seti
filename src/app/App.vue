<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useGameStore } from '../stores/game';
import { useSettingsStore } from '../stores/settings';
import AppTopbar from '../components/layout/AppTopbar.vue';
import AppSidenav from '../components/layout/AppSidenav.vue';
import AppToasts from '../components/layout/AppToasts.vue';
import VictoryOverlay from '../components/layout/VictoryOverlay.vue';
import MenuScreen from '../components/screens/MenuScreen.vue';
import DashboardScreen from '../components/screens/DashboardScreen.vue';
import InventoryScreen from '../components/screens/InventoryScreen.vue';
import OperationsScreen from '../components/screens/OperationsScreen.vue';
import FinanceScreen from '../components/screens/FinanceScreen.vue';
import AutomationScreen from '../components/screens/AutomationScreen.vue';
import StaffScreen from '../components/screens/StaffScreen.vue';
import AdaptationScreen from '../components/screens/AdaptationScreen.vue';
import ProgressionScreen from '../components/screens/ProgressionScreen.vue';
import ReconcileScreen from '../components/screens/ReconcileScreen.vue';
import GoalScreen from '../components/screens/GoalScreen.vue';
import TutorialScreen from '../components/screens/TutorialScreen.vue';
import SettingsScreen from '../components/screens/SettingsScreen.vue';

const store = useGameStore();
const settings = useSettingsStore();

/**
 * Interface scale for the visually impaired. `zoom` scales every px-based size at
 * once, which is what makes one slider enough for text, buttons and tables alike.
 *
 * The width cap is applied in the same place, and in real screen pixels: dividing the
 * requested width by the zoom keeps a 1000 px window at 1000 px whether the text is
 * doubled or halved. 0 means "fill the window".
 */
const rootStyle = computed(() => {
  const scale = settings.uiScale / 100;
  const width = settings.gameWidth;
  return {
    zoom: String(scale),
    maxWidth: width > 0 ? `${Math.round(width / scale)}px` : '',
  };
});

onMounted(() => {
  void store.init();
});
</script>

<template>
  <div class="app" :style="rootStyle">
    <div v-if="!store.ready" class="boot is-busy">
      <div class="boot__spinner"></div>
      <p>Загрузка сохранения…</p>
    </div>

    <!-- Title screen: shown until a run is started or resumed. -->
    <template v-else-if="store.appScreen === 'menu'">
      <MenuScreen v-if="store.activeScreen === 'dashboard'" />
      <TutorialScreen v-else-if="store.activeScreen === 'tutorial'" />
      <SettingsScreen v-else-if="store.activeScreen === 'settings'" />
    </template>

    <template v-else>
      <AppTopbar />
      <div class="layout">
        <AppSidenav />
        <main class="content">
          <DashboardScreen v-if="store.activeScreen === 'dashboard'" />
          <InventoryScreen v-else-if="store.activeScreen === 'inventory'" />
          <OperationsScreen v-else-if="store.activeScreen === 'operations'" />
          <FinanceScreen v-else-if="store.activeScreen === 'finance'" />
          <AutomationScreen v-else-if="store.activeScreen === 'automation'" />
          <StaffScreen v-else-if="store.activeScreen === 'staff'" />
          <AdaptationScreen v-else-if="store.activeScreen === 'adaptation'" />
          <ProgressionScreen v-else-if="store.activeScreen === 'progression'" />
          <ReconcileScreen v-else-if="store.activeScreen === 'reconcile'" />
          <GoalScreen v-else-if="store.activeScreen === 'goal'" />
          <TutorialScreen v-else-if="store.activeScreen === 'tutorial'" />
          <SettingsScreen v-else-if="store.activeScreen === 'settings'" />
        </main>
      </div>
    </template>

    <AppToasts />
    <VictoryOverlay />
  </div>
</template>

<style scoped>
.boot {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: var(--text-dim);
}

.boot__spinner {
  width: 28px;
  height: 28px;
  border: 3px solid var(--line);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}
</style>