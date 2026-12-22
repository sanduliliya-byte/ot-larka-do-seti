<script setup lang="ts">
import { computed } from 'vue';
import { iconSvg } from '../../assets/art.js';
import { useGameStore } from '../../stores/game';
import MetricCard from '../ui/MetricCard.vue';
import { money, num } from '../../utils/format';

const store = useGameStore();

const result = computed(() => store.reconciliation);
const validation = computed(() => store.validation);

const statusTone = computed(() => {
  if (!result.value) return '';
  if (result.value.reconciled === null) return 'warn';
  return result.value.allZero ? 'good' : 'bad';
});

const statusLabel = computed(() => {
  if (!result.value) return '—';
  if (result.value.reconciled === null) return 'Требуется период';
  return result.value.allZero ? 'Всё сходится' : 'Есть расхождения';
});

const stockDiffs = computed(() => {
  const out: Array<{ storeName: string; productName: string; diff: number }> = [];
  for (const s of result.value?.stores ?? []) {
    for (const [productId, diff] of Object.entries(s.stockDifferences)) {
      if (diff === 0) continue;
      out.push({
        storeName: s.storeName,
        productName: store.catalogue.find((p) => p.id === productId)?.name ?? productId,
        diff,
      });
    }
  }
  return out;
});

const valueDiffs = computed(() => {
  const out: Array<{ storeName: string; productName: string; diff: number }> = [];
  for (const s of result.value?.stores ?? []) {
    for (const [productId, diff] of Object.entries(s.inventoryValueDifferences)) {
      if (diff === 0) continue;
      out.push({
        storeName: s.storeName,
        productName: store.catalogue.find((p) => p.id === productId)?.name ?? productId,
        diff,
      });
    }
  }
  return out;
});

const allClean = computed(
  () => validation.value.valid && result.value?.allZero === true,
);
</script>

