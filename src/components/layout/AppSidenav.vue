<script setup lang="ts">
import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import type { ScreenId } from '../../stores/game';
import { iconSvg } from '../../assets/art.js';

const store = useGameStore();

interface NavItem {
  id: ScreenId;
  label: string;
  /** Key into ICON_ART, not an emoji: icons must be consistent across platforms. */
  icon: string;
  /** Shown on hover to explain what the screen is for. */
  hint: string;
  badge?: string;
  badgeTone?: 'good' | 'bad' | '';
}

const items = computed<NavItem[]>(() => {
  const list: NavItem[] = [
    { id: 'dashboard', label: 'Обзор', icon: 'cart', hint: 'Текущее состояние бизнеса и сцена магазина' },
    { id: 'inventory', label: 'Склад', icon: 'box', hint: 'Остатки, закупка и распродажа товара' },
    { id: 'operations', label: 'Операции', icon: 'coin', hint: 'Журнал всех движений денег и товара' },
    { id: 'finance', label: 'Финансы', icon: 'coin', hint: 'Выручка, расходы и прибыль по периодам' },
    { id: 'automation', label: 'Автоматизация', icon: 'guard', hint: 'Правила автозакупок товара' },
    { id: 'staff', label: 'Сотрудники', icon: 'users', hint: 'Наём продавца и товароведа: с этапа «Магазин»' },
    { id: 'adaptation', label: 'Адаптация', icon: 'target', hint: 'Как игра учится на вашем спросе' },
    { id: 'progression', label: 'Развитие', icon: 'target', hint: 'Этапы, критерии перехода и охрана' },
    { id: 'reconcile', label: 'Сверка', icon: 'guard', hint: 'Сходятся ли касса, склад и кошелёк' },
    { id: 'goal', label: 'Цель', icon: 'trophy', hint: 'Прогресс к победе и итог забега' },
    { id: 'tutorial', label: 'Обучение', icon: 'box', hint: 'Правила игры и частые ошибки' },
    { id: 'settings', label: 'Настройки', icon: 'clock', hint: 'Скорость игры и таймер' },
  ];

  if (store.readyRules.length > 0) {
    const idx = list.findIndex((i) => i.id === 'automation');
    list[idx] = { ...list[idx], badge: String(store.readyRules.length), badgeTone: 'good' };
  }

  if (!store.validation.valid) {
    const idx = list.findIndex((i) => i.id === 'reconcile');
    list[idx] = {
      ...list[idx],
      badge: String(store.validation.issues.length),
      badgeTone: 'bad',
    };
  }

  if (store.progression.canPerform) {
    const idx = list.findIndex((i) => i.id === 'progression');
    list[idx] = { ...list[idx], badge: '!', badgeTone: 'good' };
  }

  return list;
});

/** Once the goal is met the finish card is highlighted, so it is never buried. */
const goalWon = computed(() => store.goal.won);
</script>

<template>
  <nav class="sidenav">
    <button
      v-for="item in items"
      :key="item.id"
      class="sidenav__item"
      :class="{ 'is-active': store.activeScreen === item.id, 'is-goal-won': item.id === 'goal' && goalWon }"
      :title="item.hint"
      @click="store.goTo(item.id)"
    >
      <span class="sidenav__icon" v-html="iconSvg(item.icon)" aria-hidden="true" />
      <span>{{ item.label }}</span>
      <span
        v-if="item.badge"
        class="sidenav__badge"
        :class="{ 'is-good': item.badgeTone === 'good' }"
      >{{ item.badge }}</span>
    </button>

    <div class="sidenav__spacer"></div>

    <div class="sidenav__footer">
      <div class="sidenav__stores">
        <div class="sidenav__stores-title">Точки</div>
        <button
          v-for="s in store.state.stores"
          :key="s.id"
          class="sidenav__store"
          :class="{ 'is-active': store.currentStore?.id === s.id }"
          :title="s.status === 'closed' ? 'Приостановлен: не хватило на аренду' : 'Показать эту точку'"
          @click="store.selectStore(s.id)"
        >
          <span class="sidenav__store-dot" :class="{ 'is-closed': s.status === 'closed' }"></span>
          <span class="sidenav__store-name">{{ s.name }}</span>
        </button>
      </div>

      <button
        class="btn btn--sm btn--block"
        title="Открыть главное меню — игра автоматически встанет на паузу"
        @click="store.openMenu()"
      >
        В главное меню
      </button>
    </div>
  </nav>
</template>

<style scoped>
.sidenav__icon {
  display: inline-flex;
  width: 16px;
  height: 16px;
  flex: none;
  line-height: 0;
}

.sidenav__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.sidenav__item {
  cursor: pointer;
}

.sidenav__item.is-goal-won .sidenav__icon :deep(svg) {
  filter: drop-shadow(0 0 4px rgba(242, 193, 78, 0.7));
}

.sidenav__item.is-goal-won {
  color: var(--gold);
}

.sidenav__footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
}

.sidenav__stores-title {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--text-faint);
  margin-bottom: 5px;
}

.sidenav__store {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  padding: 5px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-dim);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
}

.sidenav__store:hover { background: var(--panel); color: var(--text); }
.sidenav__store.is-active { background: var(--panel-2); color: var(--text); }

.sidenav__store-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--good);
  flex-shrink: 0;
}

.sidenav__store-dot.is-closed { background: var(--bad); }

.sidenav__store-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 900px) {
  .sidenav__footer {
    flex-direction: row;
    align-items: center;
    border-top: 0;
    padding-top: 0;
    gap: 8px;
  }
  .sidenav__stores { display: flex; gap: 6px; align-items: center; }
  .sidenav__stores-title { display: none; }
  .sidenav__store { white-space: nowrap; }
}
</style>