<script setup lang="ts">
// Renders a product picture from the shared SVG art registry.
//
// The art is injected with v-html because it is a static, authored string from
// src/assets/art.ts — never user input. Keeping it a string (instead of one Vue
// component per product) means adding a product is a data change, not a code change.
import { computed } from 'vue';
import { productArt } from '../../assets/art.js';

const props = withDefaults(
  defineProps<{
    productId: string;
    size?: number;
    /** Dim the picture when the shelf is empty. */
    muted?: boolean;
  }>(),
  { size: 32, muted: false },
);

const markup = computed(() => productArt(props.productId));
</script>

<template>
  <span
    class="picon"
    :class="{ 'picon--muted': muted }"
    :style="{ width: `${size}px`, height: `${size}px` }"
    v-html="markup"
    aria-hidden="true"
  />
</template>

<style scoped>
.picon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  line-height: 0;
  transition: filter 0.15s ease, opacity 0.15s ease;
}

.picon :deep(svg) {
  width: 100%;
  height: 100%;
}

.picon--muted {
  filter: grayscale(1) brightness(0.6);
  opacity: 0.55;
}
</style>