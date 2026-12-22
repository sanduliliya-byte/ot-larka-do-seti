<script setup lang="ts">
// How to play. Written for a first-time player: what the loop is, what the numbers
// mean, and which mistakes cost the most. Kept as static content on purpose — it
// describes the rules, so it must not change with the game state.
import { useGameStore } from '../../stores/game';
import {
  AVG_BASKET_UNITS,
  DEFAULT_UNDERAGE_CLOSE_DAYS,
  GOAL_NET_WORTH,
  REPUTATION,
  STAFF_CONFIG,
  STAGE_CONFIG,
  STAGE_ORDER,
  UNDERAGE_FINE,
} from '../../domain/schema.js';

const store = useGameStore();
const money = new Intl.NumberFormat('ru-RU');

const stages = STAGE_ORDER.map((key) => ({ key, cfg: STAGE_CONFIG[key] }));
</script>

<template>
  <section class="screen">
    <header class="screen__head">
      <h1>Как играть</h1>
      <p class="screen__sub">
        Коротко о главном. Остальное можно посмотреть по экранам — но эти правила
        определяют, пройдёте вы игру или нет.
      </p>
    </header>

    <div class="panel">
      <h2 class="panel__title">Суть</h2>
      <p class="panel__text">
        Вы владеете ларьком. Люди заходят и <b>покупают сами</b> — ваша работа не
        продавать, а <b>успевать докупать товар</b>. Пустая полка — это упущенная
        выручка, а перекупленный товар — это деньги, лежащие мёртвым грузом и
        оплачивающие электричество.
      </p>
      <p class="panel__text">
        Время идёт само: один игровой час = заданное вами реальное время, день —
        24 часа. В конце дня списываются аренда, электричество и зарплата охраны.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Покупатели и репутация</h2>
      <p class="panel__text">
        Люди приходят разного вида: мужчины и женщины, дети, старики, бомжи и
        алкаши. Дети не ходят ночью. У каждого своя корзина, но правила одни:
        <b>если нужного товара нет на полке, покупатель уходит ни с чем</b>.
      </p>
      <p class="panel__text">
        Каждый такой уход снижает репутацию магазина на
        {{ REPUTATION.lossPerTurnedAway }}. Дней без потерь репутация возвращается
        на {{ REPUTATION.gainPerCleanDay }} (с продавцом — на
        {{ REPUTATION.gainPerCleanDay + REPUTATION.gainPerSellerBonus }}).
      </p>
      <p class="panel__hint">
        Репутация решает, сколько людей придёт: при нуле поток падает до
        {{ Math.round(REPUTATION.minTrafficFactor * 100) }}% обычного. Полки — это
        не только выручка, но и очередь.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Цель</h2>
      <p class="panel__text">
        Дойти до статуса <b>«Торговая сеть»</b> и накопить
        <b>{{ money.format(GOAL_NET_WORTH) }} ₽</b> чистых активов.
      </p>
      <p class="panel__hint">
        Активы = деньги в кассах + товар на полках (по себестоимости) + личный кошелёк.
        Ограничения по дням нет: игра запишет, за сколько дней вы это сделали, и
        позволит продолжать.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Игровой цикл</h2>
      <ol class="steps">
        <li>
          <b>Смотрите на дефицит.</b> На экране «Склад» есть колонка ожидаемого спроса
          и «дней запаса». Если запас меньше двух дней — пора закупаться.
        </li>
        <li>
          <b>Закупайте товар.</b> Деньги списываются сразу, товар появляется на полке.
          Если в кассе не хватает — заказ отклоняется целиком, ничего не спишется.
        </li>
        <li>
          <b>Ждите продаж.</b> Покупатели приходят волнами: ночью почти никого,
          вечером пик. Каждый визит — отдельная операция в журнале.
        </li>
        <li>
          <b>Платите расходы.</b> Аренда списывается первой и единственная может
          закрыть магазин. Электричество зависит от того, сколько товара стоит на полке.
        </li>
        <li>
          <b>Растите.</b> Набрав нужную выручку, открывайте следующий этап — полка
          расширится, спрос вырастет, появятся новые товары.
        </li>
      </ol>
    </div>

    <div class="panel">
      <h2 class="panel__title">Этапы</h2>
      <div class="stages">
        <div v-for="s in stages" :key="s.key" class="stage">
          <div class="stage__name">{{ s.cfg.label }}</div>
          <div class="stage__row">
            <span>Спрос ×{{ s.cfg.demandScale }}</span>
            <span>Аренда {{ money.format(s.cfg.dailyRent) }}/дн</span>
          </div>
          <div class="stage__row">
            <span>Товаров: до {{ s.cfg.productSlots }}</span>
            <span>
              Кражи:
              {{ s.cfg.theftRate === 0 ? 'нет' : `${Math.round(s.cfg.theftRate * 100)}%` }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <div class="panel">
      <h2 class="panel__title">Кражи и охрана</h2>
      <p class="panel__text">
        В ларьке краж нет. В магазине теряется около
        {{ Math.round(STAGE_CONFIG.shop.theftRate * 100) }}% товара, в супермаркете —
        {{ Math.round(STAGE_CONFIG.supermarket.theftRate * 100) }}%, в сети —
        {{ Math.round(STAGE_CONFIG.chain.theftRate * 100) }}%.
      </p>
      <p class="panel__text">
        Охрану можно нанять на этапе «Магазин» и дороже. Она убирает
        {{ Math.round(STAGE_CONFIG.supermarket.securityReduction * 100) }}–{{
          Math.round(STAGE_CONFIG.chain.securityReduction * 100)
        }}% краж за фиксированную плату в день. Считайте: если кражи стоят дешевле
        зарплаты — охрана не нужна.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Алкоголь, табак и закон (режим 18+)</h2>
      <p class="panel__text">
        Если вы подтвердили 18+, на полке появляются пиво, сигареты, водка и вино.
        <b>Продавать их ребёнку нельзя.</b> Без продавца ребёнок может попросить
        взрослый товар — и тогда прилетает штраф
        {{ money.format(UNDERAGE_FINE) }} ₽, а магазин закрывается на
        {{ DEFAULT_UNDERAGE_CLOSE_DAYS }} дня.
      </p>
      <p class="panel__hint">
        Число дней закрытия настраивается в «Настройках» (1–14). В дни закрытия
        аренда, электричество и зарплаты не списываются. Найм продавца
        ({{ money.format(STAFF_CONFIG.seller.hireCost) }} ₽ разово,
        {{ money.format(STAFF_CONFIG.seller.wage.shop) }} ₽/день) проверяет возраст и
        полностью снимает риск штрафа.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Сотрудники</h2>
      <p class="panel__text">
        На ларьке всё делаете вы сами: и продаёте, и выкладываете товар. С этапа
        «Магазин» можно нанять помощников на экран «Сотрудники».
      </p>
      <ul class="tips">
        <li>
          <b>{{ STAFF_CONFIG.seller.label }}</b> — не даёт продать взрослый товар
          ребёнку и ускоряет восстановление репутации.
        </li>
        <li>
          <b>{{ STAFF_CONFIG.buyer.label }}</b> — вечером сам докупает товар, которого
          осталось меньше двух дней спроса, до трёх дней.
        </li>
      </ul>
      <p class="panel__hint">
        Найм платится один раз, зарплата списывается каждый день вместе с арендой.
        Товаровед работает и тогда, когда автоматизация выключена — это два разных
        механизма.
      </p>
    </div>

    <div class="panel">
      <h2 class="panel__title">Что обычно портит игру</h2>
      <ul class="mistakes">
        <li>
          <b>Забывать про электричество.</b> Оно растёт вместе с остатками. Закупились
          втриши — часть прибыли уйдёт в розетку.
        </li>
        <li>
          <b>Снимать все деньги.</b> Аренда платится из кассы. Пустая касса в конце
          дня = закрытый магазин.
        </li>
        <li>
          <b>Игнорировать адаптацию.</b> Игра учится на вашем спросе. Товар, который
          плохо продаётся, получит понижающий коэффициент — не закупайте его по
          старой привычке.
        </li>
        <li>
          <b>Одну точку навсегда.</b> Прогресс требует открытия новых точек, а не
          бесконечного разгона одной.
        </li>
      </ul>
    </div>

    <div class="panel">
      <h2 class="panel__title">Полезное</h2>
      <ul class="tips">
        <li>
          <b>Автоматизация</b> (доступна с этапа «Магазин») сама докупает товар, когда
          он падает ниже порога. Ставьте её на ходовые позиции.
        </li>
        <li>
          <b>Симуляция</b> прокручивает несколько дней вперёд — удобно проверить
          гипотезу о ценах и закупках.
        </li>
        <li>
          <b>Распродажа остатков</b> возвращает половину себестоимости. Это спасение
          из тупика, а не стратегия.
        </li>
        <li>
          <b>Сверка</b> показывает, сходится ли касса, склад и кошелёк. Если там
          ошибка — это баг, а не ваша экономика.
        </li>
        <li>
          <b>Крупный шрифт</b> — в «Настройках» есть масштаб интерфейса от 50 % до
          300 %. Кнопка «Меню» вверху ставит игру на паузу.
        </li>
      </ul>
      <p class="panel__hint">
        В одной корзине в среднем {{ AVG_BASKET_UNITS }} товара, поэтому число
        покупателей на сцене — это примерная оценка, а не точный счёт.
      </p>
    </div>

    <div class="row">
      <button type="button" class="btn btn--primary" @click="store.enterGame()">
        Понятно, играем →
      </button>
      <button type="button" class="btn" @click="store.openMenu()">← В главное меню</button>
    </div>
  </section>
</template>

<style scoped>
.steps,
.mistakes,
.tips {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text);
}

.steps li::marker { color: var(--accent); font-weight: 700; }
.mistakes li::marker { color: var(--bad); }
.tips li::marker { color: var(--good); }

.stages {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 8px;
}

.stage {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  background: var(--panel-2);
  border: 1px solid var(--line);
  border-radius: 9px;
}

.stage__name {
  font-size: 13px;
  font-weight: 700;
  color: var(--accent);
}

.stage__row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--text-dim);
}

.row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
</style>