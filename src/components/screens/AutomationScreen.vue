<script setup lang="ts">
import { computed, ref } from 'vue';
import { iconSvg } from '../../assets/art.js';
import ProductIcon from '../ui/ProductIcon.vue';
import NumberField from '../ui/NumberField.vue';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import { money, num, shortTime } from '../../utils/format';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);

const rules = computed(() => store.rulesFor(currentStore.value?.id));
const limit = computed(() => store.ruleLimit);
const used = computed(() => rules.value.length);

const form = ref({
  productId: '',
  triggerBelowOrEqualQty: 5,
  targetStockQty: 30,
  maxOrderQty: undefined as number | undefined,
  cooldownDays: 1,
});

const productOptions = computed(() => {
  if (!currentStore.value) return [];
  return store.assortment(currentStore.value.id).map((r) => ({
    id: r.sp.productId,
    label: `${r.product.name} — остаток ${r.sp.stockQty}, ожид. ${r.expected}/день`,
    expected: r.expected,
  }));
});

// Suggest sensible numbers from the observed demand once a product is picked.
function onProductChange(): void {
  const opt = productOptions.value.find((p) => p.id === form.value.productId);
  if (!opt) return;
  const expected = Math.max(1, opt.expected);
  form.value.targetStockQty = Math.max(expected * 3, 10);
  form.value.triggerBelowOrEqualQty = Math.max(1, Math.round(expected));
}

const canSubmit = computed(
  () =>
    !!currentStore.value &&
    form.value.productId !== '' &&
    form.value.targetStockQty > form.value.triggerBelowOrEqualQty &&
    used.value < limit.value,
);

const formError = computed(() => {
  if (!currentStore.value) return 'Нет выбранной точки';
  if (form.value.productId === '') return 'Выберите товар';
  if (form.value.targetStockQty <= form.value.triggerBelowOrEqualQty) {
    return 'Целевой остаток должен быть больше порога срабатывания';
  }
  if (used.value >= limit.value) return `Достигнут лимит правил для этапа: ${limit.value}`;
  return null;
});

async function addRule(): Promise<void> {
  if (!currentStore.value || !canSubmit.value) return;
  await store.addRule({
    storeId: currentStore.value.id,
    productId: form.value.productId,
    triggerBelowOrEqualQty: form.value.triggerBelowOrEqualQty,
    targetStockQty: form.value.targetStockQty,
    maxOrderQty: form.value.maxOrderQty,
    cooldownDays: form.value.cooldownDays,
  });
}

async function toggle(ruleId: string, enabled: boolean): Promise<void> {
  await store.patchRule(ruleId, { enabled });
}

/** NumberField reports a clamped number, so no parsing is needed here. */
async function patchNumber(
  ruleId: string,
  field: 'triggerBelowOrEqualQty' | 'targetStockQty' | 'cooldownDays',
  value: number | null,
): Promise<void> {
  if (value === null || !Number.isFinite(value) || value < 0) return;
  await store.patchRule(ruleId, { [field]: Math.round(value) });
}

function productName(productId: string): string {
  return store.catalogue.find((p) => p.id === productId)?.name ?? productId;
}

const events = computed(() => store.automationEvents(currentStore.value?.id).slice(0, 30));

