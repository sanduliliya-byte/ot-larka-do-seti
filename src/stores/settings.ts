// Player-facing settings, kept apart from the save file on purpose.
//
// Settings are a property of the browser, not of the run: restarting the game should
// not reset how fast the clock ticks. They live in localStorage under their own key,
// so a corrupted or old save file can never take the player's preferences with it.

import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';

const STORAGE_KEY = 'kiosk-to-chain.settings.v1';

/** One in-game hour lasts at least this long. */
export const MIN_HOUR_MS = 10_000;
/** ...and at most this long. */
export const MAX_HOUR_MS = 600_000;

/** Interface scale for the visually impaired, in percent. */
export const MIN_UI_SCALE = 50;
export const MAX_UI_SCALE = 300;

/** Days a shop is shut after selling alcohol or tobacco to a child. */
export const MIN_UNDERAGE_CLOSE_DAYS = 1;
export const MAX_UNDERAGE_CLOSE_DAYS = 14;

export interface SpeedPreset {
  id: string;
  label: string;
  /** Milliseconds per in-game hour. */
  hourMs: number;
  hint: string;
}

export const SPEED_PRESETS: SpeedPreset[] = [
  { id: 'instant', label: 'Мгновенно', hourMs: 0, hint: 'День закрывается сразу, без ожидания' },
  { id: 'fast', label: 'Быстро', hourMs: 10_000, hint: '1 час = 10 секунд, день ≈ 4 минуты' },
  { id: 'normal', label: 'Обычно', hourMs: 60_000, hint: '1 час = 1 минута, день ≈ 24 минуты' },
  { id: 'slow', label: 'Медленно', hourMs: 300_000, hint: '1 час = 5 минут, день ≈ 2 часа' },
];

export interface SettingsShape {
  /** Milliseconds per in-game hour; 0 means the clock does not tick at all. */
  hourMs: number;
  /** Clock is stopped. Separate from hourMs so pausing is one flag, not a value. */
  paused: boolean;
  /** Show the tutorial screen on a fresh game. */
  showTutorialOnStart: boolean;
  /** Confirm before wiping the save. */
  confirmReset: boolean;
  /** Scale of the whole interface in percent: 50..300, 100 is normal size. */
  uiScale: number;
  /** Days a shop stays shut after an underage sale. */
  underageCloseDays: number;
}

const DEFAULTS: SettingsShape = {
  hourMs: 60_000,
  paused: false,
  showTutorialOnStart: true,
  confirmReset: true,
  uiScale: 100,
  underageCloseDays: 3,
};

function clampHourMs(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULTS.hourMs;
  if (v === 0) return 0;
  return Math.min(MAX_HOUR_MS, Math.max(MIN_HOUR_MS, Math.round(v)));
}

function clampUiScale(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULTS.uiScale;
  return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, Math.round(v)));
}

function clampUnderageDays(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULTS.underageCloseDays;
  return Math.min(
    MAX_UNDERAGE_CLOSE_DAYS,
    Math.max(MIN_UNDERAGE_CLOSE_DAYS, Math.round(v)),
  );
}

function readStored(): SettingsShape {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<SettingsShape>;
    return {
      hourMs: clampHourMs(parsed.hourMs),
      paused: typeof parsed.paused === 'boolean' ? parsed.paused : DEFAULTS.paused,
      showTutorialOnStart:
        typeof parsed.showTutorialOnStart === 'boolean'
          ? parsed.showTutorialOnStart
          : DEFAULTS.showTutorialOnStart,
      confirmReset:
        typeof parsed.confirmReset === 'boolean' ? parsed.confirmReset : DEFAULTS.confirmReset,
      uiScale: clampUiScale(parsed.uiScale),
      underageCloseDays: clampUnderageDays(parsed.underageCloseDays),
    };
  } catch {
    // A malformed entry must not brick the app: fall back to defaults.
    return { ...DEFAULTS };
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const initial = readStored();

  const hourMs = ref(initial.hourMs);
  const paused = ref(initial.paused);
  const showTutorialOnStart = ref(initial.showTutorialOnStart);
  const confirmReset = ref(initial.confirmReset);
  const uiScale = ref(initial.uiScale);
  const underageCloseDays = ref(initial.underageCloseDays);

  /** Persist on every change. localStorage is synchronous and cheap here. */
  watch(
    [hourMs, paused, showTutorialOnStart, confirmReset, uiScale, underageCloseDays],
    () => {
      try {
        const payload: SettingsShape = {
          hourMs: hourMs.value,
          paused: paused.value,
          showTutorialOnStart: showTutorialOnStart.value,
          confirmReset: confirmReset.value,
          uiScale: uiScale.value,
          underageCloseDays: underageCloseDays.value,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Private mode or a full quota: settings simply stop persisting.
      }
    },
  );

  /** Whether the clock should be advancing right now. */
  const running = computed(() => !paused.value && hourMs.value > 0);

  /** How long one whole in-game day takes, for the "день ≈ N минут" hint. */
  const dayMs = computed(() => hourMs.value * 24);

  const activePreset = computed(
    () => SPEED_PRESETS.find((p) => p.hourMs === hourMs.value)?.id ?? 'custom',
  );

  function setHourMs(value: number): void {
    hourMs.value = clampHourMs(value);
  }

  function applyPreset(id: string): void {
    const preset = SPEED_PRESETS.find((p) => p.id === id);
    if (preset) hourMs.value = clampHourMs(preset.hourMs);
  }

  function setPaused(value: boolean): void {
    paused.value = value;
  }

  function togglePaused(): void {
    paused.value = !paused.value;
  }

  function setUiScale(value: number): void {
    uiScale.value = clampUiScale(value);
  }

  function setUnderageCloseDays(value: number): void {
    underageCloseDays.value = clampUnderageDays(value);
  }

  function restoreDefaults(): void {
    hourMs.value = DEFAULTS.hourMs;
    paused.value = DEFAULTS.paused;
    showTutorialOnStart.value = DEFAULTS.showTutorialOnStart;
    confirmReset.value = DEFAULTS.confirmReset;
    uiScale.value = DEFAULTS.uiScale;
    underageCloseDays.value = DEFAULTS.underageCloseDays;
  }

  return {
    hourMs, paused, showTutorialOnStart, confirmReset, uiScale, underageCloseDays,
    running, dayMs, activePreset,
    setHourMs, applyPreset, setPaused, togglePaused, setUiScale, setUnderageCloseDays,
    restoreDefaults,
  };
});

/** Format a duration for humans: "10 секунд", "1 минута", "5 минут". */
export function formatDuration(ms: number): string {
  if (ms <= 0) return 'мгновенно';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} секунд`;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} минут`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} часа`;
}