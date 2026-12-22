<script setup lang="ts">
// Numeric field with in-game minus / plus buttons instead of the browser spinners.
// The buttons step the value and respect min/max; typing is still allowed and is
// clamped on blur so a half-typed number is never rewritten while the player types.
// With `nullable` an empty field stays empty (used by filters where "no value" is
// meaningful) and the buttons start from `min`.
import { computed } from 'vue';
import { iconSvg } from '../../assets/art.js';

defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    modelValue: number | null | undefined;
    min?: number;
    max?: number;
    step?: number;
    small?: boolean;
    nullable?: boolean;
  }>(),
  { step: 1, small: false, nullable: false },
);

const emit = defineEmits<{ (e: 'update:modelValue', value: number | null): void }>();

const numeric = computed(() =>
  typeof props.modelValue === 'number' && Number.isFinite(props.modelValue)
    ? props.modelValue
    : null,
);

/** Value the +/- buttons step from when the field is empty. */
const base = computed(() => numeric.value ?? props.min ?? 0);

const canDown = computed(() =>
  numeric.value === null ? props.min !== undefined : base.value > (props.min ?? Number.NEGATIVE_INFINITY),
);
const canUp = computed(() =>
  numeric.value === null ? true : base.value < (props.max ?? Number.POSITIVE_INFINITY),
);

function clamp(value: number): number {
  let next = value;
  if (props.min !== undefined) next = Math.max(props.min, next);
  if (props.max !== undefined) next = Math.min(props.max, next);
  return next;
}

function bump(dir: 1 | -1): void {
  emit('update:modelValue', clamp(base.value + dir * props.step));
}

function onInput(event: Event): void {
  const raw = (event.target as HTMLInputElement).value;
  if (raw === '') {
    if (props.nullable) emit('update:modelValue', null);
    return;
  }
  const value = Number(raw);
  if (Number.isFinite(value)) emit('update:modelValue', value);
}

function onBlur(event: Event): void {
  const el = event.target as HTMLInputElement;
  const parsed = Number(el.value);
  if (el.value === '' || !Number.isFinite(parsed)) {
    const next = props.nullable ? null : (props.min ?? 0);
    if (next !== props.modelValue) emit('update:modelValue', next);
    el.value = next === null ? '' : String(next);
    return;
  }
  const next = clamp(parsed);
  if (next !== props.modelValue) emit('update:modelValue', next);
  el.value = String(next);
}
</script>

<template>
  <span class="numfield" :class="{ 'numfield--sm': small }">
    <button
      type="button"
      class="numfield__btn"
      :disabled="!canDown"
      aria-label="Уменьшить"
      title="Уменьшить"
      v-html="iconSvg('minus')"
      @click="bump(-1)"
    />
    <input
      v-bind="$attrs"
      class="input input--num numfield__input"
      :class="{ 'input--sm': small }"
      type="number"
      inputmode="numeric"
      :value="numeric ?? ''"
      :min="min"
      :max="max"
      :step="step"
      @input="onInput"
      @blur="onBlur"
    />
    <button
      type="button"
      class="numfield__btn"
      :disabled="!canUp"
      aria-label="Увеличить"
      title="Увеличить"
      v-html="iconSvg('plus')"
      @click="bump(1)"
    />
  </span>
</template>