const eventStats = computed(() => {
  const list = store.automationEvents(currentStore.value?.id);
  return {
    total: list.length,
    ordered: list.filter((e) => e.status === 'ordered').length,
    rejected: list.filter((e) => e.status === 'rejected').length,
    spent: list.filter((e) => e.status === 'ordered').reduce((acc, e) => acc + e.amount, 0),
  };
});
</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Автоматизация закупок</h1>
        <p class="page__subtitle">
          Правило следит за одним товаром: когда остаток опускается до порога,
          делается дозаказ до целевого уровня. Каждая попытка попадает в журнал событий.
        </p>
      </div>
      <button class="btn btn--primary" @click="store.runRulesNow()">Проверить правила сейчас</button>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Правил"
        :value="`${used} / ${limit}`"
        :note="`лимит задан этапом «${store.stageConfig.label}»`"
        icon="chart"
        hint="Автоматизация — автозакупки по вашим правилам: «когда товара остаётся N штук, докупи до M». Сколько правил вы уже завели и сколько разрешено на этом этапе."
      />
      <MetricCard
        label="Готовы сработать"
        :value="String(store.readyRules.length)"
        :tone="store.readyRules.length > 0 ? 'good' : ''"
        icon="check"
        hint="Правила, у которых остаток уже упал до порога и которым пора делать заказ. Нажмите «Проверить правила сейчас» — они сработают сразу."
      />
      <MetricCard
        label="Событий всего"
        :value="num(eventStats.total)"
        :note="`закупок ${eventStats.ordered}`"
        icon="doc"
        hint="Сколько раз автоматизация пыталась сработать за игру: успешные заказы и отказы, например когда не хватило денег в кассе."
      />
      <MetricCard
        label="Потрачено автозакупками"
        :value="money(eventStats.spent)"
        :note="`отклонено попыток: ${eventStats.rejected}`"
        icon="coin"
        tone="warn"
        hint="Сколько денег ушло на автоматические закупки. Сравнивайте с выручкой: автозакупка съедает кассу, поэтому порог и паузу ставьте с запасом."
      />
    </div>

    <div class="grid grid--2">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Новое правило</span>
          <span class="panel__spacer"></span>
          <span class="panel__hint">{{ used }} из {{ limit }} доступно</span>
        </div>

        <div class="stack">
          <div class="field">
            <label class="field__label">Товар</label>
            <select v-model="form.productId" class="select" @change="onProductChange">
              <option value="">— выберите товар —</option>
              <option v-for="opt in productOptions" :key="opt.id" :value="opt.id">{{ opt.label }}</option>
            </select>
          </div>

          <div class="grid grid--3">
            <div class="field">
              <label class="field__label">Порог (≤)</label>
              <NumberField v-model="form.triggerBelowOrEqualQty" :min="0" />
            </div>
            <div class="field">
              <label class="field__label">Целевой остаток</label>
              <NumberField v-model="form.targetStockQty" :min="1" />
            </div>
            <div class="field">
              <label class="field__label">Пауза, дней</label>
              <NumberField v-model="form.cooldownDays" :min="1" />
            </div>
          </div>

          <label class="checkbox">
            <input v-model="form.maxOrderQty" type="checkbox" />
            Ограничить размер одного заказа
          </label>
          <div v-if="form.maxOrderQty !== undefined" class="field">
            <label class="field__label">Максимум штук за заказ</label>
            <NumberField v-model="form.maxOrderQty" :min="1" style="width: 140px" />
          </div>

          <div v-if="formError" class="note note--warn">
            <span class="note__icon" v-html="iconSvg('alert')" aria-hidden="true" /><span>{{ formError }}</span>
          </div>

          <button class="btn btn--primary btn--block" :disabled="!canSubmit" @click="addRule()">
            Добавить правило
          </button>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Действующие правила</span>
        </div>

        <div class="stack scroll-y" v-if="rules.length > 0">
          <div v-for="rule in rules" :key="rule.id" class="rule">
            <div class="rule__head">
              <ProductIcon :product-id="rule.productId" :size="18" />
              <div class="rule__title">
                <div class="strong">{{ productName(rule.productId) }}</div>
                <div class="faint" style="font-size: 11.5px">
                  порог ≤ {{ rule.triggerBelowOrEqualQty }} → цель {{ rule.targetStockQty }}
                  · пауза {{ rule.cooldownDays }} дн.
                  <template v-if="rule.maxOrderQty"> · не более {{ rule.maxOrderQty }} шт</template>
                </div>
              </div>
              <label class="checkbox">
                <input
                  type="checkbox"
                  :checked="rule.enabled"
                  @change="toggle(rule.id, ($event.target as HTMLInputElement).checked)"
                />
                вкл
              </label>
            </div>

            <div class="rule__eval" :class="`is-${store.ruleEvaluation(rule).status}`">
              {{ store.ruleEvaluation(rule).reason }}
            </div>

            <div class="row" style="gap: 6px">
              <div class="field" style="flex-direction: row; align-items: center; gap: 4px">
                <span class="faint" style="font-size: 11px">порог</span>
                <NumberField
                  :model-value="rule.triggerBelowOrEqualQty"
                  :min="0"
                  small
                  style="width: 56px"
                  @update:model-value="(v) => patchNumber(rule.id, 'triggerBelowOrEqualQty', v)"
                />
              </div>
              <div class="field" style="flex-direction: row; align-items: center; gap: 4px">
                <span class="faint" style="font-size: 11px">цель</span>
                <NumberField
                  :model-value="rule.targetStockQty"
                  :min="1"
                  small
                  style="width: 56px"
                  @update:model-value="(v) => patchNumber(rule.id, 'targetStockQty', v)"
                />
              </div>
              <span class="panel__spacer"></span>
              <button class="btn btn--sm btn--danger" @click="store.removeRule(rule.id)">Удалить</button>
            </div>
          </div>
        </div>
        <div v-else class="table-empty">
          Правил нет. На этапе «{{ store.stageConfig.label }}» доступно {{ limit }}.
          Добавьте первое — например, для хлеба.
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Журнал событий автоматизации</span>
        <span class="panel__hint">Последние {{ events.length }}</span>
      </div>

      <div class="stack" v-if="events.length > 0">
        <div
          v-for="event in events"
          :key="event.id"
          class="list__item"
          :class="`is-${event.status}`"
        >
          <span
            class="pill"
            :class="event.status === 'ordered' ? 'pill--good' : event.status === 'rejected' ? 'pill--bad' : ''"
          >
            день {{ event.gameDay }}
          </span>
          <span style="flex: 1">{{ event.message }}</span>
          <span class="faint nowrap" style="font-size: 11px">{{ shortTime(event.createdAt) }}</span>
        </div>
      </div>
      <div v-else class="table-empty">
        Событий пока нет. Правила срабатывают после продаж и при закрытии дня.
      </div>
    </section>
  </div>

  <div v-else class="page"><div class="panel"><h2>Нет точки</h2></div></div>
</template>

<style scoped>
.rule {
  border: 1px solid var(--line-soft);
  border-radius: var(--radius-sm);
  padding: 9px;
  background: var(--panel-2);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.rule__head { display: flex; align-items: center; gap: 9px; }
.rule__icon { font-size: 18px; }
.rule__title { flex: 1; min-width: 0; }

.rule__eval {
  font-size: 12px;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg);
  border-left: 3px solid var(--line);
  color: var(--text-dim);
}

.rule__eval.is-ordered { border-left-color: var(--good); color: #c8f5da; }
.rule__eval.is-rejected { border-left-color: var(--bad); color: #ffd9d9; }
.rule__eval.is-skipped { border-left-color: var(--text-faint); }
</style>