<template>
  <div class="page">
    <div class="page__head">
      <div class="page__head-text">
        <h1 class="page__title">Сверка и контроль целостности</h1>
        <p class="page__subtitle">
          Четыре канала сверяются независимо: касса, остатки в натуре, стоимость остатков
          и кошелёк владельца. Расхождение — это баг, а не «округление».
        </p>
      </div>
      <span class="pill" :class="statusTone === 'good' ? 'pill--good' : statusTone === 'bad' ? 'pill--bad' : 'pill--warn'">
        {{ statusLabel }}
      </span>
    </div>

    <div class="grid grid--4">
      <MetricCard
        label="Касса сети"
        :value="money(result?.actualWallet !== undefined ? store.networkCash : 0)"
        :note="`ожидалось ${money(result?.expectedWallet ?? 0)}`"
        :tone="(result?.walletDifference ?? 0) === 0 ? 'good' : 'bad'"
        icon="coin"
        hint="Сверка денег: сколько касса обязана быть по всем операциям журнала и сколько денег реально в кассах. Расхождение означает ошибку в учёте."
      />
      <MetricCard
        label="Остатки в натуре"
        :value="num(store.networkStock)"
        :note="`позиций с расхождением: ${stockDiffs.length}`"
        :tone="stockDiffs.length === 0 ? 'good' : 'bad'"
        icon="box"
        hint="Сверка количества: сколько единиц товара должно быть на полках по закупкам и продажам, и сколько лежит фактически."
      />
      <MetricCard
        label="Стоимость остатков"
        :value="money(store.networkInventory)"
        :note="`позиций с расхождением: ${valueDiffs.length}`"
        :tone="valueDiffs.length === 0 ? 'good' : 'bad'"
        icon="doc"
        hint="Сверка денег в товаре: сумма себестоимости по методу средней цены против того, что журнал записал как списание при продаже."
      />
      <MetricCard
        label="Кошелёк владельца"
        :value="money(store.wallet.currentBalance)"
        :note="store.wallet.invariantHolds ? 'инвариант выполняется' : 'инвариант нарушен'"
        :tone="store.wallet.invariantHolds ? 'good' : 'bad'"
        icon="wallet"
        hint="Личный кошелёк: снятые и внесённые деньги владельца. Проверка: кошелёк = начальный капитал + внесено − снято."
      />
    </div>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Проверка схемы журнала</span>
        <span class="panel__spacer"></span>
        <span class="panel__hint">операций проверено: {{ num(result?.operationsChecked ?? 0) }}</span>
      </div>

      <div v-if="validation.valid" class="note note--good">
        <span class="note__icon" v-html="iconSvg('check')" aria-hidden="true" />
        <span>
          Внутренняя согласованность в порядке: суммы строк совпадают с итогами операций,
          деньги и остатки меняются только проводимыми записями.
        </span>
      </div>

      <div v-else class="stack">
        <div v-for="(err, i) in validation.issues" :key="i" class="note" :class="err.severity === 'error' ? 'note--bad' : 'note--warn'">
          <span class="note__icon" v-html="iconSvg(err.severity === 'error' ? 'cross' : 'alert')" aria-hidden="true" />
          <span>
            <code class="mono">{{ err.code }}</code>
            <span v-if="err.operationId" class="faint"> · операция {{ err.operationId }}</span>
            <div>{{ err.message }}</div>
          </span>
        </div>
      </div>
    </section>

    <div class="grid grid--2">
      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Сверка по магазинам</span>
        </div>
        <div class="table-wrap" v-if="result && result.stores.length > 0">
          <table>
            <thead>
              <tr>
                <th>Точка</th>
                <th class="num">Ожидаемая касса</th>
                <th class="num">Фактическая</th>
                <th class="num">Расхождение</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in result.stores" :key="s.storeId">
                <td>
                  <span class="strong">{{ s.storeName }}</span>
                  <span v-if="!s.zero" class="pill pill--bad" style="margin-left: 6px">расхождение</span>
                </td>
                <td class="num dim">{{ money(s.expectedCash) }}</td>
                <td class="num">{{ money(s.actualCash) }}</td>
                <td class="num" :class="s.cashDifference === 0 ? 'good' : 'bad strong'">
                  {{ s.cashDifference === 0 ? '0 ₽' : money(s.cashDifference) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="totals-row">
                <td class="strong">Итого</td>
                <td class="num strong">{{ money(store.networkCash) }}</td>
                <td class="num strong">{{ money(store.networkCash) }}</td>
                <td class="num" :class="(result?.walletDifference ?? 0) === 0 ? 'good' : 'bad'">
                  {{ money(result?.walletDifference ?? 0) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div v-else class="table-empty">Нет данных для сверки</div>
      </section>

      <section class="panel">
        <div class="panel__head">
          <span class="panel__title">Кошелёк владельца</span>
        </div>
        <div class="stack">
          <div class="list__item">
            <span class="pill">начало</span>
            <span>Начальный капитал: <strong>{{ money(store.wallet.initialBalance) }}</strong></span>
          </div>
          <div class="list__item">
            <span class="pill">+</span>
            <span>Снято из кассы: <strong>{{ money(store.wallet.totalWithdrawn) }}</strong></span>
          </div>
          <div class="list__item">
            <span class="pill">−</span>
            <span>Внесено личных денег: <strong>{{ money(store.wallet.totalDeposited) }}</strong></span>
          </div>
          <div class="hr"></div>
          <div class="list__item" :class="store.wallet.invariantHolds ? '' : 'is-rejected'">
            <span class="pill" :class="store.wallet.invariantHolds ? 'pill--good' : 'pill--bad'">=</span>
            <span>
              Ожидается <strong>{{ money(store.wallet.initialBalance + store.wallet.totalWithdrawn - store.wallet.totalDeposited) }}</strong>,
              фактически <strong>{{ money(store.wallet.currentBalance) }}</strong>
            </span>
          </div>
        </div>
      </section>
    </div>

    <section class="panel" v-if="stockDiffs.length > 0 || valueDiffs.length > 0">
      <div class="panel__head">
        <span class="panel__title">Детализация расхождений</span>
      </div>
      <div class="stack">
        <div v-for="(d, i) in stockDiffs" :key="`s${i}`" class="note note--bad">
          <span class="note__icon" v-html="iconSvg('box')" aria-hidden="true" />
          <span>
            {{ d.storeName }} · {{ d.productName }}: расхождение
            <strong>{{ d.diff }} шт</strong>
          </span>
        </div>
        <div v-for="(d, i) in valueDiffs" :key="`v${i}`" class="note note--bad">
          <span class="note__icon" v-html="iconSvg('doc')" aria-hidden="true" />
          <span>
            {{ d.storeName }} · {{ d.productName }}: расхождение стоимости
            <strong>{{ money(d.diff) }}</strong>
          </span>
        </div>
      </div>
    </section>

    <section class="panel" v-else-if="allClean">
      <div class="note note--good">
        <span class="note__icon" v-html="iconSvg('check')" aria-hidden="true" />
        <span>
          Расхождений нет ни по одному из четырёх каналов. Журнал можно считать
          достоверной историей бизнеса.
        </span>
      </div>
    </section>

    <section class="panel">
      <div class="panel__head">
        <span class="panel__title">Ограничения первой версии</span>
      </div>
      <div class="stack">
        <div class="note note--warn">
          <span class="note__icon" v-html="iconSvg('alert')" aria-hidden="true" />
          <span>
            Сверка за закрытые периоды недоступна: в первой версии не хранятся
            исторические снимки остатков. Проверка работает по всему журналу целиком.
          </span>
        </div>
        <div class="note note--info">
          <span class="note__icon" v-html="iconSvg('info')" aria-hidden="true" />
          <span>
            Проведённые операции неизменяемы. Если ошибка всё же обнаружена, она
            исправляется отдельной корректирующей операцией, а не правкой задним числом.
          </span>
        </div>
        <div class="note note--info">
          <span class="note__icon" v-html="iconSvg('doc')" aria-hidden="true" />
          <span>
            Прогресс хранится локально в IndexedDB и переживает перезагрузку страницы.
            Статус сохранения виден в верхней панели.
          </span>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
tfoot .totals-row td {
  background: var(--panel-2);
  border-top: 2px solid var(--line);
}
</style>