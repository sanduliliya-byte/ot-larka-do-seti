<script setup lang="ts">
import { computed } from 'vue';
import { iconSvg } from '../../assets/art.js';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import { money, num, decimal, dayLabel } from '../../utils/format';
import { STAGE_CONFIG, STAGE_ORDER } from '../../domain/schema.js';

const store = useGameStore();

const progression = computed(() => store.progression);
const stageIndex = computed(() => store.stageIndex);

const stages = computed(() =>
  STAGE_ORDER.map((key, index) => ({
    key,
    config: STAGE_CONFIG[key],
    reached: index <= stageIndex.value,
    current: index === stageIndex.value,
  })),
);

const canUpgrade = computed(() => progression.value.canPerform && progression.value.kind === 'upgrade');
const canOpen = computed(() => progression.value.canPerform && progression.value.kind === 'opening');
const isMaxStage = computed(() => progression.value.nextStage === null);

const upgradeLabel = computed(() => {
  if (isMaxStage.value) return 'Максимальный этап';
  if (canOpen.value) return 'Открыть новую точку';
  if (canUpgrade.value) return 'Повысить этап';
  return 'Условия ещё не выполнены';
});

function criterionProgress(current: number, required: number): number {
  if (required <= 0) return 100;
  return Math.min(100, Math.round((current / required) * 100));
}

function criterionTone(met: boolean): string {
  return met ? 'is-good' : '';
}

function formatCriterionValue(key: string, value: number): string {
  // Money-valued criteria; everything else is a plain count.
  return key === 'sales' ? num(value) : money(value);
}

const wallet = computed(() => store.wallet);
</script>

