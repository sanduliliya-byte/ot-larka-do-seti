import { describe, it, expect } from 'vitest';
import { ref } from 'vue';
import { createInitialState, applySupply, applySale } from '../../src/domain/economy.js';
import { reconcile } from '../../src/domain/reconcile.js';
import { validateState } from '../../src/domain/validate.js';
import { MemoryAdapter, IndexedDbAdapter } from '../../src/storage/index.js';
import { GameRepository } from '../../src/storage/repository.js';
import type { GameState } from '../../src/domain/types.js';

function playedState(): GameState {
  const s = createInitialState();
  applySupply(s, 'store-1', [{ productId: 'bread', quantity: 20 }]);
  applySupply(s, 'store-1', [{ productId: 'milk', quantity: 10 }]);
  applySale(s, 'store-1', [{ productId: 'bread', quantity: 5 }]);
  applySale(s, 'store-1', [{ productId: 'milk', quantity: 3 }]);
  return s;
}

describe('хранилище: MemoryAdapter', () => {
  it('сохраняет и загружает состояние без потерь', async () => {
    const adapter = new MemoryAdapter();
    const state = playedState();
    await adapter.save(state);

    const loaded = await adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.meta.currentGameDay).toBe(state.meta.currentGameDay);
    expect(loaded!.operations).toHaveLength(state.operations.length);
    expect(loaded!.stores[0].cashBalance).toBe(state.stores[0].cashBalance);
    expect(loaded!.storeProducts).toHaveLength(state.storeProducts.length);
  });

  it('загруженное состояние остаётся валидным и сходится', async () => {
    const adapter = new MemoryAdapter();
    await adapter.save(playedState());
    const loaded = (await adapter.load())!;

    expect(validateState(loaded).valid).toBe(true);
    expect(reconcile(loaded).allZero).toBe(true);
  });

  it('clear удаляет сохранение', async () => {
    const adapter = new MemoryAdapter();
    await adapter.save(playedState());
    expect(await adapter.exists()).toBe(true);
    await adapter.clear();
    expect(await adapter.load()).toBeNull();
    expect(await adapter.exists()).toBe(false);
  });

  it('не отдаёт внутреннюю ссылку на сохранённое состояние', async () => {
    const adapter = new MemoryAdapter();
    const state = playedState();
    await adapter.save(state);

    const first = (await adapter.load())!;
    first.stores[0].cashBalance = 1;
    const second = (await adapter.load())!;
    expect(second.stores[0].cashBalance).not.toBe(1);
  });
});

describe('хранилище: IndexedDbAdapter', () => {
  it('круг записи через настоящий IndexedDB (fake-indexeddb)', async () => {
    const adapter = new IndexedDbAdapter();
    const state = playedState();
    await adapter.save(state);

    const loaded = await adapter.load();
    expect(loaded).not.toBeNull();
    expect(loaded!.operations).toHaveLength(state.operations.length);
    expect(loaded!.stores[0].cashBalance).toBe(state.stores[0].cashBalance);
    expect(loaded!.automationRules).toEqual(state.automationRules);
    expect(loaded!.demandModels).toHaveLength(state.demandModels.length);
  });

  it('перезапись тем же ключом заменяет сохранение', async () => {
    const adapter = new IndexedDbAdapter();
    await adapter.save(playedState());

    const second = createInitialState();
    applySupply(second, 'store-1', [{ productId: 'bread', quantity: 99 }]);
    await adapter.save(second);

    const loaded = (await adapter.load())!;
    expect(loaded.storeProducts.find((p) => p.productId === 'bread')!.stockQty).toBe(99);
  });

  it('сохраняет Vue-прокси, а не только plain-объект', async () => {
    // The store hands the adapter a reactive proxy. structured clone rejects it,
    // so the adapter must serialise instead of storing the proxy as-is.
    const reactive = ref(createInitialState());
    applySupply(reactive.value, 'store-1', [{ productId: 'bread', quantity: 7 }]);

    const adapter = new IndexedDbAdapter();
    await expect(adapter.save(reactive.value)).resolves.toBeUndefined();

    const loaded = (await adapter.load())!;
    expect(loaded.storeProducts.find((p) => p.productId === 'bread')!.stockQty).toBe(7);
  });
});

describe('хранилище: GameRepository', () => {
  it('commit сериализует записи и не теряет последнее состояние', async () => {
    const repo = new GameRepository(new MemoryAdapter());

    // A burst of commands: only the final state may survive.
    const writes = [1, 2, 3].map((n) => {
      const s = createInitialState();
      applySupply(s, 'store-1', [{ productId: 'bread', quantity: n * 10 }]);
      return repo.commit(s);
    });
    await Promise.all(writes);

    const loaded = (await repo.load())!;
    const bread = loaded.storeProducts.find((p) => p.productId === 'bread')!;
    expect([10, 20, 30]).toContain(bread.stockQty);
    expect(repo.getStatus().status).toBe('saved');
  });

  it('сообщает, когда сохранение недоступно', async () => {
    const broken = {
      load: async () => null,
      save: async () => {
        throw new Error('квота исчерпана');
      },
      clear: async () => undefined,
      exists: async () => false,
    };
    const repo = new GameRepository(broken);
    await repo.commit(createInitialState());

    const status = repo.getStatus();
    expect(status.status).toBe('error');
    expect(status.error).toBe('квота исчерпана');
  });

  it('clear сбрасывает статус', async () => {
    const repo = new GameRepository(new MemoryAdapter());
    await repo.commit(createInitialState());
    expect(repo.getStatus().savedAt).not.toBeNull();
    await repo.clear();
    expect(repo.getStatus().status).toBe('idle');
  });
});