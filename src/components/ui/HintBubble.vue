<script setup lang="ts">
// A small "?" badge that explains a term on hover.
//
// Every explanation in the game goes through this component or through a
// MetricCard `hint` prop: the player should never meet a word like "адаптация"
// or "сверка" without a way to find out what it means in one move of the mouse.
withDefaults(
  defineProps<{
    /** The explanation itself, shown on hover and to screen readers. */
    text: string;
    /** Accessible name for the badge; the question mark alone is too terse. */
    label?: string;
  }>(),
  { label: 'Пояснение' },
);
</script>

<template>
  <span
    class="hint"
    :title="text"
    :aria-label="`${label}: ${text}`"
    role="button"
    tabindex="0"
  >?</span>
</template>

<style scoped>
.hint {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--line-strong, var(--line));
  background: var(--panel-2);
  color: var(--text-dim);
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1;
  cursor: help;
  user-select: none;
  vertical-align: middle;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}

.hint:hover,
.hint:focus-visible {
  color: var(--accent);
  border-color: var(--accent);
  background: rgba(77, 163, 255, 0.12);
  outline: none;
}
</style>