<template>
  <div class="page">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Развитие бизнеса</h1>
        <p class="page__subtitle">
          Переход на следующий этап требует выполнения всех условий сразу.
          Распродажа остатков поставщику в пороги не засчитывается.
        </p>
      </div>
    </div>

    <section class="panel">
      <div class="track">
        <template v-for="(stage, index) in stages" :key="stage.key">
          <div class="track__step" :class="{ 'is-reached': stage.reached, 'is-current': stage.current }">
            <div class="track__dot" :class="{ 'is-done': stage.reached }">
              <span
                v-if="stage.reached"
                class="track__tick"
                v-html="iconSvg('check')"
                aria-hidden="true"
              />
              <template v-else>{{ index + 1 }}</template>
            </div>
            <div class="track__label">{{ stage.config.label }}</div>
            <div class="track__meta">
              аренда {{ money(stage.config.dailyRent) }}/дн<br />
              спрос ×{{ stage.config.demandScale }} · правил {{ stage.config.maxAutoRulesPerStore }}
            </div>
          </div>
          <div
            v-if="index < stages.length - 1"
            class="track__line"
            :class="{ 'is-reached': stages[index + 1].reached }"
          ></div>
        </template>
      </div>
    </section>

    <div class="grid grid--4">
      <MetricCard
        label="Текущий этап"
        :value="store.stageConfig.label"
        :note="`аренда ${money(store.stageConfig.dailyRent)}/день`"
        tone="gold"
        icon="store"
        hint="Формат вашего бизнеса: ларёк, магазин, супермаркет или торговая сеть. Чем выше этап, тем больше спрос, товаров на полках и точек в сети."
      />
      <MetricCard
        label="Следующий этап"
        :value="progression.nextStage ? STAGE_CONFIG[progression.nextStage].label : '—'"
        :note="progression.nextStage ? `стоимость перехода ${money(progression.cost)}` : 'всё пройдено'"
        icon="play"
        hint="Куда вы растите. Переход платный и выполняется только когда закрыты все условия ниже — выручка, число продаж, деньги в кассе."
      />
      <MetricCard
        label="Условий выполнено"
        :value="`${progression.criteria.filter((c) => c.met).length} / ${progression.criteria.length}`"
        :tone="progression.canPerform ? 'good' : 'warn'"
        icon="check"
        hint="Сколько условий перехода выполнено. Пока не закрыты все, кнопка повышения этапа недоступна."
      />
      <MetricCard
        label="Точек в сети"
        :value="String(store.state.stores.length)"
        :note="`касса ${money(store.networkCash)}`"
        icon="store"
        hint="Сколько магазинов у вас сейчас. Начиная с супермаркета можно открывать новые точки — каждая приносит свой поток покупателей."
      />
    </div>

    <div class="grid grid--2">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">
            {{ progression.nextStage ? `До этапа «${STAGE_CONFIG[progression.nextStage].label}»` : 'Этапы пройдены' }}
          </span>
        </div>

        <div v-if="progression.description" class="note note--info mb-1">
          <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
          <span>{{ progression.description }}</span>
        </div>

        <div v-if="progression.criteria.length > 0">
          <div v-for="c in progression.criteria" :key="c.key" class="criterion">
            <div class="criterion__label">
              <span
                class="criterion__tick"
                :class="c.met ? 'good' : 'faint'"
                v-html="iconSvg(c.met ? 'check' : 'circle')"
                aria-hidden="true"
              />
              {{ c.label }}
            </div>
            <div class="criterion__value" :class="c.met ? 'good' : ''">
              {{ formatCriterionValue(c.key, c.current) }} / {{ formatCriterionValue(c.key, c.required) }}
            </div>
            <div class="criterion__bar">
              <div class="bar">
                <div
                  class="bar__fill"
                  :class="criterionTone(c.met)"
                  :style="{ width: criterionProgress(c.current, c.required) + '%' }"
                ></div>
              </div>
            </div>
            <div v-if="!c.met" class="faint" style="font-size: 11.5px; grid-column: 1 / -1">
              {{ c.hint }}
            </div>
          </div>
        </div>
        <div v-else class="table-empty">
          Вышли на максимальный этап — дальше только расширять сеть и оптимизировать.
        </div>

        <div class="hr mt-1"></div>

        <div v-if="progression.blockers.length > 0" class="stack">
          <div v-for="b in progression.blockers" :key="b" class="note note--warn">
            <span class="note__icon" v-html="iconSvg('alert')" aria-hidden="true" /><span>{{ b }}</span>
          </div>
        </div>

        <div v-if="progression.unlocks.length > 0" class="stack mt-1">
          <div v-for="u in progression.unlocks" :key="u" class="note note--good">
            <span class="note__icon" v-html="iconSvg('box')" aria-hidden="true" /><span>Откроется: {{ u }}</span>
          </div>
        </div>

        <button
          class="btn btn--block mt-2"
          :class="progression.canPerform ? (canOpen ? 'btn--good' : 'btn--primary') : ''"
          :disabled="!progression.canPerform"
          @click="canOpen ? store.openBranch() : store.upgradeStage()"
        >
          {{ upgradeLabel }}
          <template v-if="progression.canPerform && progression.cost > 0">
            за {{ money(progression.cost) }}
          </template>
        </button>

        <div v-if="canOpen && progression.transferAmount > 0" class="note note--info mt-1">
          <span class="note__icon" v-html="iconSvg('coin')" aria-hidden="true" />
          <span>
            {{ money(progression.transferAmount) }} переводятся с кассы основной точки
            на открытие новой; стартовый капитал новой точки —
            {{ money(progression.cost - progression.transferAmount) }}.
          </span>
        </div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Что даёт каждый этап</span>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Этап</th>
                <th class="num">Аренда/день</th>
                <th class="num">Спрос ×</th>
                <th class="num">Товаров</th>
                <th class="num">Правил</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="stage in stages"
                :key="stage.key"
                :class="{ 'is-current-row': stage.current }"
              >
                <td>
                  <span v-if="stage.reached" class="cell-name good">
                    <span class="cell-name__tick" v-html="iconSvg('check')" aria-hidden="true" />
                  </span>
                  {{ stage.config.label }}
                </td>
                <td class="num">{{ money(stage.config.dailyRent) }}</td>
                <td class="num">{{ decimal(stage.config.demandScale, 1) }}</td>
                <td class="num dim">
                  {{ store.catalogue.filter((p) => p.availableFromStage === stage.key).length }} новых
                </td>
                <td class="num dim">{{ stage.config.maxAutoRulesPerStore }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="note note--info mt-1">
          <span class="note__icon" v-html="iconSvg('target')" aria-hidden="true" />
          <span>
            Товары открываются постепенно: на текущем этапе доступно
            {{ store.catalogue.length }} позиций, ещё
            {{ store.lockedCatalogue.length }} появятся позже.
          </span>
        </div>
      </section>
    </div>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">История решений по развитию</span>
      </div>
      <div class="stack" v-if="store.state.operations.filter((o) => o.type === 'stage_upgrade' || o.type === 'opening').length > 0">
        <div
          v-for="op in store.state.operations.filter((o) => o.type === 'stage_upgrade' || o.type === 'opening')"
          :key="op.id"
          class="list__item"
        >
          <span class="pill pill--gold">{{ dayLabel(op.gameDay) }}</span>
          <span>
            <strong>{{ op.type === 'opening' ? 'Открыта новая точка' : 'Повышение этапа' }}</strong>
            — {{ op.note ?? money(op.amount) }}
          </span>
          <span class="panel__spacer"></span>
          <span class="num strong">{{ money(op.amount) }}</span>
        </div>
      </div>
      <div v-else class="table-empty">
        Пока ни одного перехода не было. Выполняйте условия и повышайте этап.
      </div>
    </section>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Личные деньги владельца</span>
        <span class="panel__hint">Не путать с кассой бизнеса</span>
      </div>
      <div class="grid grid--3">
        <MetricCard label="Начальный капитал" :value="money(wallet.initialBalance)" icon="coin" />
        <MetricCard label="Доступно сейчас" :value="money(wallet.currentBalance)" tone="gold" icon="wallet" />
        <MetricCard
          label="Внесено в бизнес"
          :value="money(wallet.totalDeposited)"
          :note="`снято обратно ${money(wallet.totalWithdrawn)}`"
          icon="coin"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.track {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  overflow-x: auto;
  padding: 4px 0;
}

.track__step {
  flex: 1;
  min-width: 130px;
  text-align: center;
  opacity: 0.5;
}

.track__step.is-reached { opacity: 1; }

.track__step.is-current .track__dot {
  background: var(--accent);
  border-color: var(--accent);
  color: #06121f;
  box-shadow: 0 0 0 4px rgba(77, 163, 255, 0.2);
}

.track__dot {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2px solid var(--line);
  background: var(--panel-2);
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0 auto 6px;
  font-weight: 600;
  font-size: 13px;
}

.track__step.is-reached .track__dot {
  border-color: var(--good);
  color: var(--good);
}

.track__label { font-weight: 600; font-size: 13px; }

.track__meta {
  font-size: 11px;
  color: var(--text-faint);
  margin-top: 3px;
  line-height: 1.4;
}

.track__line {
  flex: 0 0 26px;
  height: 2px;
  background: var(--line);
  margin-top: 14px;
  border-radius: 2px;
}

.track__line.is-reached { background: var(--good); }

tr.is-current-row { background: rgba(77, 163, 255, 0.08); }
tr.is-current-row td:first-child { font-weight: 600; }

@media (max-width: 700px) {
  .track { flex-direction: column; align-items: stretch; }
  .track__step { display: flex; align-items: center; gap: 10px; text-align: left; }
  .track__dot { margin: 0; }
  .track__line { display: none; }
}
</style>