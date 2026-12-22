<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { iconSvg } from '../../assets/art.js';
import { useGameStore } from '../../stores/game';

const store = useGameStore();

const ICONS: Record<string, string> = {
  info: 'info',
  success: 'check',
  warning: 'alert',
  error: 'cross',
};

// Auto-dismiss, except errors which stay until the player clicks them away.
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function scheduleClear(id: number, kind: string): void {
  if (kind === 'error') return;
  const timer = setTimeout(() => {
    store.dismissToast(id);
    timers.delete(id);
  }, 4200);
  timers.set(id, timer);
}

watch(
  () => store.toasts,
  (list) => {
    for (const toast of list) {
      if (!timers.has(toast.id)) scheduleClear(toast.id, toast.kind);
    }
  },
  { deep: true },
);

onBeforeUnmount(() => {
  for (const timer of timers.values()) clearTimeout(timer);
});
</script>

<template>
  <div class="toasts" v-if="store.toasts.length > 0">
    <div
      v-for="toast in store.toasts"
      :key="toast.id"
      class="toast"
      :class="`toast--${toast.kind}`"
      role="status"
      @click="store.dismissToast(toast.id)"
    >
      <span class="toast__icon" v-html="iconSvg(ICONS[toast.kind] ?? 'info')" aria-hidden="true" />
      <span>{{ toast.message }}</span>
    </div>
  </div>
</template>