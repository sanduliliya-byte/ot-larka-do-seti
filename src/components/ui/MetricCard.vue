<script setup lang="ts">
// A headline number with a label and a footnote.
//
// `icon` is a key into ICON_ART, not a character: emoji render differently per
// platform and cannot be tinted to match the tone of the card.
import { iconSvg } from '../../assets/art.js';
import HintBubble from './HintBubble.vue';

withDefaults(
  defineProps<{
    label: string;
    value: string | number;
    note?: string;
    tone?: '' | 'good' | 'bad' | 'warn' | 'gold';
    icon?: string;
    /** Shown on hover; explains what the number means. */
    hint?: string;
  }>(),
  { note: '', tone: '', icon: '', hint: '' },
);
</script>

<template>
  <div class="metric" :class="hint ? 'metric--hint' : ''" :title="hint || undefined">
    <div class="metric__label">
      <span v-if="icon" class="metric__icon" v-html="iconSvg(icon)" aria-hidden="true" />
      {{ label }}
      <HintBubble v-if="hint" :text="hint" :label="label" class="metric__hint" />
    </div>
    <div class="metric__value" :class="tone ? `is-${tone}` : ''">{{ value }}</div>
    <div v-if="note" class="metric__note">{{ note }}</div>
  </div>
</template>

<style scoped>
.metric {
  position: relative;
  padding: 12px 14px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: var(--radius-sm);
  transition: border-color 0.15s ease, transform 0.12s ease;
}

/* Cards carrying a hint are interactive-looking, so they get a cursor change. */
.metric--hint { cursor: help; }
.metric--hint:hover { border-color: var(--accent); }

.metric__label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-faint);
}

.metric__icon {
  display: inline-flex;
  width: 15px;
  height: 15px;
  flex: none;
  line-height: 0;
}

.metric__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.metric__value {
  margin-top: 6px;
  font-size: 21px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}

.metric__value.is-good { color: var(--good); }
.metric__value.is-bad { color: var(--bad); }
.metric__value.is-warn { color: var(--warn); }
.metric__value.is-gold { color: var(--gold); }

.metric__note {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--text-dim);
}
</style>