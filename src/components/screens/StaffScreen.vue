<script setup lang="ts">
// Staff screen. A kiosk is run by the owner alone; from the grocery store up the
// player can hire a seller (checks ages, keeps customers happy) and a buyer (restocks
// every evening). Every number comes from the domain via staffList/staffWages.
import { computed } from 'vue';
import { useGameStore } from '../../stores/game';
import { iconSvg } from '../../assets/art.js';
import { money } from '../../utils/format';
import { STAFF_CONFIG } from '../../domain/schema.js';
import type { StaffRole } from '../../domain/types.js';

const store = useGameStore();

const currentStore = computed(() => store.currentStore);
const list = computed(() => store.staffList);

function roleIcon(role: StaffRole): string {
  return role === 'seller' ? 'seller' : 'buyer';
}

async function toggle(role: StaffRole, hired: boolean): Promise<void> {
  await store.setStaff(role, !hired);
}
</script>

<template>
  <div class="page" v-if="currentStore">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Сотрудники</h1>
        <p class="page__subtitle">
          Точка «{{ currentStore.name }}» · этап «{{ store.stageConfig.label }}»
        </p>
      </div>
    </div>

    <div v-if="!store.hiringAvailable" class="note note--info">
      <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
      <div>
        <strong>На этапе ларька всё делаете вы сами:</strong> продаёте, выкладываете товар
        и следите за порядком. Нанимать сотрудников можно будет с этапа «Магазин».
      </div>
    </div>

    <div class="grid grid--2">
      <section
        v-for="item in list"
        :key="item.role"
        class="panel staff"
        :class="{ 'staff--hired': item.hired, 'staff--locked': !item.available }"
      >
        <div class="panel__head">
          <span class="staff__icon" v-html="iconSvg(roleIcon(item.role))" aria-hidden="true" />
          <span class="panel__title">{{ item.label }}</span>
          <span class="panel__spacer"></span>
          <span v-if="item.hired" class="pill pill--good">Нанят</span>
          <span v-else class="pill">Свободен</span>
        </div>

        <p class="panel__text">{{ item.description }}</p>

        <div class="staff__numbers">
          <div>
            <span class="staff__num-label">Найм</span>
            <span class="staff__num-value">{{ money(item.hireCost) }}</span>
          </div>
          <div>
            <span class="staff__num-label">Зарплата</span>
            <span class="staff__num-value">
              {{ item.available ? `${money(item.wage)} / день` : 'с этапа «Магазин»' }}
            </span>
          </div>
        </div>

        <button
          type="button"
          class="btn btn--block"
          :class="item.hired ? 'btn--danger' : 'btn--primary'"
          :disabled="!item.available"
          :title="
            !item.available
              ? 'Найм откроется с этапа «Магазин»'
              : item.hired
                ? 'Уволить сотрудника: зарплата больше не списывается'
                : `Нанять за ${money(item.hireCost)}, зарплата ${money(item.wage)}/день`
          "
          @click="toggle(item.role, item.hired)"
        >
          {{ item.hired ? 'Уволить' : 'Нанять' }}
        </button>
      </section>
    </div>

    <div class="panel">
      <div class="panel__head">
        <span class="panel__title">Расходы на персонал</span>
      </div>
      <p class="panel__hint">
        Зарплата списывается каждый игровой день вместе с арендой и электричеством.
        Сейчас на этой точке:
        <strong>{{ money(store.staffWages) }}</strong> / день.
      </p>
      <p class="panel__hint">
        Найм стоит один раз при приёме на работу ({{ money(STAFF_CONFIG.seller.hireCost) }} ₽
        и {{ money(STAFF_CONFIG.buyer.hireCost) }} ₽ соответственно), увольнение бесплатно.
      </p>
    </div>
  </div>

  <div v-else class="page"><div class="panel"><h2>Нет точки</h2></div></div>
</template>

<style scoped>
.staff {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.staff--hired {
  border-color: rgba(142, 208, 138, 0.45);
}

.staff--locked {
  opacity: 0.6;
}

.staff__icon {
  display: inline-flex;
  width: 24px;
  height: 24px;
  flex: none;
  line-height: 0;
}

.staff__icon :deep(svg) {
  width: 100%;
  height: 100%;
}

.staff__numbers {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  padding: 10px 12px;
  background: var(--panel-2);
  border-radius: var(--radius-sm);
}

.staff__num-label {
  display: block;
  font-size: 11px;
  color: var(--text-faint);
}

.staff__num-value {
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
